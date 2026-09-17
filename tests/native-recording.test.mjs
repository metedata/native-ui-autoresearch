import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { recordNativeState } from '../scripts/native/record.mjs';
import { normalizeXCTestCaptures } from '../scripts/native/ios.mjs';
import { hashFile, repoRoot } from '../scripts/core.mjs';
import { inspectReference } from '../scripts/evidence.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'native adopter with spaces ')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const configPath = join(root, 'ui-research.config.json'), manifestPath = join(root, 'capture.json'), imagePath = join(root, 'native.png');
  const config = JSON.parse(readFileSync(join(repoRoot, 'ui-research.config.json'), 'utf8'));
  config.mode = 'discovery'; config.states = []; config.target = { baseUrl: 'web/index.html', viewport: { width: 50, height: 50, deviceScaleFactor: 1 } }; delete config.coverage;
  config.scope = { status: 'confirmed', confirmedBy: 'fixture-owner', purpose: 'assets', extent: 'selected', motion: 'still', description: 'One test panel', stateIds: ['inspector.ready'] };
  writeFileSync(configPath, JSON.stringify(config));
  const image = new PNG({ width: 80, height: 60 }); image.data.fill(255); writeFileSync(imagePath, PNG.sync.write(image));
  const manifest = { schemaVersion: 1, kind: 'native-capture', stateId: 'inspector.ready', nativeBuild: 'fixture-binary-hash', createdAt: '2026-01-01T00:00:00Z',
    environment: { platform: 'macos', theme: 'light', backdrop: 'fixture-background', fixture: { id: 'fixed-record', selectedTab: 'inspector' } },
    journey: { id: 'open-inspector', step: 'ready' }, expected: { present: [{ identifier: 'adopter-panel' }] },
    capture: { path: imagePath, sha256: hashFile(imagePath), originalResolution: true, pixelWidth: 80, pixelHeight: 60, displayScale: 2, os: 'fixture-test-os', locale: 'en_US', capturePolicy: { colorSpace: 'sRGB', cursor: 'excluded' }, accessibility: { reduceMotion: false }, windowBounds: { x: 100, y: 200, width: 40, height: 30 }, stabilization: { stable: true, frames: 3 } },
    observation: { id: 'native-observation', coordinateSpace: 'macos-global-screen-points-top-left', elements: [{ identifier: 'adopter-panel', bounds: { x: 106, y: 207, width: 16, height: 10 } }] },
    provenance: { origin: 'native', adapter: 'native-test-fixture', version: '1' } };
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return { root, configPath, manifestPath, imagePath, manifest };
}
test('record this state derives a generic crop and immutable native reference without sample names', async t => {
  const input = fixture(t);
  const result = await recordNativeState({ configPath: input.configPath, manifestPath: input.manifestPath, intent: { id: 'inspector.ready', url: '?inspector=ready', selector: '[data-inspector]', target: { locator: { identifier: 'adopter-panel' } }, padding: 2 } });
  assert.equal(result.status, 'recorded'); assert.equal(result.acceptanceStatus, 'unevaluated');
  const config = JSON.parse(readFileSync(input.configPath, 'utf8')), state = config.states[0];
  assert.deepEqual(config.target.viewport, { width: 40, height: 30, deviceScaleFactor: 2 });
  assert.equal(state.journeyId, 'open-inspector'); assert.equal(state.selector, '[data-inspector]');
  const inspection = inspectReference({ config, state, projectRoot: input.root }); assert.equal(inspection.valid, true, inspection.reasons.join('\n'));
  assert.deepEqual(inspection.metadata.capture.logicalBounds, { x: 6, y: 7, width: 16, height: 10 });
  assert.equal(inspection.metadata.capture.pixelWidth, 40); assert.equal(inspection.metadata.environment.locale, 'en-US');
  const context = join(input.root, 'references', inspection.metadata.capture.contextImage); assert.equal(hashFile(context), hashFile(input.imagePath));
  const before = readFileSync(result.reference); await assert.rejects(recordNativeState({ configPath: input.configPath, manifestPath: input.manifestPath, intent: { id: 'inspector.ready' } }), /Reference already exists/);
  assert.deepEqual(readFileSync(result.reference), before);
});
test('missing capture facts produce an explicit intake record without modifying project config', async t => {
  const input = fixture(t); delete input.manifest.nativeBuild; delete input.manifest.capture.locale;
  writeFileSync(input.manifestPath, JSON.stringify(input.manifest)); const before = readFileSync(input.configPath);
  const result = await recordNativeState(input);
  assert.equal(result.status, 'needs-context'); assert.ok(result.missing.includes('nativeBuild')); assert.ok(result.missing.includes('environment.locale'));
  assert.deepEqual(readFileSync(input.configPath), before); assert.equal(existsSync(join(input.root, 'references', 'inspector.ready.png')), false);
  assert.equal(existsSync(result.recordPath), true);
});
test('native recording rejects image tampering, browser provenance and out-of-scope capture', async t => {
  const input = fixture(t); input.manifest.capture.sha256 = '0'.repeat(64); writeFileSync(input.manifestPath, JSON.stringify(input.manifest));
  await assert.rejects(recordNativeState(input), /differs from capture hash/);
  input.manifest.capture.sha256 = hashFile(input.imagePath); input.manifest.provenance.adapter = 'playwright'; writeFileSync(input.manifestPath, JSON.stringify(input.manifest));
  await assert.rejects(recordNativeState(input), /browser evidence/);
  input.manifest.provenance.adapter = 'native-test-fixture'; writeFileSync(input.manifestPath, JSON.stringify(input.manifest));
  await assert.rejects(recordNativeState({ ...input, intent: { id: 'unrelated.state' } }), /outside.*scope/);
  assert.equal(existsSync(join(input.root, 'references')), false);
});
test('XCTest normalization handles adopter step names and keeps original attachment bytes', async t => {
  const input = fixture(t), outputDir = join(input.root, 'replay'), attachments = join(outputDir, 'attachments'); mkdirSync(attachments, { recursive: true });
  const journey = { id: 'generic-adopter', platform: 'ios', environment: { bundleId: 'test.adopter' }, steps: [{ id: 'sidebar-open', expected: { present: [{ identifier: 'sidebar' }] } }] };
  writeFileSync(join(attachments, 'screenshot.png'), readFileSync(input.imagePath));
  const manifest = { ...input.manifest, stateId: 'sidebar.open' }; writeFileSync(join(attachments, 'metadata.json'), JSON.stringify(manifest));
  writeFileSync(join(attachments, 'manifest.json'), JSON.stringify([{ attachments: [{ suggestedHumanReadableName: 'sidebar-open-native_attachment', exportedFileName: 'screenshot.png' }, { suggestedHumanReadableName: 'sidebar-open-native-manifest_attachment', exportedFileName: 'metadata.json' }] }]));
  const captures = await normalizeXCTestCaptures({ journey, outputDir, attachments, nativeEnvironment: { nativeBuild: 'actual-built-binary', os: 'observed runtime' } });
  assert.equal(captures.length, 1); const recorded = JSON.parse(readFileSync(captures[0].manifestPath, 'utf8'));
  assert.equal(recorded.nativeBuild, 'actual-built-binary'); assert.equal(recorded.journey.step, 'sidebar-open'); assert.equal(recorded.capture.sha256, hashFile(input.imagePath));
});
