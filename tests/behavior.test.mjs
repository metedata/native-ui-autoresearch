import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { PNG } from 'pngjs';
import { replayJourney } from '../scripts/native/replay.mjs';
import { captureState } from '../scripts/capture.mjs';
import { inspectBehavior, listBehaviorInputs } from '../scripts/behavior.mjs';
import { inspectReference } from '../scripts/evidence.mjs';
import { hashFile, fingerprint, writeJson } from '../scripts/core.mjs';
import { evaluateBatch } from '../scripts/acceptance.mjs';
import { snapshotInputs, copyEvaluationBundle } from '../scripts/provenance.mjs';
import { exportBundle } from '../scripts/export.mjs';

// Synthetic native operator tests the evidence contract; it is not a native fidelity benchmark.
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'paired-behavior-test ')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const replay = join(root, 'native'), runDir = join(root, 'runs', 'candidate'); mkdirSync(runDir, { recursive: true });
  let phase = 'rest', text = 'Draft', serial = 0;
  const elements = () => phase === 'rest' ? [{ identifier: 'edit', label: 'Edit', role: 'button', enabled: true }] : phase === 'saved' ? [{ identifier: 'result', label: `Saved: ${text}`, role: 'staticText' }] : [{ identifier: 'note', role: 'textField', value: text, enabled: true }, { identifier: 'save', role: 'button', label: 'Save', enabled: true }];
  const operator = {
    sessionKey: root,
    capabilities: async () => ({ observe: true, capture: true, originalResolution: true, tap: true, type: true, adapter: 'synthetic-native-test', version: '1' }),
    observe: async () => ({ id: `native-${++serial}`, state: phase, elements: elements() }),
    act: async action => { if (action.type === 'type') { text = action.text; phase = 'typed'; } else phase = action.locator.identifier === 'edit' ? 'editing' : 'saved'; },
    capture: async ({ output }) => {
      const png = new PNG({ width: 320, height: 200 }); png.data.fill(255); png.data[0] = { rest: 10, editing: 20, typed: 30, saved: 40 }[phase];
      writeFileSync(output, PNG.sync.write(png));
      return { path: output, originalResolution: true, pixelWidth: 320, pixelHeight: 200, displayScale: 1, nativeBuild: 'synthetic-test-binary', adapter: 'synthetic-native-test', version: '1' };
    }
  };
  const nativeFixture = { id: 'controlled-fixture', note: 'Draft' };
  const journey = { schemaVersion: 1, id: 'edit-save', platform: 'macos', environment: { bundleId: 'test.synthetic.behavior', mode: 'binary-only', disposable: true, fixture: nativeFixture, nativeBuild: 'synthetic-test-binary' }, steps: [
    { id: 'rest', state: 'editor.rest', expected: { present: [{ identifier: 'edit' }] } },
    { id: 'editing', state: 'editor.editing', actions: [{ type: 'tap', locator: { identifier: 'edit' } }], expected: { present: [{ identifier: 'note' }] } },
    { id: 'typed', state: 'editor.typed', actions: [{ type: 'type', locator: { identifier: 'note' }, text: 'Finished' }], expected: { assertions: [{ locator: { identifier: 'note' }, property: 'value', equals: 'Finished' }] } },
    { id: 'saved', state: 'editor.saved', actions: [{ type: 'tap', locator: { identifier: 'save' } }], expected: { assertions: [{ locator: { identifier: 'result' }, property: 'label', equals: 'Saved: Finished' }] } }
  ].map(step => ({ ...step, stabilization: { frames: 2, interval: 1, timeout: 3000 } })) };
  const result = await replayJourney(operator, journey, replay);
  const state = { id: 'editor.rest', journeyId: journey.id, family: 'editor', theme: 'light', interaction: 'rest', backdrop: 'plain', fixture: nativeFixture.id, selector: '#panel', readySelector: 'body[data-ready=true]', reference: { kind: 'native', image: 'native/rest/frame-1.png' }, behavior: {
    nativeReplay: { path: 'native/result.json', sha256: hashFile(join(replay, 'result.json')) },
    steps: [
      { nativeStepId: 'rest', actions: [], assertions: [{ selector: '#edit', expected: { text: 'Edit' }, native: { locator: { identifier: 'edit' }, property: 'label' } }] },
      { nativeStepId: 'editing', actions: [{ type: 'click', selector: '#edit' }], assertions: [{ selector: '#note', expected: { value: 'Draft' }, native: { locator: { identifier: 'note' }, property: 'value' } }] },
      { nativeStepId: 'typed', actions: [{ type: 'fill', selector: '#note', value: 'Finished' }], assertions: [{ selector: '#note', expected: { value: 'Finished' }, native: { locator: { identifier: 'note' }, property: 'value' } }] },
      { nativeStepId: 'saved', actions: [{ type: 'click', selector: '#save' }], assertions: [{ selector: '#result', expected: { text: 'Saved: Finished' }, native: { locator: { identifier: 'result' }, property: 'label' } }] }
    ]
  } };
  const first = result.captures[0];
  const metadata = { schemaVersion: 2, kind: 'native', stateId: state.id, revision: 'synthetic-reference', capturedAt: '2026-01-01T00:00:00Z', imageSha256: first.capture.sha256, nativeBuild: 'synthetic-test-binary', fixture: nativeFixture.id, fixtureHash: fingerprint(nativeFixture), environment: { platform: 'macos', os: 'synthetic-test', theme: 'light', interaction: 'rest', backdrop: 'plain', displayScale: 1, locale: 'en-US', colorSpace: 'srgb', accessibility: {} }, capture: { logicalBounds: { x: 0, y: 0, width: 320, height: 200 }, cropBounds: { x: 0, y: 0, width: 320, height: 200 }, pixelWidth: 320, pixelHeight: 200, cursor: 'hidden' }, provenance: { origin: 'native', adapter: 'synthetic-native-test', version: '1' } };
  writeJson(join(root, state.reference.image + '.json'), metadata); writeJson(join(runDir, 'reference.json'), metadata);
  writeFileSync(join(root, 'index.html'), `<!doctype html><style>body{margin:0}#panel{width:320px;height:200px;background:#fff}input,button{font:16px system-ui}</style><body data-ready="true"><main id="panel"><button id="edit">Edit</button><input id="note" value="Draft" hidden><button id="save" hidden>Save</button><p id="result" hidden></p></main><script>
    edit.onclick=()=>{edit.hidden=true;note.hidden=false;save.hidden=false};save.onclick=()=>{result.textContent='Saved: '+note.value;result.hidden=false;note.hidden=true;save.hidden=true};
  </script>`);
  const config = { name: 'Synthetic behavior contract test', goal: .97, outputDir: 'runs', target: { baseUrl: 'index.html', browserChannel: process.env.PLAYWRIGHT_CHANNEL === 'bundled' ? undefined : process.env.PLAYWRIGHT_CHANNEL || 'chrome', viewport: { width: 320, height: 200, deviceScaleFactor: 1 } }, acceptance: { requireVision: false }, states: [state], scope: { status: 'confirmed', confirmedBy: 'Test fixture author', purpose: 'website', extent: 'selected', motion: 'interactive', description: 'Rest-state visuals plus the edit-save behavior contract.', stateIds: [state.id], journeyIds: [journey.id] } };
  Object.defineProperty(config, '__projectRoot', { value: root });
  writeFileSync(join(root, 'surface.js'), 'export const testFixture = true;\n');
  writeJson(join(root, 'assets.json'), { schemaVersion: 2, id: 'synthetic-editor', files: ['surface.js', 'index.html'], surfaces: [{ id: 'editor', entry: 'surface.js' }], consumers: [{ id: 'website', kind: 'website', entry: 'index.html' }] });
  config.sourceRoots = ['surface.js', 'index.html', 'assets.json']; config.export = { manifest: 'assets.json' };
  const inspected = inspectReference({ config, state, projectRoot: root }); assert.equal(inspected.valid, true, inspected.reasons.join());
  const run = { id: 'candidate', batchId: 'batch', candidateFingerprint: 'synthetic-candidate', state, executionStatus: 'complete', acceptanceStatus: 'accepted', inputStable: true, score: 1, metrics: { score: 1, alpha: { applicable: false }, contract: { valid: true } }, evidence: { valid: true, kind: 'native', referenceFingerprint: fingerprint(metadata) }, vision: { status: 'not-requested' }, capture: {}, artifacts: { reference: 'reference.json' } };
  const inspect = () => inspectBehavior({ config, state, run, projectRoot: root, referenceMetadata: metadata });
  return { root, config, state, metadata, run, runDir, inspect, result };
}

