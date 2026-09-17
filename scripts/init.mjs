#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { scopeIssues } from './scope.mjs';
import { schemaErrors } from './schema.mjs';
import { args, contained, isMain, readJson, walkFiles, writeJson } from './automation/io.mjs';
import { scanInventory } from './inventory.mjs';
import { diagnose } from './doctor.mjs';

const toolkitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shellQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

/** Creates a separate adopter project without overwriting existing files. */
export function initializeProject({ directory, name, source, app, platform = 'macos', binaryOnly = false, demo = false, scope } = {}) {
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
  const filesToCreate = ['AGENTS.md', 'CLAUDE.md', 'toolkit.json', 'ui-research.config.json', 'CONTEXT.md', 'GETTING_STARTED.md', 'doctor.json', 'STATUS.md', 'STATUS.json', 'fixtures/default.json', 'web/index.html', 'web/app.js', 'web/styles.css', ...(demo ? [] : ['assets/manifest.json', 'assets/surface.js', 'assets/surface.css']), ...(source ? ['inventory.json'] : []), ...demoSources.map(path => relative(toolkitRoot, path)), ...demoReferences.map(path => relative(toolkitRoot, path))];
  for (const file of filesToCreate) if (existsSync(join(projectRoot, file))) throw new Error(`Refusing to overwrite ${join(projectRoot, file)}. Choose an empty directory.`);
  // Scan before writing the project so bad input cannot leave a partly initialized configuration.
  if (scope) { const problems = schemaErrors('schemas/scope.schema.json', scope); if (!problems.length) problems.push(...scopeIssues({ scope, states: [] }, { allowMissingStates: true })); if (problems.length) throw new Error(problems.join('\n')); }
  const inventory = source ? scanInventory({ sourceRoot: resolve(source), projectRoot, platform }) : null;
  mkdirSync(projectRoot, { recursive: true }); mkdirSync(join(projectRoot, 'web'), { recursive: true }); mkdirSync(join(projectRoot, 'fixtures'), { recursive: true }); mkdirSync(join(projectRoot, 'references'), { recursive: true });
  const config = {
    name: name || basename(projectRoot), mode: demo ? 'demo' : 'discovery', goal: 0.98, outputDir: 'runs',
    target: { baseUrl: 'web/index.html', viewport: { width: 900, height: 700, deviceScaleFactor: 1 }, captureAnimations: 'disabled' },
    native: { platform, ...(app ? { appPath: relative(projectRoot, resolve(app)) } : {}), sourceRoots: source ? [relative(projectRoot, resolve(source))] : [], fixtures: 'fixtures/default.json' },
    vision: { enabled: true, required: true, provider: 'codex-cli', command: 'codex', maxFindings: 8 },
    dimensions: structuredClone(readJson(join(toolkitRoot, 'ui-research.config.json')).dimensions), states: [],
    coverage: { mode: binaryOnly ? 'binary-only' : 'source-assisted', ...(source ? { inventory: 'inventory.json' } : {}), nodes: [], edges: [], unknowns: source ? [] : [{ id: 'native-discovery', description: 'Explore and record the native app’s surfaces and meaningful state classes.' }], acceptance: { allowUnknowns: false } },
    ...(!demo ? { scope: scope || { status: 'draft', purpose: 'assets', extent: 'selected', description: '', motion: 'still', stateIds: [], surfaceIds: [], journeyIds: [], outOfScope: [] }, sourceRoots: ['assets', 'web'], export: { manifest: 'assets/manifest.json' } } : {}),
    research: { implementationRoots: demo ? ['web'] : ['assets', 'web'], maxIterations: 5, maxMinutes: 15, maxNonImproving: 2, minImprovement: 0.001, maxRegression: 0 },
  };
  if (demo) {
    config.target = structuredClone(template.target); config.sourceRoots = structuredClone(template.sourceRoots || ['web']); config.acceptance = structuredClone(template.acceptance || {});
    config.states = template.states.map(state => ({ ...state, nativeSource: [], reference: { ...state.reference, kind: 'demo-seed' } }));
    config.dimensions = template.dimensions; config.goal = template.goal;
    for (const original of demoSources) { const destination = join(projectRoot, relative(toolkitRoot, original)); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(original, destination); }
    for (const original of demoReferences) if (existsSync(original)) { const destination = join(projectRoot, relative(toolkitRoot, original)); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(original, destination); }
  } else {
    mkdirSync(join(projectRoot, 'assets'), { recursive: true });
    writeJson(join(projectRoot, 'assets/manifest.json'), { schemaVersion: 2, id: 'app-assets', files: ['assets/surface.js', 'assets/surface.css'], surfaces: [{ id: 'main', entry: 'assets/surface.js', stylesheet: 'assets/surface.css', elements: ['title'] }], knownMismatches: ['Starter only; implement from scoped native observations before claiming fidelity.'] });
    writeFileSync(join(projectRoot, 'assets/surface.js'), `// Replace this starter with editable elements from the recorded native surface.
export function mount(container) {
  const root = container.ownerDocument.createElement('section'); root.dataset.captureId = 'main'; container.append(root);
  let destroyed = false;
  const api = {
    async ready() { await container.ownerDocument.fonts.ready; return api; },
    render({state, props = {}, time = 0} = {}) {
      if (destroyed) throw new Error('Surface is destroyed');
      root.dataset.state = state || ''; root.dataset.time = String(time);
      const title = container.ownerDocument.createElement('h1'); title.dataset.elementId = 'title';
      title.textContent = props.title ?? 'Native UI reconstruction'; root.replaceChildren(title);
      return api;
    },
    destroy() { root.remove(); destroyed = true; }
  };
  return api;
}
`);
    writeFileSync(join(projectRoot, 'assets/surface.css'), '[data-capture-id="main"] { font: 16px system-ui; }\n');
    writeFileSync(join(projectRoot, 'web/index.html'), '<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Native UI reconstruction</title><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="../assets/surface.css"><main id="app"></main><script type="module" src="app.js"></script></html>\n');
    writeFileSync(join(projectRoot, 'web/styles.css'), ':root { font-family: system-ui, sans-serif; } body { margin: 0; }\n');
    writeFileSync(join(projectRoot, 'web/app.js'), `import { mount } from '../assets/surface.js';
const params = new URLSearchParams(location.search);
const surface = mount(document.querySelector('#app'));
window.__nativeUI = {ready: () => surface.ready(), seek: time => surface.render({state: params.get('state'), time})};
surface.render({state: params.get('state'), time: 0});
await surface.ready(); document.body.dataset.ready = 'true';
`);
  }
  const fixture = demo ? readJson(join(toolkitRoot, 'templates/fixtures/default.json')) : { schemaVersion: 1, id: 'default', version: '1', implementationStatus: 'observe-first', controls: {}, notes: 'Record the selected state with reproducible content. Add only clock, account, network or animation controls that this scope actually needs. No controls are implemented by this file.' }; writeJson(join(projectRoot, 'fixtures/default.json'), fixture);
  if (inventory) writeJson(join(projectRoot, 'inventory.json'), inventory);
  writeJson(configPath, config);
  const context = readFileSync(join(toolkitRoot, 'CONTEXT.md'), 'utf8')
    .replace('- Native app:', `- Native app: ${config.name}`)
    .replace('- Web target:', `- Web target: ${join(projectRoot, 'web/index.html')}`)
    .replace('- Repository/path:', `- Repository/path: ${source ? resolve(source) : 'No source supplied; document observed scope.'}`)
    .replace('- Launch command:', `- Launch command: ${app ? `Set the launch procedure for ${resolve(app)} after native preflight.` : 'Set the app build/launch procedure after native preflight.'}`);
  writeFileSync(join(projectRoot, 'CONTEXT.md'), context);
  const version = readJson(join(toolkitRoot, 'package.json')).version;
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: toolkitRoot, encoding: 'utf8' });
  writeJson(join(projectRoot, 'toolkit.json'), { version, commit: revision.status === 0 ? revision.stdout.trim() : null, dirty: Boolean(spawnSync('git', ['status', '--porcelain'], { cwd: toolkitRoot, encoding: 'utf8' }).stdout?.trim()), path: toolkitRoot, repository: 'https://github.com/metedata/native-ui-autoresearch' });
  writeFileSync(join(projectRoot, 'AGENTS.md'), `# Reconstruction context

Read CONTEXT.md, ui-research.config.json and generated STATUS.md when present. toolkit.json locates and pins the toolkit; detailed contracts live there and are read on demand.

1. Establish the user's purpose, selected states/surfaces, still/motion/interaction needs, environments and deliberate omissions. Record confirmed scope in the config; never infer full-app scope from a website request.
2. Follow docs/AGENT_WORKFLOW.md in the located toolkit. Use its scripts/ui.mjs front door: discover, capture, compare, export.
3. Capture actual native pixels and fresh observations; generate metadata with capture. Missing facts remain missing.
4. Implement one scoped surface end to end, then expand. Use ordinary editing tools in an isolated worktree. Preserve context/sibling guards and immutable references.
5. Compare the exact candidate; finish full scoped verification before accepted export. A ready asset is not proof of full-app coverage.

STATUS.md is generated evidence; CONTEXT.md holds decisions and unanswered questions. Existing user authorization carries forward. Use only computer-use APIs available in this host.
`);
  writeFileSync(join(projectRoot, 'CLAUDE.md'), '# Claude entry point\n\nRead AGENTS.md and follow its shared workflow.\n');
  writeFileSync(join(projectRoot, 'GETTING_STARTED.md'), `# ${config.name}

${demo ? 'Browser-only smoke demo; no native fidelity claim.' : 'Start by agreeing what the user needs recreated. The native state list is intentionally empty.'}

Run \`node ${shellQuote(join(toolkitRoot, 'scripts/ui.mjs'))} discover --config ${shellQuote(configPath)}\`.

Use a confirmed scope JSON with discover --scope /path/to/scope.json. Then capture original native observations, compare editable assets, and export the verified scope. Read the toolkit's docs/SCOPE.md for video, website and full-app examples.

The toolkit lives at the path in toolkit.json. Read detailed docs there on demand. This project has a small generic asset module and preview; implementing native fidelity is the next step.
`);
  return { projectRoot, configPath, config, inventorySummary: inventory ? { sources: inventory.sources.length, nodes: inventory.nodes.length } : null };
}

if (isMain(import.meta.url)) {
  try {
    const options = args(); const result = initializeProject({ directory: options.directory, name: options.name, source: options.source, app: options.app, platform: options.platform || 'macos', binaryOnly: Boolean(options['binary-only']), demo: Boolean(options.demo), scope: options.scope ? readJson(resolve(options.scope)) : undefined });
    const report = await diagnose({ config: result.config, configPath: result.configPath });
    writeJson(join(result.projectRoot, 'doctor.json'), report);
    console.log(`Created ${result.configPath}\nMode: ${result.config.mode}\nDoctor: ${report.status}; see ${join(result.projectRoot, 'doctor.json')}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
