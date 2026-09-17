import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import os from 'node:os';

export const PROTOCOL_VERSION = 1;
export const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function withNativeSessionLock(sessionKey,operation) {
  const file=path.join(os.tmpdir(),`native-ui-${sha256(sessionKey).slice(0,24)}.lock`);
  const handle=await fs.open(file,'wx');
  try{return await operation();}finally{await handle.close();await fs.unlink(file);}
}
export class UnsupportedCapability extends Error {
  constructor(name) { super(`Operator does not support ${name}`); this.code = 'UNSUPPORTED_CAPABILITY'; }
}
export function requireCapability(capabilities, name) {
  if (capabilities[name] !== true) throw new UnsupportedCapability(name);
}
export async function writeJSON(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
export async function run(command, args = [], { timeout = 30000, env = {}, cwd, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${command} exceeded ${timeout} ms`)); }, timeout);
    child.stdout.on('data', value => { stdout += value; });
    child.stderr.on('data', value => { stderr += value; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error(`${command} exited ${code}: ${stderr || stdout}`)); });
    child.stdin.end(input);
  });
}

// The command is a local, explicitly configured adapter. No shell interpolation.
// Each request is one JSON object on stdin; stdout must be one JSON response.
export class CommandOperator {
  constructor({ command, args = [], timeout = 30000 }) { Object.assign(this, { command, args, timeout }); }
  async request(method, params = {}) {
    const response = JSON.parse(await run(this.command, this.args, {
      timeout: this.timeout, input: JSON.stringify({ protocolVersion: PROTOCOL_VERSION, method, params }) + '\n'
    }));
    if (response.error) { const error = new Error(response.error.message); error.code = response.error.code; throw error; }
    if (!('result' in response)) throw new Error('Adapter omitted result');
    return response.result;
  }
  capabilities() { return this.request('capabilities'); }
  observe(params) { return this.request('observe', params); }
  act(params) { return this.request('act', params); }
  reset(params) { return this.request('reset', params); }
  waitForState(params) { return this.request('waitForState', params); }
  capture(params) { return this.request('capture', params); }
  record(params) { return this.request('record', params); }
}

// Host computer-use tools run in the agent, never inside plain Node. A mailbox
// carries explicit requests; the host reads them, calls its real tools, then
// writes matching responses. Missing responses timeout rather than fabricate UI.
export class ComputerUseBridge {
  constructor(directory, { timeout = 120000, pollInterval = 100 } = {}) {
    this.directory = path.resolve(directory); this.timeout = timeout; this.pollInterval = pollInterval;
  }
  async request(method, params = {}) {
    const id = crypto.randomUUID();
    await writeJSON(path.join(this.directory, 'requests', `${id}.json`), { id, protocolVersion: 1, method, params, createdAt: new Date().toISOString() });
    const start = Date.now();
    while (Date.now() - start < this.timeout) {
      try {
        const result = JSON.parse(await fs.readFile(path.join(this.directory, 'responses', `${id}.json`), 'utf8'));
        if (result.id !== id || result.protocolVersion !== 1) throw new Error('Mismatched computer-use response');
        if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
        if (!('result' in result)) throw new Error('Computer-use response omitted result');
        return result.result;
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await delay(this.pollInterval);
    }
    throw new Error(`Computer-use host did not answer ${method}; pending request ${id}`);
  }
  capabilities() { return this.request('capabilities'); }
  observe(params) { return this.request('observe', params); }
  act(params) { return this.request('act', params); }
  reset(params) { return this.request('reset', params); }
  waitForState(params) { return this.request('waitForState', params); }
  capture(params) { return this.request('capture', params); }
  record(params) { return this.request('record', params); }
}

export function flattenElements(elements = [], ancestors = []) {
  return elements.flatMap(element => { const value = { ...element, ancestors }; return [value, ...flattenElements(element.children, [...ancestors, value])]; });
}
export function normalizeRole(role) {
  const name = String(role || '').replace(/^AX/, '');
  return ({ TextArea: 'textView', Checkbox: 'checkBox', CheckBox: 'checkBox' })[name] || name.charAt(0).toLowerCase() + name.slice(1);
}
export function matchesLocator(element, locator) {
  if (!locator || (!locator.identifier && !(locator.role && locator.label))) throw new Error('Locator requires identifier or role and label');
  return (!locator.identifier || element.identifier === locator.identifier) &&
    (!locator.role || normalizeRole(element.role) === normalizeRole(locator.role)) && (!locator.label || element.label === locator.label) &&
    (!locator.ancestor || element.ancestors?.some(item => matchesLocator(item, locator.ancestor)));
}
export function locate(observation, locator) {
  const matches = flattenElements(observation.elements).filter(element => matchesLocator(element, locator));
  if (matches.length !== 1) throw new Error(`Semantic locator matched ${matches.length} elements; refusing ambiguous action`);
  return matches[0];
}
export function assertExpected(observation, expected = {}) {
  if (expected.state && observation.state !== expected.state) throw new Error(`Expected state ${expected.state}, observed ${observation.state ?? 'unknown'}`);
  for (const locator of expected.present ?? []) locate(observation, locator);
  for (const locator of expected.absent ?? []) {
    if (flattenElements(observation.elements).some(element => matchesLocator(element, locator))) throw new Error('Unexpected element remains present');
  }
  if (expected.fixture && observation.fixture !== expected.fixture) throw new Error('Fixture identity does not match');
  for (const assertion of expected.assertions ?? []) {
    if (!['value', 'label', 'enabled', 'hittable', 'selected'].includes(assertion.property)) throw new Error(`Unsupported assertion property ${assertion.property}`);
    const element = locate(observation, assertion.locator);
    if (!Object.hasOwn(element, assertion.property)) throw new Error(`Observed element does not expose ${assertion.property}`);
    if (element[assertion.property] !== assertion.equals) throw new Error(`Expected ${assertion.property} ${JSON.stringify(assertion.equals)}, observed ${JSON.stringify(element[assertion.property])}`);
  }
}
export function validateAction(action, observation, { disposable = false, allowedEffects = [] } = {}) {
  const effect = action.effect ?? 'local';
  if (!['local', 'fixture', 'send', 'purchase', 'delete', 'permission', 'external'].includes(effect)) throw new Error(`Unknown effect ${effect}`);
  if (effect === 'fixture' && !disposable) throw new Error('Fixture actions require a disposable environment');
  if (!['local', 'fixture'].includes(effect) && !allowedEffects.includes(effect)) throw new Error(`Action boundary: ${effect} requires explicit authorization in allowedEffects`);
  if (action.locator) return { ...action, resolvedElement: locate(observation, action.locator) };
  if (action.point) {
    const anchor = action.visualAnchor;
    if (!anchor?.identifier || !anchor.observationHash || !anchor.bounds || !anchor.coordinateSpace) throw new Error('Coordinate action requires a reacquired visual anchor, screenshot hash, bounds and coordinate space');
    if (anchor.observationHash !== observation.screenshot?.sha256) throw new Error('Visual anchor is stale; reacquire against the current screenshot');
    if (anchor.coordinateSpace !== observation.coordinateSpace) throw new Error('Coordinate transform does not match observation');
    const { x, y } = action.point, b = anchor.bounds;
    if (![x, y, b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0 || x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) throw new Error('Coordinate outside grounded visual anchor');
    return action;
  }
  if (!['key', 'wait', 'fixture'].includes(action.type)) throw new Error('Action requires semantic locator or grounded visual anchor');
  return action;
}
