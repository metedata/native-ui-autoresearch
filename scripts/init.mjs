#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { args, contained, isMain, readJson, walkFiles, writeJson } from './automation/io.mjs';
import { scanInventory } from './inventory.mjs';
import { diagnose } from './doctor.mjs';

const toolkitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shellQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

/** Creates a separate adopter project without overwriting existing files. */
export function initializeProject({ directory, name, source, app, platform = 'macos', binaryOnly = false, demo = false } = {}) {
  if (!directory) throw new Error('--directory is required.');
  if (!['ios', 'macos'].includes(platform)) throw new Error('--platform must be ios or macos.');
  const projectRoot = resolve(directory); const configPath = join(projectRoot, 'ui-research.config.json');
  const template = demo ? readJson(join(toolkitRoot, 'ui-research.config.json')) : null;
  const demoSources = demo ? [...new Set(['web', ...(template.sourceRoots || [])])].flatMap(root => {
    const absolute = resolve(toolkitRoot, root);
    if (!contained(toolkitRoot, absolute)) throw new Error('Demo source root must remain within the toolkit checkout.');
    return existsSync(absolute) ? walkFiles(absolute) : [];
  }) : [];
  const demoReferences = [...new Set((template?.states || []).flatMap(state => {
    if (state.reference.kind !== 'demo-seed') throw new Error('The smoke template must use demo-seed references.');
    const image = resolve(toolkitRoot, state.reference.image); const metadataPath = resolve(toolkitRoot, state.reference.metadata || `${state.reference.image}.json`);
    const metadata = existsSync(metadataPath) ? readJson(metadataPath) : null;
    return [image, metadataPath, ...['contextImage', 'parentImage'].filter(key => metadata?.capture?.[key]).map(key => resolve(dirname(metadataPath), metadata.capture[key])), ...(state.capture?.referenceFrames || []).map(frame => resolve(toolkitRoot, frame.image))];
  }))];
  for (const path of demoReferences) if (!contained(toolkitRoot, path)) throw new Error('Demo references must remain within the toolkit checkout.');
  const contextSources = ['AGENTS.md', 'CLAUDE.md', ...['docs', 'prompts', 'templates'].flatMap(folder => walkFiles(join(toolkitRoot, folder)).filter(file => /\.(md|json)$/.test(file)).map(file => relative(toolkitRoot, file)))];
  const contextFiles = contextSources.map(file => join('agent-context', file));
  const filesToCreate = ['AGENTS.md', 'CLAUDE.md', 'agent-context/TOOLKIT.md', ...contextFiles, 'ui-research.config.json', 'CONTEXT.md', 'GETTING_STARTED.md', 'doctor.json', 'fixtures/default.json', 'web/index.html', 'web/app.js', 'web/styles.css', ...(source ? ['inventory.json'] : []), ...demoSources.map(path => relative(toolkitRoot, path)), ...demoReferences.map(path => relative(toolkitRoot, path))];
  for (const file of filesToCreate) if (existsSync(join(projectRoot, file))) throw new Error(`Refusing to overwrite ${join(projectRoot, file)}. Choose an empty directory.`);
  // Scan before writing the project so bad input cannot leave a partly initialized configuration.
  const inventory = source ? scanInventory({ sourceRoot: resolve(source), projectRoot, platform }) : null;
  mkdirSync(projectRoot, { recursive: true }); mkdirSync(join(projectRoot, 'web'), { recursive: true }); mkdirSync(join(projectRoot, 'fixtures'), { recursive: true }); mkdirSync(join(projectRoot, 'references'), { recursive: true });
  const config = {
    name: name || basename(projectRoot), mode: demo ? 'demo' : 'discovery', goal: 0.98, outputDir: 'runs',
    target: { baseUrl: 'web/index.html', viewport: { width: 900, height: 700, deviceScaleFactor: 1 }, captureAnimations: 'disabled' },
    native: { platform, ...(app ? { appPath: relative(projectRoot, resolve(app)) } : {}), sourceRoots: source ? [relative(projectRoot, resolve(source))] : [], fixtures: 'fixtures/default.json' },
    vision: { enabled: true, required: true, provider: 'codex-cli', command: 'codex', maxFindings: 8 },
    dimensions: structuredClone(readJson(join(toolkitRoot, 'ui-research.config.json')).dimensions), states: [],
    coverage: { mode: binaryOnly ? 'binary-only' : 'source-assisted', ...(source ? { inventory: 'inventory.json' } : {}), nodes: [], edges: [], unknowns: source ? [] : [{ id: 'native-discovery', description: 'Explore and record the native app’s surfaces and meaningful state classes.' }], acceptance: { allowUnknowns: false } },
    research: { implementationRoots: ['web'], maxIterations: 5, maxMinutes: 15, maxNonImproving: 2, minImprovement: 0.001, maxRegression: 0 },
  };
  if (demo) {
    config.target = structuredClone(template.target); config.sourceRoots = structuredClone(template.sourceRoots || ['web']); config.acceptance = structuredClone(template.acceptance || {});
    config.states = template.states.map(state => ({ ...state, nativeSource: [], reference: { ...state.reference, kind: 'demo-seed' } }));
    config.dimensions = template.dimensions; config.goal = template.goal;
    for (const original of demoSources) { const destination = join(projectRoot, relative(toolkitRoot, original)); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(original, destination); }
    for (const original of demoReferences) if (existsSync(original)) { const destination = join(projectRoot, relative(toolkitRoot, original)); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(original, destination); }
  } else {
    writeFileSync(join(projectRoot, 'web/index.html'), '<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Native UI reconstruction</title><link rel="stylesheet" href="styles.css"><main id="app"><h1>Native UI reconstruction</h1><p>Record and import a native state before implementing its HTML equivalent.</p></main><script type="module" src="app.js"></script></html>\n');
    writeFileSync(join(projectRoot, 'web/styles.css'), ':root { color-scheme: light dark; font-family: system-ui, sans-serif; } body { margin: 2rem; }\n');
    writeFileSync(join(projectRoot, 'web/app.js'), '// Implement editable components from native source and verified capture contracts.\n');
  }
  const fixture = readJson(join(toolkitRoot, 'templates/fixtures/default.json')); writeJson(join(projectRoot, 'fixtures/default.json'), fixture);
  if (inventory) writeJson(join(projectRoot, 'inventory.json'), inventory);
  writeJson(configPath, config);
  const context = readFileSync(join(toolkitRoot, 'CONTEXT.md'), 'utf8')
    .replace('- Native app:', `- Native app: ${config.name}`)
    .replace('- Web target:', `- Web target: ${join(projectRoot, 'web/index.html')}`)
    .replace('- Repository/path:', `- Repository/path: ${source ? resolve(source) : 'No source supplied; document observed scope.'}`)
    .replace('- Launch command:', `- Launch command: ${app ? `Set the launch procedure for ${resolve(app)} after native preflight.` : 'Set the app build/launch procedure after native preflight.'}`);
  writeFileSync(join(projectRoot, 'CONTEXT.md'), context);
  for (const file of contextSources) {
    const destination = join(projectRoot, 'agent-context', file); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(join(toolkitRoot, file), destination);
  }
  const toolkitVersion = readJson(join(toolkitRoot, 'package.json')).version;
  writeFileSync(join(projectRoot, 'agent-context/TOOLKIT.md'), `# Toolkit locator\n\n- Version at initialization: ${toolkitVersion}\n- Toolkit checkout: ${toolkitRoot}\n- Active reconstruction config: ${configPath}\n\nRun scripts and install dependencies in the toolkit checkout. This folder contains copied instructions, not another installation. If this project moves to another machine, locate or clone https://github.com/metedata/native-ui-autoresearch and update this locator before running commands. Review context changes when upgrading the toolkit.\n`);
  writeFileSync(join(projectRoot, 'AGENTS.md'), `# Native UI reconstruction agent context\n\nThis is the reconstruction project for ${config.name}. Read the active [CONTEXT.md](CONTEXT.md), [config](ui-research.config.json), and HANDOFF.md if present.\n\nRead [shared agent instructions](agent-context/AGENTS.md), then follow [the agent workflow](agent-context/docs/AGENT_WORKFLOW.md). The [toolkit locator](agent-context/TOOLKIT.md) identifies the separate checkout containing executable scripts and dependencies. Do not assume this project has its own package.json. Resolve configuration paths from this project; execute toolkit scripts by their resolved paths.\n\nStart with [the bootstrap prompt](agent-context/prompts/AGENT_BOOTSTRAP.md). Use [the experiment template](agent-context/prompts/NEW_EXPERIMENT.md) and [handoff template](agent-context/prompts/HANDOFF_TEMPLATE.md) to preserve exact evidence across sessions. Copied instructions are a versioned snapshot; locate the matching toolkit and review changes before upgrading.\n\nUse real native observations, preserve unknown coverage and immutable references, and recreate editable elements. Execution completion, a kept patch, human review, acceptance and publication are distinct. Act within the user's existing authorization.\n`);
  writeFileSync(join(projectRoot, 'CLAUDE.md'), '# Claude entry point\n\nRead AGENTS.md in this project, then its linked shared instructions and agent workflow. Use CONTEXT.md and the selected project config as project-specific truth. Use only computer-use APIs actually available in your host.\n');

  writeFileSync(join(projectRoot, 'GETTING_STARTED.md'), `# ${config.name}\n\n${demo ? 'This is a browser-only smoke demo. Its references are not native evidence.' : 'This project starts in discovery mode. No native state is invented or declared complete.'}\n\n1. Read AGENTS.md and agent-context/TOOLKIT.md. Run \`node ${shellQuote(join(toolkitRoot, 'scripts/doctor.mjs'))} --config ${shellQuote(configPath)}\`.\n2. Inspect the source inventory, then explore the native app with an operator. Record surfaces, blocked paths, unknowns and resettable journeys.\n3. Implement the app-owned fixture contract in fixtures/default.json. Select the native adapter and preflight its capabilities.\n4. Add only observed native states to the configuration and import original pixel captures with source/build/fixture/environment metadata.\n5. Rebuild these states as editable HTML, run experiment and verify, and inspect the gallery.\n6. Export only an accepted, identified candidate and validate its website and video consumers.\n\nRelative paths resolve from this directory. Source discovery is heuristic; accessibility, screenshots and source together supply evidence. The doctor does not launch the native app or change its permissions.\n`);
  return { projectRoot, configPath, config, inventorySummary: inventory ? { sources: inventory.sources.length, nodes: inventory.nodes.length } : null };
}

if (isMain(import.meta.url)) {
  try {
    const options = args(); const result = initializeProject({ directory: options.directory, name: options.name, source: options.source, app: options.app, platform: options.platform || 'macos', binaryOnly: Boolean(options['binary-only']), demo: Boolean(options.demo) });
    const report = await diagnose({ config: result.config, configPath: result.configPath });
    writeJson(join(result.projectRoot, 'doctor.json'), report);
    console.log(`Created ${result.configPath}\nMode: ${result.config.mode}\nDoctor: ${report.status}; see ${join(result.projectRoot, 'doctor.json')}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
