#!/usr/bin/env node
import { loadConfig } from './core.mjs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { args, digest, isMain, readJson, stableJson, writeJson } from './automation/io.mjs';

export const NODE_TYPES = ['surface', 'component', 'element', 'state', 'transition', 'context', 'token', 'asset'];
export const EVIDENCE_STATUSES = ['inferred', 'observed', 'replayable', 'captured', 'reconstructed', 'verified', 'blocked', 'excluded'];
const RELATIONS = ['contains', 'dependsOn', 'parentGuard', 'transitionsTo', 'rendersIn', 'implements'];

export function validateCoverage(config) {
  const errors = [];
  const coverage = config.coverage;
  if (!coverage) return errors;
  if (coverage.mode && !['source-assisted', 'binary-only'].includes(coverage.mode)) errors.push('coverage.mode must be source-assisted or binary-only.');
  if (coverage.nodes !== undefined && !Array.isArray(coverage.nodes)) return ['coverage.nodes must be an array.'];
  if (coverage.edges !== undefined && !Array.isArray(coverage.edges)) return ['coverage.edges must be an array.'];
  if (coverage.unknowns !== undefined && !Array.isArray(coverage.unknowns)) errors.push('coverage.unknowns must be an array.');
  const ids = new Set((config.states || []).map(state => state.id));
  const explicit = new Set();
  for (const node of coverage.nodes || []) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) { errors.push('Coverage nodes must be objects.'); continue; }
    if (typeof node.id !== 'string' || !node.id) errors.push('Every coverage node needs an id.');
    if (explicit.has(node.id)) errors.push(`Duplicate coverage node: ${node.id}`);
    explicit.add(node.id); ids.add(node.id);
    if (!NODE_TYPES.includes(node.type)) errors.push(`${node.id}: invalid coverage node type.`);
    if (node.status && !EVIDENCE_STATUSES.includes(node.status)) errors.push(`${node.id}: invalid coverage status.`);
    if (node.status === 'blocked' && !node.blockedReason) errors.push(`${node.id}: blocked nodes need blockedReason.`);
    if (node.status === 'excluded' && (!node.exclusion?.reason || !node.exclusion?.approvedBy)) errors.push(`${node.id}: exclusions need reason and approvedBy.`);
    if (node.type === 'state' && node.stateId && !(config.states || []).some(state => state.id === node.stateId)) errors.push(`${node.id}: stateId does not exist in config.states.`);
    if (node.evidence !== undefined && !Array.isArray(node.evidence)) errors.push(`${node.id}: evidence must be an array.`);
    if (node.required !== undefined && typeof node.required !== 'boolean') errors.push(`${node.id}: required must be boolean.`);
  }
  for (const edge of coverage.edges || []) {
    if (!edge || typeof edge !== 'object' || Array.isArray(edge)) { errors.push('Coverage edges must be objects.'); continue; }
    if (!coverage.inventory && (!ids.has(edge.from) || !ids.has(edge.to))) errors.push(`Unknown coverage edge endpoint: ${edge.from} -> ${edge.to}`);
    if (!RELATIONS.includes(edge.relation)) errors.push(`Unknown coverage edge relation: ${edge.relation}`);
  }
  for (const unknown of Array.isArray(coverage.unknowns) ? coverage.unknowns : []) {
    if (!unknown || typeof unknown.id !== 'string' || typeof unknown.description !== 'string') errors.push('Coverage unknowns need id and description.');
    if (unknown?.status === 'resolved' && (!unknown.resolution || !Array.isArray(unknown.evidence) || !unknown.evidence.length)) errors.push(`${unknown.id}: resolved unknowns need resolution and evidence.`);
    if (unknown?.status === 'resolved' && Array.isArray(unknown.evidence) && unknown.evidence.some(evidence => !evidence?.path || !/^[a-f0-9]{64}$/i.test(evidence.sha256 || ''))) errors.push(`${unknown.id}: resolution evidence needs a path and SHA-256.`);
  }
  return errors;
}

