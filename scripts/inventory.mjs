#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, extname, relative, resolve } from 'node:path';
import { args, digest, isMain, readJson, walkFiles, writeJson } from './automation/io.mjs';

const SOURCE_EXTENSIONS = new Set(['.swift', '.m', '.mm', '.h', '.xib', '.storyboard']);
const ASSET_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.heic', '.pdf', '.svg', '.webp', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mov']);
const OMIT = new Set(['.git', 'node_modules', 'DerivedData', '.build', '.worktrees', '.backups', 'Pods', 'Carthage']);
function cleanSource(text) {
  // Preserve line numbers and strings; remove comments to avoid announcing commented-out UI as discovered.
  return text.replace(/\"(?:\\.|[^\"\\])*\"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, match => match.startsWith('"') ? match : match.replace(/[^\n]/g, ' '));
}
function gitInfo(root) {
  const run = arguments_ => spawnSync('git', ['-C', root, ...arguments_], { encoding: 'utf8', timeout: 5000 });
  const head = run(['rev-parse', 'HEAD']); const dirty = run(['status', '--porcelain']);
  return { commit: head.status === 0 ? head.stdout.trim() : null, dirty: dirty.status === 0 ? Boolean(dirty.stdout.trim()) : null };
}

/** Conservative source discovery, never a substitute for replayed native observations. */
export function scanInventory({ sourceRoots, sourceRoot, projectRoot = process.cwd(), maxFiles = 20000, maxFileBytes = 2_000_000, platform = 'unknown' } = {}) {
  const roots = (sourceRoots || [sourceRoot]).filter(Boolean).map(path => resolve(projectRoot, path));
  if (!roots.length) throw new Error('Supply --source or native.sourceRoots to inventory native source.');
  const nodes = []; const edges = []; const tokens = []; const icons = []; const assets = []; const sources = []; const diagnostics = [];
  const seen = new Set(); const ids = new Set();
  const add = node => { if (!ids.has(node.id)) { ids.add(node.id); nodes.push({ required: true, status: 'inferred', confidence: 'heuristic', ...node }); } return node.id; };
  for (const root of roots) {
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`Native source root is not a directory: ${root}`);
    for (const path of walkFiles(root, { exclude: OMIT, maxFiles })) {
      if (seen.has(path)) continue; seen.add(path);
      const extension = extname(path).toLowerCase(); const sourcePath = relative(projectRoot, path); const size = statSync(path).size;
      if (ASSET_EXTENSIONS.has(extension)) {
        const font = ['.ttf', '.otf', '.woff', '.woff2'].includes(extension);
        const item = { id: `asset:${sourcePath}`, type: 'asset', name: basename(path), file: sourcePath, sha256: digest(readFileSync(path)), bytes: size, kind: font ? 'font' : 'media', provenance: { source: sourcePath, origin: 'native-project', distribution: 'unreviewed', license: null } };
        assets.push(item); add(item); continue;
      }
      if (basename(path) === 'Contents.json' && path.includes('.xcassets')) {
        try {
          const value = readJson(path); const catalog = dirname(sourcePath); const type = catalog.endsWith('.colorset') ? 'token' : 'asset';
          const item = { id: `${type}:${catalog}`, type, name: basename(catalog).replace(/\.(colorset|imageset|appiconset)$/, ''), kind: type === 'token' ? 'color-catalog' : 'asset-catalog', file: sourcePath, value, sha256: digest(readFileSync(path)), provenance: { source: sourcePath, distribution: 'unreviewed', license: null } };
          (type === 'token' ? tokens : assets).push(item); add(item);
        } catch (error) { diagnostics.push({ source: sourcePath, message: `Unreadable asset catalog: ${error.message}` }); }
        continue;
      }
      if (!SOURCE_EXTENSIONS.has(extension)) continue;
      if (size > maxFileBytes) { diagnostics.push({ source: sourcePath, message: `Skipped file larger than ${maxFileBytes} bytes.` }); continue; }
      const text = readFileSync(path, 'utf8'); const cleaned = cleanSource(text); const lines = cleaned.split('\n');
      sources.push({ file: sourcePath, sha256: digest(text), bytes: size, language: extension.slice(1) });
      let owner = null; let ownerDepth = -1; let depth = 0;
      const counts = new Map();
      for (let offset = 0; offset < lines.length; offset++) {
        const line = lines[offset]; const source = { file: sourcePath, line: offset + 1 };
        const declaration = line.match(/\b(?:struct|class|enum)\s+(\w+)\s*:\s*([^\{]+)/);
        if (declaration && /\b(View|App|Scene|NSView|UIView|NSViewController|UIViewController|NSWindow|UIWindow|NSPanel)\b/.test(declaration[2])) {
          const surface = /\b(App|Scene|NSWindow|UIWindow|NSPanel|UIViewController|NSViewController)\b/.test(declaration[2]);
          owner = add({ id: `source:${sourcePath}#${declaration[1]}`, type: surface ? 'surface' : 'component', name: declaration[1], source, framework: declaration[2].trim(), evidence: [{ kind: 'source-declaration', ...source, sha256: digest(line) }] });
          ownerDepth = depth;
        }
        const objc = line.match(/@interface\s+(\w+)\s*:\s*(NSView|UIView|NSWindow|UIWindow|NSPanel|NSViewController|UIViewController)\b/);
        if (objc) owner = add({ id: `source:${sourcePath}#${objc[1]}`, type: /Window|Panel|Controller/.test(objc[2]) ? 'surface' : 'component', name: objc[1], framework: objc[2], source });
        const ownerName = owner || `source:${sourcePath}`;
        const nextId = kind => { const key = `${ownerName}:${kind}`; const count = (counts.get(key) || 0) + 1; counts.set(key, count); return `${key}:${count}`; };
        const contained = id => { if (owner) edges.push({ from: owner, to: id, relation: 'contains', confidence: 'heuristic' }); };
        for (const match of line.matchAll(/\b(Button|Text|Image|Toggle|Slider|TextField|SecureField|Picker|ProgressView|List|Table|ScrollView|Menu|NavigationLink|TabView)\s*\(\s*(?:"((?:\\.|[^"\\])*)")?/g)) {
          const id = add({ id: nextId(match[1]), type: 'element', role: match[1], label: match[2] || null, source }); contained(id);
        }
        for (const match of line.matchAll(/\.(sheet|popover|alert|confirmationDialog|contextMenu|fullScreenCover|help)\s*(?:\(|\{)/g)) {
          const id = add({ id: nextId(match[1]), type: 'surface', kind: match[1], source, reachability: 'unknown' }); contained(id);
        }
        for (const match of line.matchAll(/\b(WindowGroup|Window|MenuBarExtra|Settings|DocumentGroup|ImmersiveSpace)\s*(?:\(|\{)/g)) {
          const id = add({ id: nextId(match[1]), type: 'surface', kind: match[1], source, reachability: 'unknown' }); contained(id);
        }
        const binding = line.match(/@(?:State|StateObject|FocusState|Binding|Published|AppStorage|SceneStorage)(?:\([^)]*\))?(?:\s+\w+)*\s+var\s+(\w+)(?:\s*:\s*([^=\{]+))?(?:\s*=\s*(.*))?/);
        if (binding) {
          const id = add({ id: `${ownerName}:binding:${binding[1]}`, type: 'state', name: binding[1], source, declarationOnly: true, valueType: binding[2]?.trim() || null, initialExpression: binding[3]?.trim() || null, reachability: 'unknown', notes: 'State variable, not a verified renderable state or an exhaustive combination list.' }); contained(id);
        }
        for (const match of line.matchAll(/(?:systemName|systemSymbolName)\s*:\s*"([^"]+)"/g)) {
          const item = { id: `symbol:${match[1]}`, type: 'asset', kind: 'system-symbol', name: match[1], source, provenance: { origin: 'Apple system symbol', distribution: 'platform-license-review-required' } };
          icons.push(item); add(item); if (owner) edges.push({ from: owner, to: item.id, relation: 'dependsOn' });
        }
        const token = line.match(/\b(?:static\s+)?(?:let|var)\s+(\w+)\s*(?::\s*([\w.]+))?\s*=\s*(.+)/);
        if (token && (/\b(?:Color|NSColor|UIColor|Font|NSFont|UIFont|CGFloat)\s*[.(]/.test(token[3]) || /(?:color|font|spacing|padding|radius|width|height|size|opacity|blur|shadow)/i.test(token[1]))) {
          const item = { id: `token:${sourcePath}#${token[1]}`, type: 'token', name: token[1], value: token[3].trim(), valueType: token[2] || null, source, translation: 'requires-native-render-validation' };
          tokens.push(item); add(item); if (owner) edges.push({ from: owner, to: item.id, relation: 'dependsOn' });
        }
        for (const match of line.matchAll(/\.(font|padding|cornerRadius|blur|opacity|frame|shadow)\s*\(([^\n]*?)\)/g)) {
          const item = { id: nextId(`layout-${match[1]}`), type: 'token', name: match[1], kind: 'layout-expression', value: match[2], source, translation: 'requires-native-render-validation' };
          tokens.push(item); add(item); if (owner) edges.push({ from: owner, to: item.id, relation: 'dependsOn' });
        }
        if (['.xib', '.storyboard'].includes(extension)) {
          for (const match of line.matchAll(/<(window|viewController|view|button|textField|label|imageView|menu|menuItem)\b[^>]*\bid="([^"]+)"/g)) add({ id: `interface:${sourcePath}#${match[2]}`, type: /window|Controller|menu$/.test(match[1]) ? 'surface' : 'element', role: match[1], source });
        }
        const braces = line.replace(/"(?:\\.|[^"\\])*"/g, '');
        depth += (braces.match(/\{/g) || []).length - (braces.match(/\}/g) || []).length;
        if (owner && ownerDepth >= 0 && depth <= ownerDepth && /\}/.test(braces)) { owner = null; ownerDepth = -1; }
      }
    }
  }
  return {
    schemaVersion: 1, scannerVersion: '1.0.0', createdAt: new Date().toISOString(), platform,
    discoveryMethod: 'heuristic-source-scan', exhaustive: false,
    limitations: ['Source parsing identifies declarations and literal expressions; it does not execute native code.', 'Conditional compilation, generated UI, custom drawing, runtime content, accessibility merging and external/system-hosted surfaces require native discovery.', 'Inferred state declarations are not proof that a renderable combination exists.'],
    provenance: roots.map(root => ({ sourceRoot: relative(projectRoot, root) || '.', ...gitInfo(root) })),
    sourceFingerprint: digest(sources.map(source => `${source.file}:${source.sha256}`).sort().join('\n')),
    sources, nodes, edges, tokens, icons: [...new Map(icons.map(icon => [icon.id, icon])).values()], assets, diagnostics,
    unknowns: [{ id: 'native-reachability', description: 'Observe and replay source discoveries in the native app; classify unreachable and system-hosted surfaces.', reason: 'A heuristic source inventory is not an exhaustive native surface census.' }, ...diagnostics.map((entry, index) => ({ id: `scan-diagnostic-${index + 1}`, description: entry.message, source: entry.source }))],
  };
}

if (isMain(import.meta.url)) {
  try {
    const options = args(); const configPath = resolve(options.config || 'ui-research.config.json');
    const config = existsSync(configPath) ? readJson(configPath) : {}; const projectRoot = dirname(configPath);
    const inventory = scanInventory({ sourceRoots: options.source ? [options.source] : config.native?.sourceRoots || (config.native?.sourcePath ? [config.native.sourcePath] : []), projectRoot, platform: options.platform || config.native?.platform, maxFiles: options['max-files'] ? Number(options['max-files']) : undefined });
    const output = resolve(projectRoot, options.output || config.coverage?.inventory || 'inventory.json'); writeJson(output, inventory);
    console.log(`Discovered ${inventory.nodes.length} inferred items in ${inventory.sources.length} native source files. Native exploration remains required.\nInventory: ${output}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
