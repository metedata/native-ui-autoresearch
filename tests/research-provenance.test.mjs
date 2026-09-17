import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { hashFile, writeJson } from '../scripts/core.mjs';
import { inspectReference } from '../scripts/evidence.mjs';
import { snapshotInputs, inputsUnchanged, copyEvaluationBundle, compatibilityFingerprint } from '../scripts/provenance.mjs';
import { validateFreshBatch } from '../scripts/verify.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'provenance-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'web')); mkdirSync(join(root, 'runtime')); mkdirSync(join(root, 'native'));
  writeFileSync(join(root, 'web/index.html'), '<script src="../runtime/runtime.js"></script>'); writeFileSync(join(root, 'runtime/runtime.js'), 'const faithful = true;');
  writeFileSync(join(root, 'native/Card.swift'), 'struct Card: View {}'); writeJson(join(root, 'fixture.json'), { text: 'controlled content' }); writeJson(join(root, 'inventory.json'), { nodes: [], unknowns: [] });
  const image = new PNG({ width: 8, height: 8 }); image.data.fill(255); writeFileSync(join(root, 'reference.png'), PNG.sync.write(image)); copyFileSync(join(root, 'reference.png'), join(root, 'context.png'));
  const state = { id: 'card.rest', family: 'card', theme: 'light', interaction: 'rest', backdrop: 'a', fixture: 'fixture', reference: { image: 'reference.png', kind: 'native' }, nativeSource: [{ file: 'native/Card.swift' }] };
  const metadata = { schemaVersion: 2, stateId: state.id, kind: 'native', revision: 'one', capturedAt: '2026-01-01T00:00:00Z', imageSha256: hashFile(join(root, 'reference.png')), nativeBuild: 'build1', fixture: 'fixture', environment: { platform: 'macos', os: 'test', theme: 'light', interaction: 'rest', backdrop: 'a', displayScale: 1, locale: 'en-US', colorSpace: 'srgb', accessibility: {} }, capture: { logicalBounds: { x: 0, y: 0, width: 8, height: 8 }, cropBounds: { x: 0, y: 0, width: 8, height: 8 }, pixelWidth: 8, pixelHeight: 8, cursor: 'hidden', contextImage: 'context.png', contextSha256: hashFile(join(root, 'context.png')) }, provenance: { origin: 'native', adapter: 'synthetic-test', version: '1' }, sourceHashes: { 'native/Card.swift': hashFile(join(root, 'native/Card.swift')) } };
  writeJson(join(root, 'reference.png.json'), metadata);
  const config = { states: [state], sourceRoots: ['web', 'runtime'], research: { implementationRoots: ['web'] }, native: { fixtures: 'fixture.json' }, target: { baseUrl: 'web/index.html' }, coverage: { inventory: 'inventory.json' } };
  return { root, config, state, metadata };
}

test('snapshot unions full runtime source roots with editable research roots', t => {
  const { root, config } = fixture(t); const snapshot = snapshotInputs({ config, projectRoot: root });
  assert.ok(snapshot.files.some(file => file.path === 'runtime/runtime.js'));
  writeFileSync(join(root, 'runtime/runtime.js'), 'const faithful = false;');
  assert.equal(inputsUnchanged({ snapshot, config, projectRoot: root }), false);
});
test('reference pixels, metadata, context, fixture and inventory changes invalidate input stability', t => {
  const { root, config } = fixture(t);
  for (const path of ['reference.png', 'reference.png.json', 'context.png', 'fixture.json', 'inventory.json', 'native/Card.swift']) {
    const original = readFileSync(join(root, path)); const snapshot = snapshotInputs({ config, projectRoot: root });
    writeFileSync(join(root, path), 'changed evaluation bytes'); assert.equal(inputsUnchanged({ snapshot, config, projectRoot: root }), false, path); writeFileSync(join(root, path), original);
  }
});
test('evaluation archive preserves compared pixels and the exact coverage scope', t => {
  const { root, config } = fixture(t); const snapshot = snapshotInputs({ config, projectRoot: root }); const bundleDir = join(root, 'archive');
  const records = copyEvaluationBundle({ snapshot, projectRoot: root, bundleDir });
  for (const path of ['reference.png', 'reference.png.json', 'context.png', 'fixture.json', 'inventory.json', 'native/Card.swift']) {
    const record = records.find(record => record.path === path); assert.ok(record); assert.equal(hashFile(join(bundleDir, record.archivePath)), hashFile(join(root, path)));
  }
  assert.equal(JSON.parse(readFileSync(join(bundleDir, 'manifest.json'))).evaluationFingerprint, snapshot.evaluationFingerprint);
});
test('verification rejects stale reference revision, source and evaluator even for unchanged web code', t => {
  const { root, config, state, metadata } = fixture(t); const snapshot = snapshotInputs({ config, projectRoot: root }); const reference = inspectReference({ config, state, projectRoot: root });
  assert.equal(reference.valid, true);
  const runs = [{ id: 'one', batchId: 'batch', state, candidateFingerprint: snapshot.candidateFingerprint, source: snapshot, evidence: { referenceFingerprint: reference.fingerprint } }];
  assert.deepEqual(validateFreshBatch({ config, projectRoot: root, runs, batchId: 'batch' }), []);
  const changedEvaluator = { ...snapshot, evaluatorFingerprint: 'new evaluator' };
  assert.match(validateFreshBatch({ config, projectRoot: root, runs, batchId: 'batch', currentSnapshot: changedEvaluator }).join(' '), /Evaluator code/);
  metadata.revision = 'two'; writeJson(join(root, 'reference.png.json'), metadata);
  assert.match(validateFreshBatch({ config, projectRoot: root, runs, batchId: 'batch' }).join(' '), /reference revision differs/);
  writeFileSync(join(root, 'native/Card.swift'), 'new native implementation');
  assert.match(validateFreshBatch({ config, projectRoot: root, runs, batchId: 'batch' }).join(' '), /Native source anchors changed/);
});
test('comparison compatibility includes behavioral assertions and external evaluation inputs', t => {
  const { root, config, state } = fixture(t); const source = snapshotInputs({ config, projectRoot: root }); const evidence = inspectReference({ config, state, projectRoot: root }); const capture = { environment: evidence.metadata.environment };
  const fingerprint = compatibilityFingerprint({ config, state, evidence, capture, source });
  assert.notEqual(compatibilityFingerprint({ config, state: { ...state, assertions: [{ selector: '#icon', expected: { text: 'different' } }] }, evidence, capture, source }), fingerprint);
  assert.notEqual(compatibilityFingerprint({ config, state, evidence, capture, source: { ...source, evaluationFingerprint: 'new fixture' } }), fingerprint);
});
