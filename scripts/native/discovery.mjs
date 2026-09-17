import fs from 'node:fs/promises';
import path from 'node:path';
import { sha256, flattenElements } from './protocol.mjs';

async function filesUnder(root, { maxFiles = 5000 } = {}) {
  const output = [];
  async function visit(directory) {
    for (const item of await fs.readdir(directory, { withFileTypes: true })) {
      if (item.isSymbolicLink() || ['.git', '.build', 'DerivedData', 'node_modules', '.worktrees'].includes(item.name)) continue;
      const file = path.join(directory, item.name);
      if (item.isDirectory()) await visit(file); else output.push(file);
      if (output.length > maxFiles) throw new Error(`Source discovery exceeded ${maxFiles} files; narrow the source root`);
    }
  }
  await visit(root); return output;
}

// Extraction is deliberately conservative. Syntax matches are hypotheses with
// source locations, not proof that a branch is reachable or visible.
export async function discoverSource(sourceRoot) {
  const root = path.resolve(sourceRoot); const files = await filesUnder(root);
  const declarations = [], tokens = [], assets = [];
  const rules = [
    ['component', /\b(?:struct|class)\s+(\w+)\s*:\s*(?:View|NSView|UIView|NSViewController|UIViewController)/g],
    ['surface', /\b(WindowGroup|Window|MenuBarExtra|NavigationStack|NavigationSplitView|TabView)\s*\(/g],
    ['surface', /\.(sheet|popover|confirmationDialog|alert|contextMenu|toolbar|fullScreenCover)\s*[({]/g],
    ['element', /\.accessibilityIdentifier\(\s*"([^"\n]+)"\s*\)/g],
    ['state', /\bcase\s+\.?(\w+)\s*[:=,]/g],
    ['state', /\b(?:state|status|phase)\s*(?:==|=)\s*"([^"\n]+)"/g],
    ['symbol', /(?:systemName|systemImage)\s*:\s*"([^"\n]+)"/g]
  ];
  for (const file of files) {
    const relative = path.relative(root, file);
    if (/\.(png|jpg|jpeg|pdf|svg|ttf|otf|woff2?)$/i.test(file)) {
      assets.push({ id: relative, file, sha256: sha256(await fs.readFile(file)), distribution: 'unreviewed', source: 'original-asset' }); continue;
    }
    if (!/\.(swift|m|mm|h)$/.test(file)) continue;
    const source = await fs.readFile(file, 'utf8'); const hash = sha256(source);
    for (const [kind, regex] of rules) for (const match of source.matchAll(regex)) {
      declarations.push({ id: `${relative}:${match.index}`, kind, name: match[1], status: 'inferred', evidence: { file, line: source.slice(0, match.index).split('\n').length, sourceSha256: hash, excerpt: match[0] } });
    }
    for (const match of source.matchAll(/\b(?:let|var)\s+(\w+)\s*(?::[^=\n]+)?=\s*(Color\([^\n]+|[0-9]+(?:\.[0-9]+)?|"#[a-fA-F0-9]+")/g)) {
      tokens.push({ name: match[1], expression: match[2], file, line: source.slice(0, match.index).split('\n').length, verified: false });
    }
  }
  return { schemaVersion: 1, mode: 'source-assisted', sourceRoot: root, declarations, tokens, assets, limitations: ['Regex extraction is a discovery aid, not a Swift parser.', 'Decorative layers, dynamic branches and system-hosted surfaces require runtime and manual inventory.'] };
}

export function reconcileDiscovery(source, observations, declaredInventory = []) {
  const observed = new Map();
  for (const observation of observations) for (const element of flattenElements(observation.elements)) {
    const key = element.identifier || `${element.role}:${element.label}`;
    if (!key || key === 'undefined:undefined') continue;
    const evidence = observed.get(key) ?? { id: key, role: element.role, label: element.label, observations: [], status: 'observed' };
    evidence.observations.push({ observationId: observation.id, screenshot: observation.screenshot, bounds: element.bounds }); observed.set(key, evidence);
  }
  const nodes = source.declarations.map(declaration => ({ ...declaration, status: observed.has(declaration.name) ? 'observed' : 'inferred', runtime: observed.get(declaration.name) ?? null }));
  for (const [id, value] of observed) if (!source.declarations.some(item => item.name === id)) nodes.push({ ...value, kind: 'element', source: null });
  for (const declared of declaredInventory) if (!nodes.some(item => item.id === declared.id || item.name === declared.id)) nodes.push({ ...declared, status: declared.status ?? 'inferred', runtime: null });
  return {
    schemaVersion: 1, nodes,
    missingRuntime: nodes.filter(item => item.status === 'inferred').map(item => item.id),
    missingSource: nodes.filter(item => item.source === null).map(item => item.id),
    counts: { declared: nodes.length, observed: nodes.filter(item => item.status === 'observed').length },
    unknowns: ['AX can merge or omit visual children.', 'No discovery stopping rule establishes exhaustive application coverage.'],
    source: { tokens: source.tokens, assets: source.assets }
  };
}