test('real browser click/fill replay proves a full paired journey and scoped batch; changed artifacts fail', async t => {
  const f = await fixture(t);
  f.run.capture = await captureState({ config: f.config, state: f.state, projectRoot: f.root, outputPath: join(f.runDir, 'html.png') });
  writeJson(join(f.runDir, 'run.json'), f.run);
  assert.equal(f.inspect().valid, true, f.inspect().reasons.join());
  assert.deepEqual(f.inspect().stepIds, ['rest', 'editing', 'typed', 'saved']);
  const inputs = listBehaviorInputs({ state: f.state, projectRoot: f.root });
  assert.ok(inputs.includes('native/result.json')); assert.ok(inputs.includes('native/typed/observed.json')); assert.ok(inputs.includes('native/saved/frame-1.png'));
  const batch = evaluateBatch({ config: f.config, projectRoot: f.root, runs: [f.run], batchId: 'batch' });
  assert.equal(batch.accepted, true, batch.reasons.join());
  assert.equal(batch.coverage.journeys[0].status, 'verified');
  // Accepted labels cannot replace behavior artifacts or native input identity.
  const behaviorPath = join(f.runDir, f.run.capture.behavior.path), original = readFileSync(behaviorPath);
  const record = JSON.parse(original); record.steps[3].after['#result'].text = 'Different outcome'; writeJson(behaviorPath, record);
  assert.match(f.inspect().reasons.join(), /report changed/);
  f.run.capture.behavior.sha256 = hashFile(behaviorPath);
  assert.match(f.inspect().reasons.join(), /Browser outcome differs/);
  writeFileSync(behaviorPath, original); f.run.capture.behavior.sha256 = hashFile(behaviorPath);
  const nativeImage = f.result.captures[3].capture.path, image = readFileSync(nativeImage); writeFileSync(nativeImage, Buffer.from('changed'));
  assert.match(f.inspect().reasons.join(), /screenshot changed/); writeFileSync(nativeImage, image);
  f.metadata.nativeBuild = 'another-binary'; assert.match(f.inspect().reasons.join(), /build or fixture/); f.metadata.nativeBuild = 'synthetic-test-binary';
  assert.equal(f.inspect().valid, true, f.inspect().reasons.join());
  // Archived inputs keep their original path bytes; explicit root relocation resolves them.
  const archived = join(f.root, 'archive'); mkdirSync(archived); cpSync(join(f.root, 'native'), join(archived, 'native'), { recursive: true });
  assert.equal(inspectBehavior({ config: f.config, state: f.state, run: { ...f.run, runPath: join(f.runDir, 'run.json') }, projectRoot: archived, referenceMetadata: f.metadata }).valid, true);
  // An accepted asset export preserves the actual browser and native proof.
  const source = snapshotInputs({ config: f.config, projectRoot: f.root, bundleDir: join(f.runDir, 'source-bundle') });
  copyEvaluationBundle({ snapshot: source, projectRoot: f.root, bundleDir: join(f.runDir, 'evaluation-bundle') });
  f.run.source = source; f.run.candidateFingerprint = source.candidateFingerprint;
  writeJson(join(f.runDir, 'source.json'), source); writeJson(join(f.runDir, 'config.json'), f.config); writeJson(join(f.runDir, 'run.json'), f.run);
  const accepted = evaluateBatch({ config: f.config, projectRoot: f.root, runs: [f.run], batchId: 'batch' });
  assert.equal(accepted.accepted, true, accepted.reasons.join());
  writeJson(join(f.root, 'runs/batches/batch/acceptance.json'), accepted); writeJson(join(f.root, 'runs/batches/batch/verification.json'), accepted);
  const exported = await exportBundle({ config: f.config, projectRoot: f.root, outputDir: join(f.root, 'exported'), runIds: [f.run.id] });
  rmSync(join(f.root, 'native'), { recursive: true, force: true });
  const exportedRunDir = join(exported.outputDir, 'evidence/candidate');
  const proof = inspectBehavior({ config: f.config, state: f.state, run: f.run, runDir: exportedRunDir, projectRoot: join(exported.outputDir, 'evidence/evaluation-bundle/project'), referenceMetadata: f.metadata });
  assert.equal(proof.valid, true, proof.reasons.join());
});

