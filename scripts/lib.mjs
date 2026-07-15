import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pixelmatch from "pixelmatch";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { ssim } from "ssim.js";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function parseArgs(argv = process.argv.slice(2)) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    if (key.startsWith("no-")) {
      result[key.slice(3)] = false;
      continue;
    }
    const next = argv[index + 1];
    if (next && !next.startsWith("--")) {
      result[key] = next;
      index += 1;
    } else {
      result[key] = true;
    }
  }
  return result;
}

export function loadConfig(configPath = "ui-research.config.json") {
  const absolutePath = resolve(repoRoot, configPath);
  const config = JSON.parse(readFileSync(absolutePath, "utf8"));
  return { config, configPath: absolutePath };
}

export function selectStates(config, args) {
  if (args.state) {
    const state = config.states.find((candidate) => candidate.id === args.state);
    if (!state) throw new Error(`Unknown state: ${args.state}`);
    return [state];
  }
  if (args.family) {
    const states = config.states.filter((candidate) => candidate.family === args.family);
    if (!states.length) throw new Error(`Unknown or empty family: ${args.family}`);
    return states;
  }
  if (args.all) return config.states;
  throw new Error("Choose --state <id>, --family <id>, or --all.");
}

export function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
}

export function timestampId() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export function resolveTargetUrl(config, state) {
  const baseValue = config.target.baseUrl;
  const baseUrl = /^[a-z]+:/i.test(baseValue)
    ? baseValue
    : pathToFileURL(resolve(repoRoot, baseValue)).href;
  if (!state.url) return baseUrl;
  if (state.url.startsWith("?") || state.url.startsWith("#")) return `${baseUrl}${state.url}`;
  return new URL(state.url, baseUrl).href;
}

async function applyActions(page, actions = []) {
  for (const action of actions) {
    const locator = page.locator(action.selector);
    if (await locator.count() !== 1) {
      throw new Error(`Action ${action.type} expected one match for ${action.selector}`);
    }
    if (action.type === "hover") await locator.hover();
    else if (action.type === "click") await locator.click();
    else if (action.type === "focus") await locator.focus();
    else throw new Error(`Unsupported capture action: ${action.type}`);
  }
}

export async function captureState({ config, state, outputPath }) {
  const viewport = config.target.viewport;
  const launchOptions = { headless: true };
  if (config.target.browserChannel) launchOptions.channel = config.target.browserChannel;
  const browser = await chromium.launch(launchOptions);
  try {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.deviceScaleFactor || 1,
      colorScheme: state.theme === "dark" ? "dark" : "light",
      reducedMotion: "reduce"
    });
    const page = await context.newPage();
    const url = resolveTargetUrl(config, state);
    await page.goto(url, { waitUntil: "load" });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: state.theme === "dark" ? "dark" : "light" });
    if (state.readySelector) await page.locator(state.readySelector).waitFor({ state: "visible" });
    await applyActions(page, state.actions);
    const locator = page.locator(state.selector);
    const count = await locator.count();
    if (count !== 1) throw new Error(`Capture selector must match exactly one element; ${state.selector} matched ${count}.`);
    await locator.waitFor({ state: "visible" });
    const bounds = await locator.boundingBox();
    if (!bounds) throw new Error(`Capture selector has no visible bounds: ${state.selector}`);
    mkdirSync(dirname(outputPath), { recursive: true });
    await locator.screenshot({
      path: outputPath,
      animations: "disabled",
      caret: "hide",
      scale: "device"
    });
    await context.close();
    return { url, bounds, viewport };
  } finally {
    await browser.close();
  }
}

export function readPng(path) {
  return PNG.sync.read(readFileSync(path));
}

function opaqueCanvas(width, height) {
  const png = new PNG({ width, height });
  for (let index = 0; index < png.data.length; index += 4) {
    png.data[index] = 255;
    png.data[index + 1] = 255;
    png.data[index + 2] = 255;
    png.data[index + 3] = 255;
  }
  return png;
}

function placeOnCanvas(image, width, height) {
  const canvas = opaqueCanvas(width, height);
  PNG.bitblt(image, canvas, 0, 0, image.width, image.height, 0, 0);
  return canvas;
}

function luminanceAt(image, x, y) {
  const index = (y * image.width + x) * 4;
  return 0.2126 * image.data[index] + 0.7152 * image.data[index + 1] + 0.0722 * image.data[index + 2];
}

function sobelMagnitude(image, x, y) {
  const tl = luminanceAt(image, x - 1, y - 1);
  const tc = luminanceAt(image, x, y - 1);
  const tr = luminanceAt(image, x + 1, y - 1);
  const ml = luminanceAt(image, x - 1, y);
  const mr = luminanceAt(image, x + 1, y);
  const bl = luminanceAt(image, x - 1, y + 1);
  const bc = luminanceAt(image, x, y + 1);
  const br = luminanceAt(image, x + 1, y + 1);
  const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
  const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
  return Math.hypot(gx, gy);
}

