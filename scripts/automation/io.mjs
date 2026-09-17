import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export function readJson(path) { return JSON.parse(readFileSync(path, 'utf8')); }
export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}
export function digest(value) { return createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex'); }
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
export function args(argv = process.argv.slice(2)) {
  const result = {};
  for (let index = 0; index < argv.length; index++) {
    if (!argv[index].startsWith('--')) throw new Error(`Unexpected argument: ${argv[index]}`);
    const key = argv[index].slice(2);
    if (key.startsWith('no-')) result[key.slice(3)] = false;
    else if (argv[index + 1] && !argv[index + 1].startsWith('--')) result[key] = argv[++index];
    else result[key] = true;
  }
  return result;
}
export function isMain(url) { return Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(url); }
export function contained(root, path) {
  const rel = relative(resolve(root), resolve(path));
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}
export function safePath(root, path) {
  if (typeof path !== 'string' || !path || isAbsolute(path) || path.includes('\0') || path.split(/[\\/]/).includes('..')) throw new Error(`Unsafe relative path: ${path}`);
  const absolute = resolve(root, path);
  if (!contained(root, absolute)) throw new Error(`Path escapes project: ${path}`);
  let cursor = resolve(root);
  for (const segment of relative(root, absolute).split(sep).filter(Boolean)) {
    cursor = resolve(cursor, segment);
    if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) throw new Error(`Symlinks are not allowed in candidate paths: ${path}`);
  }
  return absolute;
}
export function walkFiles(root, { exclude = new Set(['.git', 'node_modules', 'DerivedData', '.build', '.worktrees', '.backups']), maxFiles = 50000 } = {}) {
  const files = [];
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (exclude.has(entry.name) || entry.isSymbolicLink()) continue;
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) {
        files.push(path);
        if (files.length > maxFiles) throw new Error(`File limit ${maxFiles} exceeded; narrow the source roots.`);
      }
    }
  }
  visit(root);
  return files;
}