export function loadRunRecords(outputDir) {
  if (!existsSync(outputDir)) return [];
  return readdirSync(outputDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).flatMap(entry => {
    const path = join(outputDir, entry.name, 'run.json');
    if (!existsSync(path)) return [];
    try { return [{ ...readJson(path), runPath: path }]; } catch { return []; }
  });
}

function latestRun(runs) {
  return [...runs].sort((a, b) => String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id)))[0];
}

/** Evidence remains scoped to a single candidate and batch. A status label alone is not proof. */
export function buildCoverage({ config, runs = [], projectRoot = process.cwd(), batchId, candidateFingerprint } = {}) {
  const errors = validateCoverage(config);
  const coverage = config.coverage || {};
  if (errors.some(error => /must be an array|must be objects/.test(error))) return { schemaVersion: 1, nodes: [], edges: [], unknowns: [], dimensions: {}, errors, policy: {}, acceptance: { accepted: false, status: 'unverified', reasons: errors, unresolved: [], unknownCount: 0 } };
  let inventory = { nodes: [], edges: [], unknowns: [] };
  if (coverage.inventory) {
    try { inventory = readJson(resolve(projectRoot, coverage.inventory)); }
    catch (error) { errors.push(`Cannot read coverage inventory: ${error.message}`); }
  }
  const nodes = new Map();
  for (const node of inventory.nodes || []) nodes.set(node.id, { required: true, ...node, status: 'inferred', evidence: node.evidence || [] });
  for (const state of config.states || []) {
    nodes.set(state.id, {
      id: state.id, type: 'state', stateId: state.id, family: state.family,
      required: state.required !== false, status: state.exclusion?.reason && state.exclusion?.approvedBy ? 'excluded' : 'inferred', exclusion: state.exclusion, journeyId: state.journeyId || state.journey,
      fixtureId: state.fixtureId || state.fixture, contextId: state.contextId,
      reference: state.reference || null, evidence: [],
    });
  }
  for (const node of coverage.nodes || []) nodes.set(node.id, { required: true, ...nodes.get(node.id), ...node, evidence: node.evidence || [] });
  // Never select a passing run from a different implementation to fill a hole.
  const newest = latestRun(runs);
  const selectedBatch = batchId ?? newest?.batchId ?? null;
  const selectedCandidate = candidateFingerprint ?? latestRun(runs.filter(run => run.batchId === selectedBatch))?.candidateFingerprint ?? null;
  const selectedRuns = runs.filter(run => selectedBatch && run.batchId === selectedBatch && selectedCandidate && run.candidateFingerprint === selectedCandidate);
  for (const node of nodes.values()) {
    if (node.status === 'excluded') {
      if (!node.exclusion?.reason || !node.exclusion?.approvedBy) node.status = 'inferred';
      continue;
    }
    if (node.status === 'blocked') continue;
    const stateId = node.type !== 'transition' ? node.stateId || (node.type === 'state' ? node.id : null) : null;
    const run = stateId ? latestRun(selectedRuns.filter(item => (item.state?.id || item.stateId) === stateId)) : null;
    node.declaredStatus = node.status;
    if (run) {
      node.runId = run.id;
      node.acceptanceStatus = run.acceptanceStatus || 'unverified';
      node.executionStatus = run.executionStatus || run.status;
      node.score = run.metrics?.score ?? run.score ?? null;
      node.status = run.acceptanceStatus === 'accepted' && run.executionStatus === 'complete' ? 'verified' : run.executionStatus === 'complete' ? 'reconstructed' : 'blocked';
      if (node.status === 'blocked') node.blockedReason = run.error || 'Capture or evaluation did not complete.';
    } else if (node.status === 'verified') {
      // Manual records must be explicitly revision-bound and are reported separately from machine verification.
      node.status = 'reconstructed';
      node.unverifiedReason = 'No accepted run for this node in the selected candidate batch.';
    }
    // Transition/native replay attestations must be inspectable, hash-bound, and tied to this candidate.
    for (const evidence of node.evidence || []) {
      if (!evidence.path || !evidence.sha256 || !selectedBatch || !selectedCandidate) continue;
      try {
        const bytes = readFileSync(resolve(projectRoot, evidence.path));
        if (digest(bytes) !== evidence.sha256) continue;
        const record = JSON.parse(bytes);
        if (record.batchId === selectedBatch && record.candidateFingerprint === selectedCandidate && record.acceptanceStatus === 'accepted' && record.nodeId === node.id && (node.type !== 'transition' || record.kind === 'transition-replay')) {
          node.status = 'verified'; node.evidenceRecord = evidence.path;
        }
      } catch { /* Missing or stale evidence remains visible as unverified. */ }
    }
    if (!run && node.type === 'state') {
      const state = (config.states || []).find(item => item.id === stateId);
      const metadata = state?.reference?.metadata || (state?.reference?.image ? `${state.reference.image}.json` : null);
      if (state?.reference?.kind === 'native' && metadata && existsSync(resolve(projectRoot, metadata)) && existsSync(resolve(projectRoot, state.reference.image))) {
        // This is availability, not a provenance assertion; experiment validates the metadata and pixels.
        node.referenceAvailable = true;
      } else node.referenceAvailable = false;
      node.unverifiedReason ||= state ? 'No run in the selected candidate batch.' : 'Discovered state has no capture contract yet.';
    }
  }
  const edges = [...(inventory.edges || []), ...(coverage.edges || [])];
  for (const edge of edges) if (!nodes.has(edge.from) || !nodes.has(edge.to)) errors.push(`Unknown coverage edge endpoint: ${edge.from} -> ${edge.to}`);
  const allUnknowns = [...new Map([...(inventory.unknowns || []), ...(coverage.unknowns || [])].map(item => [item.id, item])).values()];
  const unknowns = allUnknowns.filter(item => !(item.status === 'resolved' && item.resolution && Array.isArray(item.evidence) && item.evidence.length && item.evidence.every(evidence => {
    try { return evidence.path && evidence.sha256 && digest(readFileSync(resolve(projectRoot, evidence.path))) === evidence.sha256; } catch { return false; }
  })));
  // A structural node is verified only when every required descendant is verified and it has a rendered-state link.
  for (let pass = 0; pass < nodes.size; pass++) {
    let changed = false;
    for (const node of nodes.values()) {
      if (['state', 'transition'].includes(node.type) || ['blocked', 'excluded'].includes(node.status)) continue;
      const children = edges.filter(edge => edge.from === node.id && ['contains', 'implements'].includes(edge.relation)).map(edge => nodes.get(edge.to)).filter(Boolean).filter(child => child.required !== false && child.status !== 'excluded');
      const implementing = edges.filter(edge => edge.to === node.id && (edge.relation === 'implements' || (node.type === 'context' && edge.relation === 'rendersIn') || (['token', 'asset'].includes(node.type) && edge.relation === 'dependsOn'))).map(edge => nodes.get(edge.from)).filter(Boolean);
      const guards = [...children, ...implementing];
      if (guards.length && guards.every(child => child.status === 'verified') && node.status !== 'verified') { node.status = 'verified'; changed = true; }
    }
    if (!changed) break;
  }
  const dimensions = {};
  for (const type of NODE_TYPES) {
    const items = [...nodes.values()].filter(node => node.type === type);
    const included = items.filter(node => node.required !== false && node.status !== 'excluded');
    dimensions[type] = {
      total: items.length, required: included.length, excluded: items.filter(node => node.status === 'excluded').length,
      optional: items.filter(node => node.required === false).length, verified: included.filter(node => node.status === 'verified').length,
      blocked: included.filter(node => node.status === 'blocked').length,
      missing: included.filter(node => node.status !== 'verified').length,
      ratio: included.length ? included.filter(node => node.status === 'verified').length / included.length : null,
    };
  }
  const graph = {
    schemaVersion: 1, mode: coverage.mode || 'source-assisted', batchId: selectedBatch, candidateFingerprint: selectedCandidate,
    nodes: [...nodes.values()], edges, unknowns, resolvedUnknowns: allUnknowns.filter(item => !unknowns.includes(item)), dimensions, errors, policy: coverage.acceptance || {},
    scopeFingerprint: digest(stableJson({ nodes: [...nodes.values()].map(({ id, type, required }) => ({ id, type, required })), edges, unknowns })),
  };
  graph.acceptance = evaluateCoverage(graph);
  return graph;
}