function edgeMetrics(actual, reference) {
  let union = 0;
  let mismatch = 0;
  const threshold = 32;
  for (let y = 1; y < actual.height - 1; y += 1) {
    for (let x = 1; x < actual.width - 1; x += 1) {
      const a = sobelMagnitude(actual, x, y) > threshold;
      const r = sobelMagnitude(reference, x, y) > threshold;
      if (a || r) union += 1;
      if (a !== r) mismatch += 1;
    }
  }
  const mismatchRatio = union ? mismatch / union : 0;
  return { mismatchRatio, score: 1 - mismatchRatio, threshold };
}

function averageCell(image, left, top, right, bottom) {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const index = (y * image.width + x) * 4;
      red += image.data[index];
      green += image.data[index + 1];
      blue += image.data[index + 2];
      count += 1;
    }
  }
  return count ? [red / count, green / count, blue / count] : [0, 0, 0];
}

function materialMetrics(actual, reference, columns = 10, rows = 8) {
  const cells = [];
  let totalDelta = 0;
  let totalBrightnessDelta = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = Math.floor(column * actual.width / columns);
      const right = Math.max(left + 1, Math.floor((column + 1) * actual.width / columns));
      const top = Math.floor(row * actual.height / rows);
      const bottom = Math.max(top + 1, Math.floor((row + 1) * actual.height / rows));
      const a = averageCell(actual, left, top, right, bottom);
      const r = averageCell(reference, left, top, right, bottom);
      const delta = Math.hypot(a[0] - r[0], a[1] - r[1], a[2] - r[2]);
      const brightnessDelta = (a[0] + a[1] + a[2] - r[0] - r[1] - r[2]) / 3;
      cells.push({ column, row, delta, brightnessDelta, actualRgb: a, referenceRgb: r });
      totalDelta += delta;
      totalBrightnessDelta += brightnessDelta;
    }
  }
  cells.sort((a, b) => b.delta - a.delta);
  const meanDelta = totalDelta / cells.length;
  const score = Math.max(0, 1 - meanDelta / 441.673);
  return {
    score,
    meanDelta,
    brightnessDelta: totalBrightnessDelta / cells.length,
    worstCells: cells.slice(0, 5)
  };
}

export function compareScreenshots({ nativePath, htmlPath, diffPath, threshold = 0.1 }) {
  const nativeOriginal = readPng(nativePath);
  const htmlOriginal = readPng(htmlPath);
  const width = Math.max(nativeOriginal.width, htmlOriginal.width);
  const height = Math.max(nativeOriginal.height, htmlOriginal.height);
  const native = placeOnCanvas(nativeOriginal, width, height);
  const html = placeOnCanvas(htmlOriginal, width, height);
  const diff = new PNG({ width, height });
  const mismatchPixels = pixelmatch(native.data, html.data, diff.data, width, height, {
    threshold,
    includeAA: false,
    diffMask: true,
    alpha: 0.45,
    diffColor: [255, 67, 67],
    aaColor: [245, 166, 35]
  });
  writeFileSync(diffPath, PNG.sync.write(diff));

  const totalPixels = width * height;
  const pixelScore = 1 - mismatchPixels / totalPixels;
  const structural = ssim(native, html, { ssim: "fast" }).mssim;
  const edge = edgeMetrics(html, native);
  const material = materialMetrics(html, native);
  const widthDelta = Math.abs(nativeOriginal.width - htmlOriginal.width) / Math.max(1, nativeOriginal.width);
  const heightDelta = Math.abs(nativeOriginal.height - htmlOriginal.height) / Math.max(1, nativeOriginal.height);
  const dimensionScore = Math.max(0, 1 - (widthDelta + heightDelta) / 2);
  const contract = {
    valid: nativeOriginal.width === htmlOriginal.width && nativeOriginal.height === htmlOriginal.height,
    native: { width: nativeOriginal.width, height: nativeOriginal.height },
    html: { width: htmlOriginal.width, height: htmlOriginal.height },
    reason: nativeOriginal.width === htmlOriginal.width && nativeOriginal.height === htmlOriginal.height
      ? null
      : "Reference and HTML capture dimensions differ. Fix the crop contract before optimizing pixels."
  };
  const weighted = 0.28 * pixelScore + 0.32 * structural + 0.22 * edge.score + 0.18 * material.score;
  const score = contract.valid ? weighted : 0;
  return {
    score,
    scorePercent: score * 100,
    contract,
    dimensions: { score: dimensionScore, widthDelta, heightDelta },
    pixel: { score: pixelScore, mismatchPixels, mismatchRatio: mismatchPixels / totalPixels, threshold },
    structural: { score: structural, ssim: structural },
    edge,
    material,
    weights: { pixel: 0.28, structural: 0.32, edge: 0.22, material: 0.18 }
  };
}

