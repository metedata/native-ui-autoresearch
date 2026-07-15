#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { loadConfig, parseArgs, readPng, repoRoot, writeJson } from "./lib.mjs";

const args = parseArgs();
if (!args.state || !args.image) {
  throw new Error("Usage: npm run reference:import -- --state <state-id> --image <native.png> [--force]");
}

const { config } = loadConfig(args.config || "ui-research.config.json");
const state = config.states.find((candidate) => candidate.id === args.state);
if (!state) throw new Error(`Unknown state: ${args.state}`);

const sourcePath = resolve(args.image);
if (!existsSync(sourcePath)) throw new Error(`Input image does not exist: ${sourcePath}`);
const sourcePng = readPng(sourcePath);
const destinationPath = resolve(repoRoot, state.reference.image);
if (existsSync(destinationPath) && !args.force) {
  throw new Error(`Reference already exists: ${state.reference.image}. Pass --force only after confirming this is an intentional recapture.`);
}

mkdirSync(dirname(destinationPath), { recursive: true });
copyFileSync(sourcePath, destinationPath);
writeJson(`${destinationPath}.json`, {
  stateId: state.id,
  kind: args.kind || "native",
  capturedAt: args.capturedAt || new Date().toISOString(),
  nativeCommit: args.nativeCommit || null,
  sourceFile: basename(sourcePath),
  theme: state.theme,
  interaction: state.interaction,
  backdrop: state.backdrop,
  fixture: args.fixture || null,
  selectorEquivalent: state.selector,
  captureBounds: { width: sourcePng.width, height: sourcePng.height },
  displayScale: args.scale ? Number(args.scale) : null,
  notes: args.notes || state.reference.notes || ""
});

console.log(`Imported ${state.id} -> ${state.reference.image} (${sourcePng.width}x${sourcePng.height})`);

