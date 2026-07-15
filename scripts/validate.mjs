#!/usr/bin/env node
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { loadConfig, parseArgs, readPng, repoRoot } from "./lib.mjs";

const args = parseArgs();
const { config } = loadConfig(args.config || "ui-research.config.json");
const errors = [];
const warnings = [];

if (!config.name) errors.push("Config needs a project name.");
if (!(config.goal > 0 && config.goal <= 1)) errors.push("goal must be between 0 and 1.");
if (!config.target?.baseUrl) errors.push("target.baseUrl is required.");
if (!config.target?.viewport?.width || !config.target?.viewport?.height) errors.push("target.viewport width and height are required.");
if (!Array.isArray(config.states) || !config.states.length) errors.push("At least one state is required.");

const ids = new Set();
for (const state of config.states || []) {
  if (ids.has(state.id)) errors.push(`Duplicate state ID: ${state.id}`);
  ids.add(state.id);
  for (const field of ["id", "family", "level", "theme", "interaction", "backdrop", "url", "selector"]) {
    if (!state[field]) errors.push(`${state.id || "<unknown>"} is missing ${field}.`);
  }
  if (!state.reference?.image || !state.reference?.kind) errors.push(`${state.id} needs reference.image and reference.kind.`);
  if (state.reference?.image && !basename(state.reference.image).includes(state.id)) {
    warnings.push(`${state.id}: reference filename does not contain the full state ID; verify it cannot be confused with another state.`);
  }
  if (state.reference?.image) {
    const imagePath = resolve(repoRoot, state.reference.image);
    if (existsSync(imagePath)) {
      try {
        const png = readPng(imagePath);
        if (!png.width || !png.height) errors.push(`${state.id}: reference is empty.`);
      } catch (error) {
        errors.push(`${state.id}: reference is not a readable PNG (${error.message}).`);
      }
    } else {
      warnings.push(`${state.id}: reference is missing (${state.reference.image}).`);
    }
  }
  for (const anchor of state.nativeSource || []) {
    if (!existsSync(resolve(repoRoot, anchor.file))) warnings.push(`${state.id}: native source anchor is missing (${anchor.file}).`);
  }
}

const dimensionIds = new Set();
for (const dimension of config.dimensions || []) {
  if (dimensionIds.has(dimension.id)) errors.push(`Duplicate dimension ID: ${dimension.id}`);
  dimensionIds.add(dimension.id);
  if (!dimension.label || !dimension.question) errors.push(`Dimension ${dimension.id} needs a label and question.`);
}

for (const warning of warnings) console.warn(`WARN: ${warning}`);
for (const error of errors) console.error(`ERROR: ${error}`);

if (errors.length) {
  console.error(`Validation failed with ${errors.length} error(s).`);
  process.exitCode = 1;
} else {
  console.log(`Validation passed: ${config.states.length} states, ${config.dimensions.length} dimensions, ${warnings.length} warning(s).`);
}

