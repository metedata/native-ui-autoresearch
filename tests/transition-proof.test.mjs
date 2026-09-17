import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { fingerprint, hashFile, writeJson } from '../scripts/core.mjs';
import { compareSequence, compareScreenshots } from '../scripts/metrics.mjs';
import { inspectReference } from '../scripts/evidence.mjs';
import { buildCoverage } from '../scripts/coverage.mjs';

function png(path, value) { const image = new PNG({ width: 12, height: 12 }); for (let i = 0; i < image.data.length; i += 4) image.data.set([value, value, value, 255], i); writeFileSync(path, PNG.sync.write(image)); }
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'transition-proof-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, 'runs', 'run-rest'); mkdirSync(directory, { recursive: true });
  const nativeFrames = [0, .5, 1].map((time, index) => { const image = join(root, `native-${index}.png`); png(image, index * 100); return { time, image, sha256: hashFile(image) }; });
  const state = { id: 'rest', transitionId: 'open', family: 'card', theme: 'light', interaction: 'rest', backdrop: 'plain', fixture: 'demo', reference: { image: 'native-0.png', kind: 'native' }, capture: { frames: [0, .5, 1], referenceFrames: nativeFrames.map((frame, index) => ({ time: frame.time, image: `native-${index}.png` })) } };
  const config = { goal: .97, outputDir: 'runs', states: [state], coverage: { nodes: [{ id: 'open', type: 'transition', journeyId: 'open-editor' }] } };
  const metadata = { schemaVersion: 2, kind: 'native', stateId: 'rest', revision: 'r1', capturedAt: '2026-01-01T00:00:00Z', imageSha256: nativeFrames[0].sha256, nativeBuild: 'synthetic-test', fixture: 'demo', environment: { platform: 'macos', os: 'test', theme: 'light', interaction: 'rest', backdrop: 'plain', displayScale: 1, locale: 'en-US', colorSpace: 'srgb', accessibility: {} }, capture: { logicalBounds: { x: 0, y: 0, width: 12, height: 12 }, cropBounds: { x: 0, y: 0, width: 12, height: 12 }, pixelWidth: 12, pixelHeight: 12, cursor: 'hidden', frames: nativeFrames.map((frame, index) => ({ ...frame, image: `native-${index}.png` })) }, provenance: { origin: 'native', adapter: 'synthetic-test', version: '1' } };
  writeJson(join(root, 'native-0.png.json'), metadata); writeJson(join(directory, 'reference.json'), metadata);
  assert.equal(inspectReference({ config, state, projectRoot: root }).valid, true);
  const native = nativeFrames.map((frame, index) => { const image = join(directory, `native-frame-${index}.png`); copyFileSync(frame.image, image); return { ...frame, image }; });
  const html = nativeFrames.map((frame, index) => { const image = join(directory, `frame-${index}.png`); copyFileSync(frame.image, image); return { time: frame.time, image }; });
  const temporal = compareSequence({ nativeFrames: native, htmlFrames: html, outputDir: directory });
  const run = { id: 'run-rest', state, batchId: 'batch', candidateFingerprint: 'candidate', executionStatus: 'complete', acceptanceStatus: 'accepted', evidence: { valid: true, kind: 'native', referenceFingerprint: fingerprint(metadata) }, metrics: { contract: { valid: true }, score: 1, temporal }, capture: { frames: html.map((frame, index) => ({ time: frame.time, image: `frame-${index}.png` })) }, artifacts: { reference: 'reference.json' } };
  writeJson(join(directory, 'run.json'), run);
  const graph = () => buildCoverage({ config, projectRoot: root, runs: [run], batchId: 'batch', candidateFingerprint: 'candidate' });
  return { root, directory, run, config, graph, html, native };
}
test('transition coverage derives verified sampled phases from inspectable native and HTML artifacts', t => {
  const f = fixture(t), graph = f.graph(), transition = graph.nodes.find(node => node.id === 'open');
  assert.equal(graph.acceptance.accepted, true, JSON.stringify(graph));
  assert.equal(transition.transitionEvidence.verificationKind, 'sampled-visual-transition');
  assert.equal(transition.transitionEvidence.behaviorVerified, false);
});
test('changed phase pixels and missing saved artifacts cannot be hidden by accepted labels', t => {
  const f = fixture(t); png(f.html[1].image, 50);
  assert.equal(f.graph().acceptance.accepted, false);
  // Re-signing a changed phase still has to pass actual re-comparison.
  f.run.metrics.temporal.frames[1].html.sha256 = hashFile(f.html[1].image); writeJson(join(f.directory, 'run.json'), f.run);
  assert.match(f.graph().nodes.find(node => node.id === 'open').unverifiedReason, /Recomputed phase/);
  rmSync(join(f.directory, 'reference.json')); assert.equal(f.graph().acceptance.accepted, false);
});
test('end-state-only comparison and selected interactive journeys stay unverified by pose samples', t => {
  const f = fixture(t); f.config.scope = { status: 'confirmed', purpose: 'website', extent: 'selected', description: 'Interactive editor', confirmedBy: 'test', stateIds: ['rest'], journeyIds: ['open-editor'], motion: 'interactive' };
  const transition = f.graph().nodes.find(node => node.id === 'open');
  assert.notEqual(transition.status, 'verified'); assert.match(transition.unverifiedReason, /interaction journey/);
  delete f.config.scope; f.run.metrics.temporal.frames.pop(); writeJson(join(f.directory, 'run.json'), f.run);
  assert.equal(f.graph().acceptance.accepted, false);
});
test('opaque captures do not get a free alpha contribution and duplicate phases are invalid', t => {
  const f = fixture(t); const metrics = compareScreenshots({ nativePath: f.native[0].image, htmlPath: f.native[1].image, diffPath: join(f.root, 'diff.png') });
  assert.equal(metrics.alpha.applicable, false); assert.equal(Object.hasOwn(metrics.weights, 'alpha'), false); assert.deepEqual(metrics.composites, []);
  const frames = [f.native[0], f.native[0], f.native[2]];
  assert.equal(compareSequence({ nativeFrames: frames, htmlFrames: frames, outputDir: f.root }).valid, false);
});

test('selected transition scope derives its graph obligation from the configured state', t => {
 const f=fixture(t);delete f.config.coverage;f.config.scope={status:'confirmed',purpose:'video',extent:'selected',description:'The opening transition',confirmedBy:'test',stateIds:['rest'],motion:'transitions'};
 const graph=f.graph();assert.equal(graph.acceptance.accepted,true,graph.acceptance.reasons.join());assert.equal(graph.nodes.find(node=>node.id==='open').status,'verified');
});
