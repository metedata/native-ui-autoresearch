import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { affectedStates, buildCoverage, validateCoverage } from '../scripts/coverage.mjs';
import { digest } from '../scripts/automation/io.mjs';

const config = () => ({ states: [{ id: 'rest', family: 'card' }, { id: 'hover', family: 'card' }, { id: 'window', family: 'window' }], coverage: { nodes: [{ id: 'card', type: 'component' }, { id: 'color', type: 'token' }], edges: [{ from: 'card', to: 'rest', relation: 'contains' }, { from: 'card', to: 'hover', relation: 'contains' }, { from: 'card', to: 'color', relation: 'dependsOn' }, { from: 'rest', to: 'window', relation: 'parentGuard' }] } });
const run = (id, overrides = {}) => ({ id: `run-${id}`, state: { id }, batchId: 'batch', candidateFingerprint: 'candidate', executionStatus: 'complete', acceptanceStatus: 'accepted', createdAt: '2026-01-01', ...overrides });

test('coverage denominator contains missing states, components and tokens', () => {
  const graph = buildCoverage({ config: config(), runs: [run('rest')] });
  assert.equal(graph.dimensions.state.required, 3); assert.equal(graph.dimensions.state.verified, 1);
  assert.equal(graph.dimensions.state.missing, 2); assert.equal(graph.acceptance.accepted, false);
  assert.equal(graph.nodes.find(node => node.id === 'hover').unverifiedReason, 'No run in the selected candidate batch.');
});
test('complete same-candidate batch verifies structural nodes and dependency tokens', () => {
  const graph = buildCoverage({ config: config(), runs: ['rest', 'hover', 'window'].map(id => run(id)) });
  assert.equal(graph.acceptance.accepted, true); assert.equal(graph.dimensions.component.verified, 1); assert.equal(graph.dimensions.token.verified, 1);
});
test('old passing states and mixed candidate fingerprints cannot fill new batch gaps', () => {
  const graph = buildCoverage({ config: config(), runs: [run('rest'), run('hover', { candidateFingerprint: 'other' }), run('window', { batchId: 'old' })], batchId: 'batch', candidateFingerprint: 'candidate' });
  assert.equal(graph.dimensions.state.verified, 1); assert.equal(graph.acceptance.accepted, false);
});
test('manual verified labels and undocumented exclusions cannot fake acceptance', () => {
  const value = config(); value.coverage.nodes.push({ id: 'rest', type: 'state', status: 'verified' }, { id: 'hover', type: 'state', status: 'excluded' });
  const graph = buildCoverage({ config: value });
  assert.equal(graph.dimensions.state.verified, 0); assert.ok(graph.errors.some(error => error.includes('exclusions'))); assert.equal(graph.dimensions.state.required, 3);
});
test('scope exclusion remains visible with its reason and approval', () => {
  const value = { states: [{ id: 'rest' }, { id: 'hover' }], coverage: { nodes: [{ id: 'hover', type: 'state', status: 'excluded', exclusion: { reason: 'Not supported on this platform.', approvedBy: 'Mete' } }] } };
  const graph = buildCoverage({ config: value, runs: [run('rest')] });
  assert.equal(graph.dimensions.state.total, 2); assert.equal(graph.dimensions.state.required, 1); assert.equal(graph.dimensions.state.excluded, 1); assert.equal(graph.acceptance.accepted, true);
});
test('dependency changes schedule siblings and parent guards, unknown files schedule all', () => {
  assert.deepEqual(affectedStates(config(), ['color']), ['rest', 'hover', 'window']);
  assert.deepEqual(affectedStates(config(), ['rest']), ['rest', 'hover', 'window']);
  assert.deepEqual(affectedStates(config(), ['web/new.css']), ['rest', 'hover', 'window']);
  const value = { states: [{ id: 'rest', guards: ['window'] }, { id: 'window' }, { id: 'unrelated' }] };
  assert.deepEqual(affectedStates(value, ['rest']), ['rest', 'window']);
});
test('inventory state declarations remain in scope and unknowns block acceptance', t => {
  const root = mkdtempSync(join(tmpdir(), 'coverage-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'inventory.json'), JSON.stringify({ nodes: [{ id: 'source-state', type: 'state' }], unknowns: [{ id: 'reachable', description: 'Need runtime evidence.' }] }));
  const value = { states: [{ id: 'rest' }], coverage: { inventory: 'inventory.json' } };
  const graph = buildCoverage({ config: value, projectRoot: root, runs: [run('rest')] });
  assert.equal(graph.dimensions.state.total, 2); assert.equal(graph.unknowns.length, 1); assert.equal(graph.acceptance.accepted, false);
});
test('self-authored hashed success statements cannot verify transitions or arbitrary nodes', t => {
  const root = mkdtempSync(join(tmpdir(), 'coverage-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const value = { states: [{ id: 'rest' }], coverage: { nodes: [{ id: 'open', type: 'transition', stateId: 'rest', status: 'verified' }] } };
  assert.equal(buildCoverage({ config: value, projectRoot: root, runs: [run('rest')] }).acceptance.accepted, false);
  const record = JSON.stringify({ nodeId: 'open', batchId: 'batch', candidateFingerprint: 'candidate', acceptanceStatus: 'accepted', kind: 'transition-replay' });
  writeFileSync(join(root, 'transition.json'), record); value.coverage.nodes[0].evidence = [{ path: 'transition.json', sha256: digest(record) }];
  assert.equal(buildCoverage({ config: value, projectRoot: root, runs: [run('rest')] }).acceptance.accepted, false);
  value.coverage.nodes[0].type='element';delete value.coverage.nodes[0].stateId;
  assert.equal(buildCoverage({ config: value, projectRoot: root, runs: [run('rest')] }).acceptance.accepted, false);
  writeFileSync(join(root, 'transition.json'), '{}'); assert.equal(buildCoverage({ config: value, projectRoot: root, runs: [run('rest')] }).acceptance.accepted, false);
});
test('empty scope never passes and graph validation catches invalid edges', () => {
  assert.equal(buildCoverage({ config: { states: [] } }).acceptance.accepted, false);
  assert.ok(validateCoverage({ states: [], coverage: { nodes: [{ id: 'oops', type: 'invented' }], edges: [{ from: 'missing', to: 'oops', relation: 'wrong' }] } }).length >= 2);
});
test('optional and excluded configured states remain visible without blocking required scope', () => {
  const value = { states: [{ id: 'rest' }, { id: 'optional', required: false }, { id: 'excluded', exclusion: { reason: 'Separate host app.', approvedBy: 'Mete' } }] };
  const graph = buildCoverage({ config: value, runs: [run('rest')] });
  assert.equal(graph.acceptance.accepted, true); assert.equal(graph.dimensions.state.total, 3); assert.equal(graph.dimensions.state.required, 1); assert.equal(graph.dimensions.state.optional, 1); assert.equal(graph.dimensions.state.excluded, 1);
});
