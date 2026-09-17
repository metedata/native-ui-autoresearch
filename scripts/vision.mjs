import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot, writeJson, fingerprint, hashFile } from './core.mjs';
import Ajv from 'ajv';
export function safeCommand(command, args, cwd = repoRoot, input = "", timeoutMs = 360000) {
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

export function visionSchema(maxFindings = 8) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["overallScore", "pass", "summary", "findings", "nextFixes", "methodologyNotes", "methodologyConcerns"],
    properties: {
      overallScore: { type: "number", minimum: 0, maximum: 1 },
      pass: { type: "boolean" },
      summary: { type: "string" },
      findings: {
        type: "array",
        maxItems: maxFindings,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["severity", "dimension", "location", "description", "suggestedFix", "confidence", "evidence"],
          properties: {
            severity: { type: "string", enum: ["critical", "major", "minor"] },
            dimension: { type: "string", enum: ["geometry", "typography", "color", "iconography", "material", "state", "content", "other"] },
            location: { type: "string" },
            description: { type: "string" },
            suggestedFix: { type: "string" },
            confidence: { type: "number", minimum: 0, maximum: 1 },
            evidence: { type: "string", minLength: 1 }
          }
        }
      },
      nextFixes: { type: "array", items: { type: "string" } },
      methodologyNotes: { type: "array", items: { type: "string" } },
      methodologyConcerns: {
        type: "array", maxItems: maxFindings,
        items: {
          type: "object", additionalProperties: false,
          required: ["category", "blocking", "description", "evidence", "resolution"],
          properties: {
            category: { type: "string", enum: ["crop", "reference", "state", "fixture", "backdrop", "metric", "other"] },
            blocking: { type: "boolean" },
            description: { type: "string", minLength: 1 },
            evidence: { type: "string", minLength: 1 },
            resolution: { type: "string", minLength: 1 }
          }
        }
      }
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
    config.vision.blind === false ? `Deterministic score: ${metrics.scorePercent.toFixed(2)}%.` : "Make an independent visual assessment before considering automated scores.",
    "Review dimensions:",
    dimensions,
    source ? `Native source anchors (intent and semantics, not rendered proof):\n${source}` : "",
    "Look for concrete subtle differences: bounds, spacing, alignment, font weight, line breaks, glyph identity, icon tint, blur, backdrop color pickup, shadow softness, border/refraction. Do not infer interaction behavior or sibling consistency from one still. Additional labeled context/sequence images may follow the first three images.",
    "Do not give generic advice. Each finding must identify a visible delta and a scoped fix.",
    "For every finding, provide confidence from 0 to 1 and concrete evidence identifying the native versus HTML observation; distinguish uncertain interpretation from directly visible differences.",
    "Record neutral observations about the comparison in methodologyNotes; these do not block acceptance. Put concrete crop, reference, state identity, fixture, backdrop, or metric concerns in methodologyConcerns with visible evidence and a resolution. Set blocking:true when the concern prevents a trustworthy fidelity judgment, otherwise false. An empty concerns array explicitly means no methodology blocker was found. Do not turn a matching crop or a helpful explanatory note into a blocker.",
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
  for (const [name,path] of Object.entries(artifacts)) if (!['nativePath','htmlPath','diffPath'].includes(name) && path && existsSync(path) && path.endsWith('.png')) content.push({type:'input_text',text:name},{type:'input_image',image_url:dataUrl(path),detail:'high'});
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(config.vision.timeoutMs || 120000),
    body: JSON.stringify({
      model,
      input: [{ role: "user", content }],
      text: { format: { type: "json_schema", name: "native_ui_visual_review", strict: true, schema: visionSchema(config.vision.maxFindings || 8) } }
    })
  });
  const bodyText = await response.text();
  if (!response.ok) throw new Error(`OpenAI vision failed with HTTP ${response.status}.`);
  const body=JSON.parse(bodyText);
  return { provider: "openai", model:body.model || model, usage:body.usage || null, responseId:body.id, ...JSON.parse(responseText(body)) };
}

