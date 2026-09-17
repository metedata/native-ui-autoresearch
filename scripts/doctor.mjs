#!/usr/bin/env node
import { loadConfig } from './core.mjs';
import { scopedStates, scopeIssues } from './scope.mjs';
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { args, isMain, readJson, writeJson } from './automation/io.mjs';
import { validateCoverage } from './coverage.mjs';

function probeCommand(command, arguments_ = ['--version']) {
  const result = spawnSync(command, arguments_, { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
  return { available: result.status === 0, version: result.status === 0 ? result.stdout.trim().split('\n')[0] : null, reason: result.error?.message || (result.status === 0 ? null : result.stderr.trim().slice(0, 300)) };
}

/** Read-only preflight. It never launches the native app, changes TCC, or installs tooling. */
export async function diagnose({ config, configPath, projectRoot = dirname(configPath), platform = process.platform, probe = probeCommand } = {}) {
  const checks = []; const add = (id, status, message, details = {}) => checks.push({ id, status, message, ...details });
  for (const issue of scopeIssues(config)) add('scope', 'pending', issue);
  add('node', Number(process.versions.node.split('.')[0]) >= 20 ? 'pass' : 'fail', `Node ${process.versions.node}; version 20 or newer is required.`);
  for (const error of validateCoverage(config)) add('coverage-schema', 'fail', error);
  const browserChannel = config.target?.browserChannel;
  let playwright = null;
  try {
    const require = createRequire(import.meta.url); playwright = require('playwright');
    add('playwright', 'pass', `Playwright ${require('playwright/package.json').version}`);
  } catch { add('playwright', 'fail', 'Playwright is unavailable. Install this toolkit’s locked dependencies with npm ci.'); }
  if (playwright) {
    const executable = config.target?.executablePath || (browserChannel === 'chrome' && platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : browserChannel === 'msedge' && platform === 'darwin' ? '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' : !browserChannel || browserChannel === 'chromium' ? playwright.chromium.executablePath() : null);
    if (executable) add('browser', existsSync(executable) ? 'pass' : 'fail', existsSync(executable) ? `Browser executable found: ${executable}` : `Browser executable missing: ${executable}. Run npx playwright install chromium or configure an installed channel.`, { executable });
    else add('browser', 'pending', `Channel ${browserChannel} is configured; run the browser smoke test to verify this platform’s installation.`);
  }
  if (!config.target?.baseUrl) add('web-target', 'fail', 'target.baseUrl is missing.');
  else if (/^https?:/i.test(config.target.baseUrl)) add('web-target', 'pending', `Remote or served target is configured: ${config.target.baseUrl}. Readiness will be checked during capture.`);
  else {
    const target = resolve(projectRoot, config.target.baseUrl.split(/[?#]/)[0]);
    add('web-target', existsSync(target) ? 'pass' : 'fail', existsSync(target) ? `HTML target found: ${target}` : `HTML target missing: ${target}`);
  }
  const sourceRoots = config.native?.sourceRoots || (config.native?.sourcePath ? [config.native.sourcePath] : []);
  for (const source of sourceRoots) {
    const path = resolve(projectRoot, source); add(`source:${source}`, existsSync(path) && statSync(path).isDirectory() ? 'pass' : 'fail', `Native source: ${path}`);
  }
  if (!sourceRoots.length) add('native-source', config.coverage?.mode === 'binary-only' ? 'pass' : 'pending', config.coverage?.mode === 'binary-only' ? 'Binary-only mode: coverage is limited to reachable observed native states.' : 'No native source root is configured; add native.sourceRoots or explicitly choose binary-only mode.');
  if (config.native?.appPath) {
    const app = resolve(projectRoot, config.native.appPath); add('native-app', existsSync(app) ? 'pass' : 'fail', `Native application: ${app}`);
  } else if (config.native?.platform === 'macos') add('native-app', 'pending', 'Set native.appPath to a built .app before native capture.');
  const toolDefinitions = config.native?.platform === 'ios'
    ? [['xcode', 'xcode-select', ['-p']], ['simctl', 'xcrun', ['--find', 'simctl']], ['xcodebuild', 'xcrun', ['--find', 'xcodebuild']]]
    : [['swift', 'swift', ['--version']], ['screencapture', '/usr/sbin/screencapture', ['-h']]];
  if (config.native?.platform) {
    if (platform !== 'darwin') add('native-host', 'pending', `Native ${config.native.platform} capture requires a macOS host or an external capture adapter.`);
    else for (const [id, command, arguments_] of toolDefinitions) {
      // screencapture -h can return nonzero; checking the system binary avoids taking a screenshot.
      const result = id === 'screencapture' ? { available: existsSync(command), version: null } : probe(command, arguments_);
      add(id, result.available ? 'pass' : 'pending', result.available ? `${id} available${result.version ? `: ${result.version}` : ''}` : `${id} unavailable: ${result.reason || 'not installed'}`);
    }
    add('native-capabilities', 'pending', 'Run native preflight for the selected adapter to verify observation, actions, original pixel capture, and permissions; no app was launched by doctor.');
  }
  if (!(config.states || []).length) add('states', 'pending', 'No native capture states are declared yet. Explore the app, record a journey, and import its original native reference.');
  for (const state of scopedStates(config)) {
    const reference = state.reference?.image ? resolve(projectRoot, state.reference.image) : null;
    if (!reference || !existsSync(reference)) add(`reference:${state.id}`, 'pending', `Native reference missing for ${state.id}.`);
    else if (state.reference.kind !== 'native') add(`reference:${state.id}`, 'pending', `${state.id} has ${state.reference.kind} evidence; this can exercise tooling but cannot establish native fidelity.`);
    else {
      const metadata = resolve(projectRoot, state.reference.metadata || `${state.reference.image}.json`);
      if (!existsSync(metadata)) add(`metadata:${state.id}`, 'fail', `Reference metadata missing for ${state.id}.`);
      else {
        try { readJson(metadata); add(`reference:${state.id}`, 'pass', `Native reference and readable metadata available for ${state.id}; audit validates their provenance and contract.`); }
        catch (error) { add(`metadata:${state.id}`, 'fail', `Malformed metadata for ${state.id}: ${error.message}`); }
      }
    }
  }
  const failed = checks.filter(check => check.status === 'fail').length; const pending = checks.filter(check => check.status === 'pending').length;
  return { schemaVersion: 1, createdAt: new Date().toISOString(), project: config.name, configPath, status: failed ? 'error' : pending ? 'setup-pending' : 'ready', failed, pending, checks, nativeAppLaunched: false };
}

if (isMain(import.meta.url)) {
  try {
    const options = args(); const configPath = resolve(options.config || 'ui-research.config.json'); const {config} = loadConfig(configPath,{profile:options.profile});
    const report = await diagnose({ config, configPath });
    if (options.output) writeJson(resolve(options.output), report);
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else { for (const check of report.checks) console.log(`${check.status.toUpperCase()}: ${check.message}`); console.log(`Doctor: ${report.status} (${report.failed} errors, ${report.pending} setup items).`); }
    if (report.failed || (options.strict && report.pending)) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
