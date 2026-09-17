import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { scopedStates } from './scope.mjs';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const EVALUATOR_VERSION = '2.1.0';
export const camel = key => key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
export function parseArgs(argv = process.argv.slice(2), allowed) {
  const result = {};
  const permitted = allowed && new Set(allowed.map(camel));
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) throw new Error(`Unexpected argument: ${token}`);
    const [raw, ...equal] = token.slice(2).split('=');
    const negative = raw.startsWith('no-');
    const key = camel(negative ? raw.slice(3) : raw);
    if (permitted && !permitted.has(key)) throw new Error(`Unknown option: --${raw}`);
    const value = negative ? false : equal.length ? equal.join('=') : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    if (Object.hasOwn(result, key)) result[key] = [...(Array.isArray(result[key]) ? result[key] : [result[key]]), value];
    else result[key] = value;
  }
  return result;
}
export function loadConfig(configPath = 'ui-research.config.json', { profile } = {}) {
  const absolutePath = resolve(configPath);
  let config = JSON.parse(readFileSync(absolutePath, 'utf8'));
  if(profile)config=applyProfile(config,profile);
  const projectRoot = dirname(absolutePath);
  Object.defineProperty(config, '__projectRoot', { value: projectRoot, enumerable: false });
  Object.defineProperty(config, '__configPath', { value: absolutePath, enumerable: false });
  return { config, configPath: absolutePath, projectRoot };
}
export function applyProfile(config, name) {
  if(typeof name!=='string'||!/^[a-zA-Z0-9._-]+$/.test(name))throw new Error('Invalid profile name.');
  const profile=config.profiles?.[name];
  if(!profile)throw new Error(`Unknown validation profile: ${name}`);
  const allowed=new Set(['description','target','stateIds','stateOverrides']);
  for(const key of Object.keys(profile))if(!allowed.has(key))throw new Error(`Unsupported profile option: ${key}`);
  const result=structuredClone(config),overrides=profile.stateOverrides||{};
  const ids=new Set(result.states.map(state=>state.id));
  for(const id of [...(profile.stateIds||[]),...Object.keys(overrides)])if(!ids.has(id))throw new Error(`Profile ${name} refers to unknown state ${id}`);
  result.target={...result.target,...profile.target,viewport:{...result.target.viewport,...profile.target?.viewport}};
  result.states=result.states.filter(state=>!profile.stateIds||profile.stateIds.includes(state.id)).map(state=>{
    const override=overrides[state.id]||{};
    for(const key of Object.keys(override))if(!['url','reference','fixture','fixtureHash','capture','expected','assertions','environment'].includes(key))throw new Error(`Profile cannot override ${key}`);
    return {...state,...override};
  });
  if(!result.states.length)throw new Error('A validation profile must contain at least one state.');
  result.selectedProfile=name;
  result.outputDir=`${config.outputDir}/profiles/${name}`;
  return result;
}
export function projectPath(config, path) { return resolve(config.__projectRoot || repoRoot, path); }
export function within(root, path) {
  const rel = relative(resolve(root), resolve(path));
  return rel === '' || (!rel.startsWith('..' + '/') && rel !== '..' && !isAbsolute(rel));
}
export function selectStates(config, args) {
  const states = scopedStates(config);
  const requested = args.state ? (Array.isArray(args.state) ? args.state : String(args.state).split(',')) : null;
  if (requested) {
    const found = requested.map(id => states.find(s => s.id === id));
    if (found.some(s => !s)) throw new Error(`Unknown state: ${requested.filter((_, i) => !found[i]).join(', ')}`);
    return found;
  }
  if (args.family) {
    const found = states.filter(s => s.family === args.family);
    if (!found.length) throw new Error(`Unknown family: ${args.family}`);
    return found;
  }
  if (args.all) return states;
  throw new Error('Choose --state <id>, --family <id>, or --all.');
}
export const slug = value => String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
export const timestampId = () => `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
export const readPng = path => PNG.sync.read(readFileSync(path));
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const hashFile = path => sha256(readFileSync(path));
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
export const fingerprint = value => sha256(stableJson(value));
export function writeJson(path, value, { exclusive = false } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  const content = `${JSON.stringify(value, null, 2)}\n`;
  if (exclusive) return writeFileSync(path, content, { flag: 'wx' });
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, content); renameSync(temp, path);
}
export function resolveTargetUrl(config, state) {
  const value = config.target.baseUrl;
  const base = /^[a-z]+:/i.test(value) ? value : pathToFileURL(projectPath(config, value)).href;
  if (!state.url) return base;
  if (state.url.startsWith('?') || state.url.startsWith('#')) { const url = new URL(base); if (state.url.startsWith('?')) url.search = state.url; else url.hash = state.url; return url.href; }
  return new URL(state.url, base).href;
}
export const isMain = meta => !!process.argv[1] && fileURLToPath(meta) === resolve(process.argv[1]);
export function readJson(path, fallback) { return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback; }