test('partial mappings, unrelated semantic outcomes and missing action traces cannot establish behavior', async t => {
  const f = await fixture(t), original = structuredClone(f.state.behavior);
  f.state.behavior.steps.pop(); assert.throws(() => listBehaviorInputs({ state: f.state, projectRoot: f.root }), /entire native journey/);
  f.state.behavior = structuredClone(original); f.state.behavior.steps[1].assertions[0].expected.value = 'Unrelated';
  assert.throws(() => listBehaviorInputs({ state: f.state, projectRoot: f.root }), /Native mapped outcome differs/);
  f.state.behavior = structuredClone(original); f.state.behavior.steps[2].actions[0].value = 'Wrong input';
  assert.throws(() => listBehaviorInputs({ state: f.state, projectRoot: f.root }), /does not map/);
  f.state.behavior = structuredClone(original);
  const tracePath = join(f.root, 'native/trace.jsonl'), resultPath = join(f.root, 'native/result.json');
  const trace = readFileSync(tracePath, 'utf8').trim().split('\n').map(JSON.parse).filter(event => event.type !== 'action');
  writeFileSync(tracePath, trace.map(JSON.stringify).join('\n') + '\n'); const result = JSON.parse(readFileSync(resultPath)); result.trace = trace; writeJson(resultPath, result); f.state.behavior.nativeReplay.sha256 = hashFile(resultPath);
  assert.throws(() => listBehaviorInputs({ state: f.state, projectRoot: f.root }), /trace order/);
});

test('browser behavior failures are execution failures and never silently skipped', async t => {
  const f = await fixture(t), html = join(f.root, 'index.html');
  writeFileSync(html, readFileSync(html, 'utf8').replace("result.textContent='Saved: '+note.value", "result.textContent='Broken save'"));
  f.config.target.timeoutMs = 1000;
  await assert.rejects(captureState({ config: f.config, state: f.state, projectRoot: f.root, outputPath: join(f.runDir, 'html.png') }), /Browser outcome differs/);
  assert.equal(f.inspect().valid, false);
});
