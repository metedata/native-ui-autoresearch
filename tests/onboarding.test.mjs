import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeProject } from '../scripts/init.mjs';
import { diagnose } from '../scripts/doctor.mjs';

test('init creates a separate discovery project without invented native states or overwritten work', t => {
  const root = mkdtempSync(join(tmpdir(), 'onboarding-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'Native'); mkdirSync(source); writeFileSync(join(source, 'Card.swift'), 'struct Card: View { var body: some View { Text("Hi") } }');
  const result = initializeProject({ directory: join(root, 'Web'), source, name: 'Example', platform: 'ios' });
  assert.equal(result.config.mode, 'discovery'); assert.equal(result.config.states.length, 0); assert.equal(result.config.native.sourceRoots[0], '../Native'); assert.ok(result.inventorySummary.nodes > 0);
  assert.ok(result.config.dimensions.length > 0);
  assert.match(readFileSync(join(root, 'Web/CONTEXT.md'), 'utf8'), /Native app: Example/);
  assert.ok(readFileSync(join(root, 'Web/CONTEXT.md'), 'utf8').includes(source));
  assert.equal(JSON.parse(readFileSync(join(root, 'Web/fixtures/default.json'))).implementationStatus, 'app-bridge-required');
  assert.throws(() => initializeProject({ directory: join(root, 'Web') }), /Refusing to overwrite/);
});
test('doctor reports missing source, target and malformed native metadata without launching app', async t => {
  const root = mkdtempSync(join(tmpdir(), 'onboarding-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'ref.png'), 'image'); writeFileSync(join(root, 'ref.png.json'), '{broken');
  let probes = 0;
  const report = await diagnose({ projectRoot: root, configPath: join(root, 'config.json'), platform: 'linux', probe: () => { probes++; return { available: false }; }, config: { name: 'Example', target: { baseUrl: 'missing.html' }, native: { platform: 'ios', sourceRoots: ['missing'] }, states: [{ id: 'one', reference: { image: 'ref.png', kind: 'native' } }] } });
  assert.equal(report.status, 'error'); assert.equal(report.nativeAppLaunched, false); assert.equal(probes, 0);
  assert.ok(report.checks.some(check => check.id === 'metadata:one' && check.status === 'fail'));
});
