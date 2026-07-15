#!/usr/bin/env node
import { existsSync, mkdirSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import {
  captureState,
  compareScreenshots,
  copyReference,
  loadConfig,
  parseArgs,
  repoRoot,
  runVisionReview,
  selectStates,
  slug,
  sourceSnapshot,
  timestampId,
  writeJson,
  writeReview
} from "./lib.mjs";
import { buildReport } from "./report.mjs";

const args = parseArgs();
const { config, configPath } = loadConfig(args.config || "ui-research.config.json");
const states = selectStates(config, args);
const outputDir = resolve(repoRoot, config.outputDir || "runs");
const batchId = timestampId();
const visionEnabled = args.vision === false ? false : (args.vision === true || config.vision?.enabled);
let failed = false;

for (let index = 0; index < states.length; index += 1) {
  const state = states[index];
  const runId = `${batchId}-${String(index + 1).padStart(2, "0")}-${slug(state.id)}`;
  const runDir = join(outputDir, runId);
  mkdirSync(runDir, { recursive: false });
  const artifacts = {
    nativePath: join(runDir, "native.png"),
    htmlPath: join(runDir, "html.png"),
    diffPath: join(runDir, "diff.png")
  };

  let status = "complete";
  let error = null;
  let capture = null;
  let metrics = null;
  let vision = { status: "skipped", reason: "Vision disabled for this run." };
  try {
    copyReference(state.reference.image, artifacts.nativePath);
    capture = await captureState({ config, state, outputPath: artifacts.htmlPath });
    metrics = compareScreenshots({
      nativePath: artifacts.nativePath,
      htmlPath: artifacts.htmlPath,
      diffPath: artifacts.diffPath,
      threshold: state.pixelThreshold ?? 0.1
    });
    if (!metrics.contract.valid) status = "invalid-contract";
    if (visionEnabled) {
      try {
        vision = await runVisionReview({ config, state, metrics, artifacts, runDir });
      } catch (visionError) {
        vision = { status: "error", reason: visionError.message };
        if (config.vision?.required) status = "vision-error";
      }
    }
  } catch (runError) {
    status = "error";
    error = runError.message;
  }

  const source = await sourceSnapshot(state);
  if (metrics) writeJson(join(runDir, "metrics.json"), metrics);
  writeJson(join(runDir, "vision.json"), vision);
  writeJson(join(runDir, "source.json"), source);
  if (metrics) writeReview({ path: join(runDir, "review.md"), state, metrics, vision, label: args.label });

  const run = {
    schemaVersion: 1,
    id: runId,
    batchId,
    createdAt: new Date().toISOString(),
    label: args.label || null,
    status,
    error,
    project: config.name,
    configPath: relative(repoRoot, configPath),
    state,
    capture,
    goal: config.goal,
    score: metrics?.score ?? null,
    metrics,
    vision,
    source,
    artifacts: {
      native: existsSync(artifacts.nativePath) ? basename(artifacts.nativePath) : null,
      html: existsSync(artifacts.htmlPath) ? basename(artifacts.htmlPath) : null,
      diff: existsSync(artifacts.diffPath) ? basename(artifacts.diffPath) : null,
      metrics: metrics ? "metrics.json" : null,
      vision: "vision.json",
      review: metrics ? "review.md" : null,
      source: "source.json"
    }
  };
  writeJson(join(runDir, "run.json"), run);
  const scoreLabel = metrics ? `${metrics.scorePercent.toFixed(2)}%` : "n/a";
  console.log(`${state.id}: ${scoreLabel} (${status})`);
  if (["error", "invalid-contract", "vision-error"].includes(status)) failed = true;
}

await buildReport({ config, outputDir });
console.log(`Report: ${join(outputDir, "index.html")}`);
if (failed) process.exitCode = 1;

