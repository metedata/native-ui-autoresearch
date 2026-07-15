#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadConfig, parseArgs, repoRoot } from "./lib.mjs";

const args = parseArgs();
const { config } = loadConfig(args.config || "ui-research.config.json");
const outputPath = resolve(repoRoot, args.output || "references/AUDIT.md");
const rows = [];
const counts = {};

for (const state of config.states) {
  const referencePath = resolve(repoRoot, state.reference.image);
  const referenceExists = existsSync(referencePath);
  const metadataExists = existsSync(`${referencePath}.json`);
  const anchorsReady = (state.nativeSource || []).every((anchor) => existsSync(resolve(repoRoot, anchor.file)));
  let status = "ready";
  if (!referenceExists) status = "missing reference";
  else if (!metadataExists) status = "missing metadata";
  else if (state.reference.kind === "context-only") status = "context only";
  else if (state.reference.kind === "demo-seed") status = "demo seed";
  else if (!anchorsReady) status = "missing source anchor";
  counts[status] = (counts[status] || 0) + 1;
  rows.push({ state, status });
}

const lines = [
  "# Native Reference Audit",
  "",
  `Generated: ${new Date().toISOString()}`,
  "",
  "This report is the capture backlog. Only `ready` states are eligible for a native-fidelity claim.",
  "",
  "## Summary",
  ""
];
for (const [status, count] of Object.entries(counts).sort()) lines.push(`- ${status}: ${count}`);
lines.push("", "## States", "", "| State ID | Family | Level | Theme | Interaction | Backdrop | Reference kind | Status |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
for (const { state, status } of rows) {
  lines.push(`| \`${state.id}\` | ${state.family} | ${state.level} | ${state.theme} | ${state.interaction} | ${state.backdrop} | ${state.reference.kind} | **${status}** |`);
}
lines.push("", "## Agent next actions", "");
for (const { state, status } of rows.filter((row) => row.status !== "ready")) {
  const action = status === "missing reference"
    ? `Capture and import a native PNG for \`${state.id}\`.`
    : status === "missing metadata"
      ? `Add provenance metadata beside \`${state.reference.image}\`.`
      : status === "demo seed"
        ? `Replace the demo-seed reference for \`${state.id}\` with a native capture.`
        : status === "context only"
          ? `Add a controlled scoring crop for \`${state.id}\`; keep this image as context.`
          : `Repair the configured native source anchor for \`${state.id}\`.`;
  lines.push(`- ${action}`);
}
lines.push("");

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, lines.join("\n"));
console.log(`Audit: ${outputPath}`);