export function copyReference(referencePath, destinationPath) {
  const source = resolve(repoRoot, referencePath);
  if (!existsSync(source)) throw new Error(`Missing reference: ${referencePath}`);
  copyFileSync(source, destinationPath);
  return source;
}

function safeCommand(command, args, cwd = repoRoot, input = "", timeoutMs = 360000) {
  return new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(rejectProcess, new Error(`${command} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish(rejectProcess, error));
    child.on("close", (status) => finish(resolveProcess, { status, stdout, stderr }));
    child.stdin.end(input);
  });
}

function visionSchema() {
  return {
    type: "object",
    additionalProperties: false,
    required: ["overallScore", "pass", "summary", "findings", "nextFixes", "methodologyNotes"],
    properties: {
      overallScore: { type: "number", minimum: 0, maximum: 1 },
      pass: { type: "boolean" },
      summary: { type: "string" },
      findings: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["severity", "dimension", "location", "description", "suggestedFix"],
          properties: {
            severity: { type: "string", enum: ["critical", "major", "minor"] },
            dimension: { type: "string", enum: ["geometry", "typography", "color", "iconography", "material", "state", "content", "other"] },
            location: { type: "string" },
            description: { type: "string" },
            suggestedFix: { type: "string" }
          }
        }
      },
      nextFixes: { type: "array", items: { type: "string" } },
      methodologyNotes: { type: "array", items: { type: "string" } }
    }
  };
}

function visionPrompt({ config, state, metrics }) {
  const dimensions = config.dimensions.map((dimension) => `- ${dimension.label}: ${dimension.question}`).join("\n");
  const source = (state.nativeSource || [])
    .map((anchor) => `- ${anchor.file} :: ${anchor.symbol || ""} — ${anchor.decides || ""}`)
    .join("\n");
  return [
    "You are the visual QA reviewer in an autoresearch loop that recreates native app UI in web code.",
    "The attached images are ordered: (1) native reference, (2) HTML recreation, (3) deterministic diff.",
    "Compare only this exact state. Trust the visible images over the aggregate score when they disagree.",
    `State: ${state.id}`,
    `Family: ${state.family}; level: ${state.level}; theme: ${state.theme}; interaction: ${state.interaction}; backdrop: ${state.backdrop}.`,
    `Deterministic score: ${metrics.scorePercent.toFixed(2)}%. Pixel ${(metrics.pixel.score * 100).toFixed(2)}%, SSIM ${(metrics.structural.ssim * 100).toFixed(2)}%, edge ${(metrics.edge.score * 100).toFixed(2)}%, material field ${(metrics.material.score * 100).toFixed(2)}%.`,
    "Review dimensions:",
    dimensions,
    source ? `Native source anchors (intent and semantics, not rendered proof):\n${source}` : "",
    "Look for concrete subtle differences: bounds, spacing, alignment, font weight, line breaks, glyph identity, icon tint, hover behavior, blur, backdrop color pickup, shadow softness, border/refraction, and state consistency.",
    "Do not give generic advice. Each finding must identify a visible delta and a scoped fix.",
    "Also review the methodology. If the crop, reference, state identity, content fixture, backdrop, or metric appears untrustworthy, record that in methodologyNotes instead of proposing a CSS fix.",
    `Return at most ${config.vision.maxFindings || 8} findings as JSON matching the provided schema.`
  ].filter(Boolean).join("\n\n");
}

function dataUrl(path) {
  return `data:image/png;base64,${readFileSync(path).toString("base64")}`;
}

function responseText(body) {
  if (typeof body.output_text === "string") return body.output_text;
  const chunks = [];
  for (const item of body.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && typeof content.text === "string") chunks.push(content.text);
    }
  }
  if (!chunks.length) throw new Error("Vision response did not include output text.");
  return chunks.join("");
}

async function runOpenAiVision({ config, state, metrics, artifacts }) {
  const apiKey = process.env[config.vision.apiKeyEnv || "OPENAI_API_KEY"];
  const model = config.vision.model || process.env[config.vision.modelEnv || "VISION_MODEL"];
  if (!apiKey) throw new Error(`Missing ${config.vision.apiKeyEnv || "OPENAI_API_KEY"}.`);
  if (!model) throw new Error(`Set ${config.vision.modelEnv || "VISION_MODEL"} or vision.model.`);
  const content = [
    { type: "input_text", text: visionPrompt({ config, state, metrics }) },
    { type: "input_image", image_url: dataUrl(artifacts.nativePath), detail: "high" },
    { type: "input_image", image_url: dataUrl(artifacts.htmlPath), detail: "high" },
    { type: "input_image", image_url: dataUrl(artifacts.diffPath), detail: "high" }
  ];
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      input: [{ role: "user", content }],
      text: { format: { type: "json_schema", name: "native_ui_visual_review", strict: true, schema: visionSchema() } }
    })
  });
  const bodyText = await response.text();
  if (!response.ok) throw new Error(`OpenAI vision failed (${response.status}): ${bodyText.slice(0, 800)}`);
  return { provider: "openai", model, ...JSON.parse(responseText(JSON.parse(bodyText))) };
}

async function runCodexVision({ config, state, metrics, artifacts, runDir }) {
  const schemaPath = join(runDir, "vision-schema.json");
  const outputPath = join(runDir, "vision-output.json");
  writeFileSync(schemaPath, `${JSON.stringify(visionSchema(), null, 2)}\n`);
  const args = [
    "exec",
    "--ephemeral",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox", "read-only",
    "-C", repoRoot,
    "--output-schema", schemaPath,
    "--output-last-message", outputPath,
    "-i", artifacts.nativePath,
    "-i", artifacts.htmlPath,
    "-i", artifacts.diffPath
  ];
  if (config.vision.model) args.push("-m", config.vision.model);
  args.push("-");
  const result = await safeCommand(
    config.vision.command || "codex",
    args,
    repoRoot,
    `${visionPrompt({ config, state, metrics })}\n\nReturn only JSON matching the schema. Do not inspect files or run commands; review the attached images.`,
    config.vision.timeoutMs || 360000
  );
  if (result.status !== 0) throw new Error(`Codex vision failed: ${(result.stderr || result.stdout).slice(0, 1200)}`);
  if (!existsSync(outputPath)) throw new Error("Codex vision did not write its output file.");
  const raw = readFileSync(outputPath, "utf8").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  return { provider: "codex-cli", model: config.vision.model || "account default", ...JSON.parse(raw) };
}

export async function runVisionReview({ config, state, metrics, artifacts, runDir }) {
  if (!metrics.contract.valid) {
    return {
      status: "skipped",
      reason: "The comparison contract is invalid; vision review would compare mismatched crops."
    };
  }
  const review = config.vision.provider === "openai"
    ? await runOpenAiVision({ config, state, metrics, artifacts })
    : await runCodexVision({ config, state, metrics, artifacts, runDir });
  return { status: "reviewed", ...review };
}

function commandOutput(command, args) {
  try {
    const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8" });
    return result.status === 0 ? result.stdout.trim() : null;
  } catch {
    return null;
  }
}

export async function sourceSnapshot(state) {
  const anchors = [];
  for (const anchor of state.nativeSource || []) {
    const absolutePath = resolve(repoRoot, anchor.file);
    const exists = existsSync(absolutePath);
    anchors.push({
      ...anchor,
      exists,
      sha256: exists ? createHash("sha256").update(readFileSync(absolutePath)).digest("hex") : null
    });
  }
  return {
    capturedAt: new Date().toISOString(),
    gitCommit: commandOutput("git", ["rev-parse", "HEAD"]),
    gitStatus: commandOutput("git", ["status", "--short"]),
    anchors
  };
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function writeReview({ path, state, metrics, vision, label }) {
  const lines = [
    `# Experiment review: ${state.id}`,
    "",
    `- Label: ${label || "unlabeled"}`,
    `- Contract: ${metrics.contract.valid ? "valid" : "INVALID"}`,
    `- Deterministic score: ${metrics.scorePercent.toFixed(2)}%`,
    `- Pixel: ${(metrics.pixel.score * 100).toFixed(2)}%`,
    `- SSIM: ${(metrics.structural.ssim * 100).toFixed(2)}%`,
    `- Edge: ${(metrics.edge.score * 100).toFixed(2)}%`,
    `- Material field: ${(metrics.material.score * 100).toFixed(2)}%`,
    ""
  ];
  if (!metrics.contract.valid) {
    lines.push("## Blocking contract issue", "", metrics.contract.reason, "");
  }
  if (vision?.status === "reviewed") {
    lines.push("## Vision summary", "", vision.summary, "", "## Findings", "");
    for (const finding of vision.findings || []) {
      lines.push(`- **${finding.severity} / ${finding.dimension} / ${finding.location}:** ${finding.description} Fix: ${finding.suggestedFix}`);
    }
    lines.push("", "## Next fixes", "");
    for (const fix of vision.nextFixes || []) lines.push(`- ${fix}`);
    lines.push("", "## Methodology notes", "");
    for (const note of vision.methodologyNotes || []) lines.push(`- ${note}`);
  } else {
    lines.push("## Vision review", "", `Not completed: ${vision?.reason || "disabled"}`, "");
  }
  lines.push("", "## Next experiment", "", "Make one scoped change, rerun this state and every sibling affected by the same token/component, then compare the score and findings against this immutable run.", "");
  writeFileSync(path, lines.join("\n"));
}
