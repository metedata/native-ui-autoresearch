#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { captureState, loadConfig, parseArgs, repoRoot, selectStates, writeJson } from "./lib.mjs";

const args = parseArgs();
const { config } = loadConfig(args.config || "ui-research.config.json");
const states = selectStates(config, args);

for (const state of states) {
  if (state.reference.kind !== "demo-seed" && !args.force) {
    throw new Error(`Refusing to overwrite non-demo reference for ${state.id}. Pass --force only when intentionally replacing an authoritative capture.`);
  }
  const outputPath = resolve(repoRoot, state.reference.image);
  mkdirSync(dirname(outputPath), { recursive: true });
  const capture = await captureState({ config, state, outputPath });
  writeJson(`${outputPath}.json`, {
    stateId: state.id,
    kind: state.reference.kind,
    createdAt: new Date().toISOString(),
    source: "web demo pipeline seed",
    theme: state.theme,
    interaction: state.interaction,
    backdrop: state.backdrop,
    selector: state.selector,
    capture
  });
  console.log(`Reference seeded: ${state.reference.image}`);
}

