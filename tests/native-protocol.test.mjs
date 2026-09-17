import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ComputerUseBridge, locate, validateAction, sha256, withNativeSessionLock, assertExpected } from '../scripts/native/protocol.mjs';
import { validateJourney, replayJourney, stableCapture, journeyFromTrace } from '../scripts/native/replay.mjs';
import { discoverSource, reconcileDiscovery } from '../scripts/native/discovery.mjs';
import { SimulatorCaptureOperator } from '../scripts/native/ios.mjs';
import { PNG } from 'pngjs';

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), 'native-protocol-test-'));
const observation = { id: 'obs-1', coordinateSpace: 'screen-points', screenshot: { sha256: 'fresh' }, elements: [{ identifier: 'panel', children: [{ identifier: 'save', role: 'button', label: 'Save', bounds: { x: 10, y: 10, width: 20, height: 20 } }] }] };
test('semantic locators preserve ancestor context and reject ambiguity', () => {
  assert.equal(locate(observation, { role: 'button', label: 'Save', ancestor: { identifier: 'panel' } }).identifier, 'save');
  assert.throws(() => locate({ elements: [{ identifier: 'save' }, { identifier: 'save' }] }, { identifier: 'save' }), /2 elements/);
  assert.throws(() => locate(observation, { index: 3 }), /requires identifier/);
});
test('generic property assertions and all absent locators share ancestor/role semantics', () => {
  const observed = { elements: [{ identifier: 'window', children: [{ identifier: 'panel', children: [{ identifier: 'save', role: 'AXButton', label: 'Save', enabled: true, value: 'ready' }] }] }] };
  const locator = { identifier: 'save', role: 'button', label: 'Save', ancestor: { identifier: 'panel', ancestor: { identifier: 'window' } } };
  assert.doesNotThrow(() => assertExpected(observed, { assertions: [{ locator, property: 'value', equals: 'ready' }, { locator, property: 'enabled', equals: true }] }));
  assert.throws(() => assertExpected(observed, { absent: [locator] }), /Unexpected element/);
  assert.throws(() => assertExpected(observed, { assertions: [{ locator, property: 'value', equals: 'saved' }] }), /Expected value/);
  assert.throws(() => assertExpected(observed, { assertions: [{ locator, property: 'hittable', equals: true }] }), /does not expose/);
  assert.throws(() => locate(observed, { ...locator, label: 'Other' }), /0 elements/);
});
test('coordinates require a fresh grounded anchor and matching transform', () => {
  const action = { type: 'tap', point: { x: 15, y: 15 }, visualAnchor: { identifier: 'visual-save', observationHash: 'fresh', coordinateSpace: 'screen-points', bounds: { x: 10, y: 10, width: 20, height: 20 } } };
  assert.doesNotThrow(() => validateAction(action, observation));
  assert.throws(() => validateAction({ ...action, visualAnchor: { ...action.visualAnchor, observationHash: 'old' } }, observation), /stale/);
  assert.throws(() => validateAction({ ...action, point: { x: 80, y: 15 } }, observation), /outside/);
  assert.throws(() => validateAction({ type: 'tap', point: { x: 15, y: 15 } }, observation), /reacquired/);
});
test('risk boundaries fail before action and never infer disposable data', () => {
  const action = { type: 'tap', locator: { identifier: 'save' }, effect: 'purchase' };
  assert.throws(() => validateAction(action, observation), /Action boundary/);
  assert.doesNotThrow(() => validateAction(action, observation, { allowedEffects: ['purchase'] }));
  assert.throws(() => validateAction({ type: 'fixture', effect: 'fixture' }, observation), /disposable/);
});
test('mailbox computer use calls an actual external host and times out without one', async () => {
  const directory = await temp(); const bridge = new ComputerUseBridge(directory, { timeout: 150, pollInterval: 2 });
  const pending = bridge.observe();
  let names = [];
  while (!names.length) { try { names = await fs.readdir(path.join(directory, 'requests')); } catch {} await new Promise(resolve => setTimeout(resolve, 2)); }
  const request = JSON.parse(await fs.readFile(path.join(directory, 'requests', names[0]), 'utf8'));
  await fs.mkdir(path.join(directory, 'responses')); await fs.writeFile(path.join(directory, 'responses', names[0]), JSON.stringify({ protocolVersion: 1, id: request.id, result: observation }));
  assert.equal((await pending).id, 'obs-1');
  await assert.rejects(bridge.capture(), /did not answer capture/);
});
test('source and runtime discovery retain unobserved declarations and unknown owners', async () => {
  const root = await temp(); await fs.writeFile(path.join(root, 'Example.swift'), 'struct Dialog: View { let radius = 18\n Text("Save").accessibilityIdentifier("save")\n Text("Error").accessibilityIdentifier("rare-error") }');
  const source = await discoverSource(root), graph = reconcileDiscovery(source, [observation]);
  assert.equal(source.tokens[0].name, 'radius');
  assert.ok(graph.nodes.some(node => node.name === 'rare-error' && node.status === 'inferred'));
  assert.ok(graph.missingSource.includes('panel'));
  assert.ok(graph.counts.declared > graph.counts.observed);
});
test('stabilization rejects changing frames and nonoriginal screenshots', async () => {
  const directory = await temp(); let frame = 0;
  const operator = { capture: async ({ output }) => { await fs.writeFile(output, `frame${frame++}`); return { path: output, originalResolution: true }; } };
  await assert.rejects(stableCapture(operator, directory, { frames: 2, interval: 1, timeout: 10 }), /did not stabilize/);
  await assert.rejects(stableCapture({ capture: async () => ({ originalResolution: false }) }, directory), /original resolution/);
});
test('target stabilization tolerates changing context but retains full pixels and checks native bounds', async t => {
  const directory = await temp(); t.after(() => fs.rm(directory, { recursive: true, force: true })); let frame = 0;
  const capture = async ({ output }) => {
    const png = new PNG({ width: 8, height: 6 }); png.data.fill(255); png.data[0] = frame++ % 2 ? 0 : 255;
    await fs.writeFile(output, PNG.sync.write(png)); return { path: output, originalResolution: true, displayScale: 1, windowBounds: { x: 100, y: 200, width: 8, height: 6 } };
  };
  const observe = async () => ({ elements: [{ identifier: 'control', bounds: { x: 102, y: 202, width: 2, height: 2 } }] });
  const result = await stableCapture({ capture, observe }, directory, { frames: 2, interval: 1, target: { locator: { identifier: 'control' } } });
  assert.equal(result.stabilization.scope, 'declared-target'); assert.equal(result.stabilization.originalPixelsRetained, true);
  assert.notEqual(result.stabilization.observations[0].sha256, result.stabilization.observations[1].sha256);
  assert.equal(PNG.sync.read(await fs.readFile(result.path)).width, 8);
  let boundsX = 0;
  await assert.rejects(stableCapture({ capture, observe: async () => ({ elements: [{ identifier: 'control', bounds: { x: 102 + boundsX++ % 2, y: 202, width: 2, height: 2 } }] }) }, directory, { frames: 2, interval: 1, timeout: 30, target: { locator: { identifier: 'control' } } }), /did not stabilize/);
  await assert.rejects(stableCapture({ capture }, directory, { frames: 2, interval: 1, target: { bounds: { x: 7, y: 0, width: 3, height: 2 } } }), /outside original capture/);
});
test('replay keeps native evidence immutable, records assertions and risk failures', async () => {
  const directory = await temp(); let performed = 0;
  const operator = {
    sessionKey: directory, capabilities: async () => ({ observe: true, capture: true, tap: true, originalResolution: true }),
    observe: async () => observation, act: async () => { performed++; },
    capture: async ({ output }) => { await fs.writeFile(output, 'stable native pixels'); return { path: output, adapter: 'fixture-test', originalResolution: true }; }
  };
  const journey = { schemaVersion: 1, id: 'test', platform: 'macos', environment: { bundleId: 'test.app', mode: 'binary-only', disposable: true }, steps: [{ id: 'ready', actions: [{ type: 'tap', locator: { identifier: 'save' } }], expected: { present: [{ identifier: 'save' }] }, stabilization: { frames: 2, interval: 1 } }] };
  const result = await replayJourney(operator, journey, directory);
  assert.equal(performed, 1); assert.equal(result.acceptanceStatus, 'unevaluated');
  assert.equal(result.captures[0].capture.sha256, sha256('stable native pixels'));
  assert.equal(result.captures[0].authoritative, false);
  await assert.rejects(replayJourney(operator, journey, directory), /EEXIST/);
  const bad = structuredClone(journey); bad.steps[0].actions[0].effect = 'send';
  await assert.rejects(replayJourney(operator, bad, await temp()), /Action boundary/);
  assert.equal(performed, 1);
});
test('journeys reject unsafe paths, duplicate IDs and unbounded reset', () => {
  const journey = { schemaVersion: 1, id: 'test', platform: 'macos', environment: { bundleId: 'app', mode: 'binary-only', disposable: false }, steps: [{ id: '../escape', expected: { state: 'rest' } }] };
  assert.throws(() => validateJourney(journey), /pattern|safe file name/);
  journey.steps[0].id = 'rest'; journey.reset = {}; assert.throws(() => validateJourney(journey), /disposable/);
});
test('exploration trace becomes portable journey and rejects ephemeral indices', async () => {
  const options = { id: 'recorded', platform: 'macos', environment: { bundleId: 'app', mode: 'binary-only', disposable: true } };
  const records = [{ type: 'interaction', id: 'save', action: { type: 'tap', locator: { identifier: 'save' } }, before: observation, after: {...observation,id:'after'}, expected: { present: [{ identifier: 'save' }] } }];
  assert.equal((await journeyFromTrace(records, options)).steps.length, 1);
  records[0].action.locator.index = 3; await assert.rejects(journeyFromTrace(records, options), /Ephemeral/);
});
test('simulator adapter refuses to pretend simctl can inspect or act', async () => {
  assert.throws(() => new SimulatorCaptureOperator({ device: 'booted' }), /explicit dedicated/);
  const operator = new SimulatorCaptureOperator({ device: 'dedicated', bundleId: 'app' });
  assert.equal((await operator.capabilities()).observe, false);
  assert.throws(() => operator.act({ type: 'tap' }), /does not support/);
});
test('native sessions serialize the same device and release after failures',async()=>{
  const key=await temp();let release;
  const first=withNativeSessionLock(key,()=>new Promise(resolve=>{release=resolve;}));
  while(!release)await new Promise(resolve=>setTimeout(resolve,1));
  await assert.rejects(withNativeSessionLock(key,async()=>{}),/EEXIST/);
  release();await first;
  await assert.rejects(withNativeSessionLock(key,async()=>{throw new Error('fixture failed');}),/fixture failed/);
  await withNativeSessionLock(key,async()=>{});
});
