#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve, relative, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, parseArgs, repoRoot, selectStates, writeJson } from './core.mjs';
import { initializeProject } from './init.mjs';
import { diagnose } from './doctor.mjs';
import { scanInventory } from './inventory.mjs';
import { scopeIssues, scopedStates } from './scope.mjs';
import { schemaErrors } from './schema.mjs';
import { writeProjectStatus } from './status.mjs';

const read = path => JSON.parse(readFileSync(resolve(path), 'utf8'));
const commands = ['discover', 'capture', 'compare', 'export'];
export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === 'help') {
    console.log('Native UI: discover → capture → compare → export\n\nFirst agree purpose, selected states/surfaces, interaction and omissions with the user.\n\ndiscover --directory PATH [--source PATH --app PATH --platform macos|ios --scope FILE]\ndiscover --config FILE [--scope FILE]\ncapture --config FILE --manifest FILE --intent FILE [--image FILE]\ncompare --config FILE [--state ID | --family ID] [--final] [--no-vision]\nexport --config FILE --run ID --output PATH [--draft]\n\nOptional --profile NAME on discover, compare and export. Detailed contracts: docs/AGENT_WORKFLOW.md'); return;
  }
  if (!commands.includes(command)) throw new Error(`Unknown operation ${command}. Use ${commands.join(', ')}.`);
  const allowed = {
    discover: ['config','directory','source','app','platform','name','binary-only','demo','scope','profile'],
    capture: ['config','manifest','intent','image','force'],
    compare: ['config','profile','state','family','final','vision','label','concurrency'],
    export: ['config','profile','run','output','draft']
  };
  const options = parseArgs(rest, allowed[command]);
  let configPath = resolve(options.config || 'ui-research.config.json');
  if (command === 'discover' && options.directory) {
    const result = initializeProject({ directory: options.directory, source: options.source, app: options.app, platform: options.platform || 'macos', name: options.name, binaryOnly: !!options.binaryOnly, demo: !!options.demo, scope: options.scope ? read(options.scope) : undefined });
    configPath = result.configPath;
  } else if (command === 'discover' && ['scope','source','app','platform','name','binaryOnly'].some(key => options[key])) {
    const raw = read(configPath), root = dirname(configPath);
    if (options.scope) raw.scope = read(options.scope);
    raw.native ||= {}; raw.coverage ||= {mode:'source-assisted',nodes:[],edges:[],unknowns:[]};
    if (options.name) raw.name = options.name;
    if (options.platform) raw.native.platform = options.platform;
    if (options.app) raw.native.appPath = relative(root,resolve(options.app));
    if (options.binaryOnly) raw.coverage.mode = 'binary-only';
    if (options.source) { raw.native.sourceRoots = [relative(root,resolve(options.source))]; raw.coverage.inventory = 'inventory.json'; }
    const issues = [...schemaErrors('state-map.schema.json', raw), ...(options.scope ? scopeIssues(raw, { allowMissingStates: true }) : [])];
    if (issues.length) throw new Error(issues.join('\n'));
    if (options.source) { const inventory = scanInventory({sourceRoot:resolve(options.source),projectRoot:root,platform:raw.native.platform}); writeJson(resolve(root,'inventory.json'),inventory); }
    writeJson(configPath, raw);
  }
  const loaded = loadConfig(configPath, { profile: options.profile });
  const { config, projectRoot } = loaded;
  if (command === 'discover') {
    const report = await diagnose({ config, configPath, projectRoot });
    writeJson(resolve(projectRoot, 'doctor.json'), report);
    console.log(`Scope: ${config.scope?.status || 'legacy declared states'}; setup: ${report.status}. Details: doctor.json`);
  } else if (command === 'capture') {
    if (!options.manifest || !options.intent) throw new Error('Capture needs --manifest from an actual native observation and --intent describing the requested state.');
    const { recordNativeState } = await import('./native/record.mjs');
    const result = await recordNativeState({ configPath, manifestPath: resolve(options.manifest), intent: read(options.intent), imagePath: options.image ? resolve(options.image) : undefined, force: options.force === true });
    console.log(JSON.stringify(result, null, 2)); if (result.status !== 'recorded') process.exitCode = 2;
  } else if (command === 'compare') {
    if (options.final && (options.state || options.family)) throw new Error('Final verification checks the full agreed scope; omit --state/--family.');
    const { runExperiment } = await import('./experiment.mjs');
    const selected = options.state || options.family ? selectStates(config, options) : scopedStates(config);
    const result = await runExperiment({ config, projectRoot, states: selected, label: options.label || null, visionEnabled: options.vision !== false && config.vision?.enabled !== false, concurrency: Number(options.concurrency || 1) });
    console.log(`Batch: ${result.batchId}\nReport: ${resolve(result.outputDir, 'index.html')}`);
    if (result.results.some(run => run.executionStatus === 'error' || !run.metrics?.contract?.valid || run.vision?.status === 'error')) process.exitCode = 1;
    if (options.final) {
      const args = [resolve(repoRoot, 'scripts/verify.mjs'), '--config', configPath, '--batch', result.batchId, ...(options.profile ? ['--profile', options.profile] : [])];
      const checked = spawnSync(process.execPath, args, { stdio: 'inherit' }); if (checked.status !== 0) process.exitCode = 1;
    }
  } else {
    const { exportBundle } = await import('./export.mjs');
    const result = await exportBundle({ config, projectRoot, outputDir: options.output, runIds: options.run || [], draft: options.draft === true });
    console.log(`${result.manifest.releaseStatus} export: ${result.outputDir}`);
  }
  const status = writeProjectStatus(configPath, { profile: options.profile });
  console.log(`Next: ${status.nextAction}\nContext: ${resolve(projectRoot, options.profile ? `STATUS.${options.profile}.md` : 'STATUS.md')}`);
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(repoRoot, 'scripts/ui.mjs')) main().catch(error => { console.error(error.message); process.exitCode = 1; });