export function evaluateCoverage(graph) {
  const unresolved = graph.nodes.filter(node => node.required !== false && node.status !== 'excluded' && node.status !== 'verified').map(node => ({ id: node.id, type: node.type, status: node.status, reason: node.blockedReason || node.unverifiedReason || 'Verification evidence is missing.' }));
  const reasons = [...(graph.errors || [])];
  if (!graph.nodes.length) reasons.push('Coverage scope is empty.');
  if (!graph.nodes.some(node => node.type === 'state' && node.required !== false && node.status !== 'excluded')) reasons.push('No required native state is declared.');
  if (unresolved.length) reasons.push(`${unresolved.length} required coverage item(s) lack verification.`);
  if (graph.unknowns.length && !graph.policy.allowUnknowns) reasons.push(`${graph.unknowns.length} discovery unknown(s) remain.`);
  return { accepted: reasons.length === 0, status: reasons.length ? 'unverified' : 'accepted', reasons, unresolved, unknownCount: graph.unknowns.length };
}

/** dependsOn points from consumer to dependency; parentGuard points from child to guard state. */
export function affectedStates(config, changedIds = []) {
  const nodes = config.coverage?.nodes || [];
  const edges = config.coverage?.edges || [];
  const reached = new Set(changedIds);
  const states = config.states || [];
  if (!changedIds.length) return states.map(state => state.id);
  // Family/component/source changes and unrecognized file paths conservatively include all states.
  for (const state of states) {
    if (changedIds.includes(state.family) || (state.dependencies || []).some(id => reached.has(id)) || (state.nativeSource || []).some(anchor => changedIds.includes(anchor.file))) reached.add(state.id);
  }
  const recognized = new Set([...nodes.map(node => node.id), ...states.map(state => state.id), ...states.map(state => state.family), ...states.flatMap(state => state.dependencies || []), ...states.flatMap(state => (state.nativeSource || []).map(anchor => anchor.file))]);
  if (changedIds.some(id => !recognized.has(id))) return states.map(state => state.id);
  for (let pass = 0; pass < nodes.length + edges.length + states.length + 1; pass++) {
    const before = reached.size;
    for (const edge of edges) {
      if (edge.relation === 'dependsOn' && reached.has(edge.to)) reached.add(edge.from);
      if (['contains', 'implements'].includes(edge.relation) && (reached.has(edge.from) || reached.has(edge.to))) { reached.add(edge.to); reached.add(edge.from); }
      if (['parentGuard', 'transitionsTo', 'rendersIn'].includes(edge.relation) && reached.has(edge.from)) reached.add(edge.to);
    }
    for (const state of states) {
      if ((state.dependencies || []).some(id => reached.has(id))) reached.add(state.id);
      if (reached.has(state.id)) for (const guard of state.guards || []) reached.add(guard);
    }
    for (const node of nodes) if (reached.has(node.id) && node.stateId) reached.add(node.stateId);
    if (before === reached.size) break;
  }
  return states.filter(state => reached.has(state.id)).map(state => state.id);
}

if (isMain(import.meta.url)) {
  try {
    const options = args(); const configPath = resolve(options.config || 'ui-research.config.json'); const {config} = loadConfig(configPath,{profile:options.profile});
    const projectRoot = dirname(configPath); const graph = buildCoverage({ config, projectRoot, runs: loadRunRecords(resolve(projectRoot, config.outputDir || 'runs')), batchId: options.batch });
    if (options.output) writeJson(resolve(options.output), graph);
    console.log(JSON.stringify(graph, null, 2));
    if (options.strict && !graph.acceptance.accepted) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