async function runCodexVision({ config, state, metrics, artifacts, runDir }) {
  const schemaPath = join(runDir, "vision-schema.json");
  const outputPath = join(runDir, "vision-output.json");
  writeFileSync(schemaPath, `${JSON.stringify(visionSchema(config.vision.maxFindings || 8), null, 2)}\n`);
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
  for(const [name,path] of Object.entries(artifacts))if(!['nativePath','htmlPath','diffPath'].includes(name)&&path&&existsSync(path)&&path.endsWith('.png'))args.push('-i',path);
  const model=config.vision.model || process.env[config.vision.modelEnv || 'VISION_MODEL'];
  if (!model) throw new Error('Set vision.model or VISION_MODEL so the reviewer revision is reproducible.');
  args.push("-m", model);
  args.push("-");
  const result = await safeCommand(
    config.vision.command || "codex",
    args,
    repoRoot,
    `${visionPrompt({ config, state, metrics })}\n\nReturn only JSON matching the schema. Do not inspect files or run commands; review the attached images.`,
    config.vision.timeoutMs || 360000
  );
  if (result.status !== 0) throw new Error(`Codex vision failed: ${(result.stderr || result.stdout).slice(-1600)}`);
  if (!existsSync(outputPath)) throw new Error("Codex vision did not write its output file.");
  const raw = readFileSync(outputPath, "utf8").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  return { provider: "codex-cli", model, ...JSON.parse(raw) };
}

export async function runVisionReview({ config, state, metrics, artifacts, runDir }) {
  if (!metrics.contract.valid) {
    return {
      status: "skipped",
      reason: "The comparison contract is invalid; vision review would compare mismatched crops."
    };
  }
  const prompt=visionPrompt({config,state,metrics});
  writeFileSync(join(runDir,'vision-prompt.txt'),prompt);
  const request={schemaVersion:2,provider:config.vision.provider,model:config.vision.model||process.env[config.vision.modelEnv||'VISION_MODEL']||null,prompt,images:Object.fromEntries(Object.entries(artifacts).filter(([,path])=>path&&existsSync(path)&&path.endsWith('.png')).map(([key,path])=>[key,hashFile(path)])),reviewerSchema:visionSchema(config.vision.maxFindings || 8)};
  const key=fingerprint(request);
  writeJson(join(runDir,'vision-request.json'),{...request,cacheKey:key});
  const cachePath=config.vision.cacheDir?join(config.__projectRoot||repoRoot,config.vision.cacheDir,`${key}.json`):null;
  const validate=new Ajv({strict:false}).compile(visionSchema(config.vision.maxFindings || 8));
  const validateReview=value=>{const {provider,model,usage,responseId,status,cacheKey,cached,...body}=value;if(!validate(body))throw new Error(`Invalid reviewer JSON: ${JSON.stringify(validate.errors)}`);return value;};
  if(cachePath&&existsSync(cachePath))return {...validateReview(JSON.parse(readFileSync(cachePath,'utf8'))),cached:true};
  let review,lastError;
  for(let attempt=0;attempt<=(config.vision.maxRetries??1);attempt++){
    try {
      if(config.vision.provider==='command'){
        const result=await safeCommand(config.vision.command,config.vision.args||[],config.__projectRoot||repoRoot,JSON.stringify({...request,artifacts}),config.vision.timeoutMs||120000);
        if(result.status!==0)throw new Error(`Reviewer command failed with status ${result.status}.`);
        const value=JSON.parse(result.stdout);review={provider:'command',model:value.model||config.vision.model,...(value.review||value)};
      }else review=config.vision.provider==='openai'?await runOpenAiVision({config,state,metrics,artifacts}):await runCodexVision({config,state,metrics,artifacts,runDir});
      validateReview(review);lastError=null;break;
    }catch(error){lastError=error;if(attempt<(config.vision.maxRetries??1))await new Promise(ok=>setTimeout(ok,Math.min(4000,500*2**attempt)));}
  }
  if(lastError)throw lastError;
  const value={status:'reviewed',...review,cacheKey:key,cached:false};
  if(cachePath)writeJson(cachePath,value);
  return value;
}
