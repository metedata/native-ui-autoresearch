#!/usr/bin/env node
import { loadConfig, fingerprint } from './core.mjs';
import { scopedStates, coverageScope } from './scope.mjs';
import { inspectReference } from './evidence.mjs';
import { compareSequence } from './metrics.mjs';
import { inspectBehavior } from './behavior.mjs';
import { tmpdir } from 'node:os';
import { existsSync, readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { args, contained, digest, isMain, readJson, stableJson, writeJson } from './automation/io.mjs';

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

/** Derive sampled visual transition proof from a normal experiment's actual artifacts. */
function inspectTransition({ config, node, run, projectRoot }) {
  let scratch;
  try {
    const state = (config.states || []).find(item => item.id === (run.state?.id || run.stateId));
    if (!state || state.transitionId !== node.id) throw new Error('No selected state maps to this transition.');
    if (run.executionStatus !== 'complete' || run.acceptanceStatus !== 'accepted' || !run.evidence?.valid || run.evidence.kind !== 'native' || !run.metrics?.contract?.valid) throw new Error('Transition comparison is not an accepted native run.');
    const runPath = run.runPath || join(projectRoot, config.outputDir || 'runs', run.id, 'run.json'), directory = dirname(runPath);
    const recorded = readJson(runPath);
    if (recorded.id !== run.id || recorded.batchId !== run.batchId || recorded.candidateFingerprint !== run.candidateFingerprint || fingerprint(recorded.metrics) !== fingerprint(run.metrics)) throw new Error('Saved run does not match the selected comparison.');
    const reference = inspectReference({ config, state, projectRoot });
    const archived = readJson(join(directory, run.artifacts?.reference || 'reference.json'));
    if (!reference.valid || fingerprint(archived) !== run.evidence.referenceFingerprint || fingerprint(reference.metadata) !== run.evidence.referenceFingerprint) throw new Error('Native phase provenance is missing, changed, or does not match the selected run.');
    const frames = run.metrics.temporal?.frames || [], nativeFrames = archived.capture?.frames || [], htmlFrames = run.capture?.frames || [], requested = state.capture?.frames || [];
    if (frames.length < 3 || nativeFrames.length !== frames.length || htmlFrames.length !== frames.length || requested.length !== frames.length) throw new Error('Start, intermediate and end phases with native provenance are required.');
    const sequences = { native: [], html: [] };
    for (const [index, frame] of frames.entries()) {
      if (!Number.isFinite(frame.time) || frame.time !== requested[index] || frame.time !== nativeFrames[index].time || frame.time !== htmlFrames[index].time || (index > 0 && frame.time <= frames[index - 1].time)) throw new Error('Transition phases are mismatched or unordered.');
      for (const kind of ['native', 'html']) {
        const attachment = frame[kind];
        if (!attachment?.image || !/^[a-f0-9]{64}$/i.test(attachment.sha256 || '')) throw new Error('Phase image hashes were not recorded by the evaluator.');
        const image = resolve(directory, attachment.image);
        if (!contained(directory, image) || digest(readFileSync(image)) !== attachment.sha256) throw new Error('Phase image is missing, changed or outside the recorded run.');
        if (kind === 'native' && attachment.sha256 !== nativeFrames[index].sha256) throw new Error('Phase image does not match original native provenance.');
        sequences[kind].push({ time: frame.time, image, elements: (kind === 'native' ? nativeFrames : htmlFrames)[index].elements });
      }
    }
    scratch = mkdtempSync(join(tmpdir(), 'native-ui-transition-'));
    const compared = compareSequence({ nativeFrames: sequences.native, htmlFrames: sequences.html, outputDir: scratch });
    const threshold = state.thresholds?.temporal ?? config.acceptance?.thresholds?.temporal ?? config.goal;
    if (!Number.isFinite(threshold) || !compared.valid || compared.score < threshold) throw new Error('Recomputed phase comparisons do not meet the selected temporal threshold.');
    if (config.acceptance?.requireMotionGeometry && (compared.motionGeometry?.status !== 'accepted' || compared.motionGeometry.score < (state.thresholds?.motionGeometry ?? config.acceptance?.thresholds?.motionGeometry ?? config.goal))) throw new Error('Recomputed native trajectories do not pass.');
    const needsJourney = config.scope?.motion === 'interactive' && (config.scope.extent === 'full-app' || (node.journeyId && config.scope.journeyIds?.includes(node.journeyId)));
    return { valid: !needsJourney, verificationKind: 'sampled-visual-transition', behaviorVerified: false, runId: run.id, score: compared.score, reason: needsJourney ? 'Sampled poses do not verify the selected interaction journey; action and observed-destination proof is still required.' : null };
  } catch (error) { return { valid: false, reason: error.message }; }
  finally { if (scratch) rmSync(scratch, { recursive: true, force: true }); }
}

/** Evidence remains scoped to a single candidate and batch. A status label alone is not proof. */
export function buildCoverage({ config, runs = [], projectRoot = process.cwd(), batchId, candidateFingerprint } = {}) {
  const errors = validateCoverage(config);
  const coverage = config.coverage || {};
  if (errors.some(error => /must be an array|must be objects/.test(error))) return { schemaVersion: 1, nodes: [], edges: [], unknowns: [], dimensions: {}, errors, policy: {}, acceptance: { accepted: false, status: 'unverified', reasons: errors, unresolved: [], unknownCount: 0 } };
  let inventory = { nodes: [], edges: [], unknowns: [] };
  let inventoryLoaded = false;
  if (coverage.inventory) {
    try { inventory = readJson(resolve(projectRoot, coverage.inventory)); inventoryLoaded = true; }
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
  // A declared transition is a visible proof obligation even without a hand-written graph node.
  if (config.scope?.motion !== 'still') for (const state of config.states || []) if (state.transitionId) {
    const existing = nodes.get(state.transitionId);
    if (existing && existing.type !== 'transition') errors.push(`Transition ${state.transitionId} conflicts with a ${existing.type} node.`);
    else if (!existing) nodes.set(state.transitionId, { id: state.transitionId, type: 'transition', required: state.required !== false, status: 'inferred', journeyId: state.journeyId || state.journey, evidence: [] });
  }
  // Never select a passing run from a different implementation to fill a hole.
  const newest = latestRun(runs);
  const selectedBatch = batchId ?? newest?.batchId ?? null;
  const selectedCandidate = candidateFingerprint ?? latestRun(runs.filter(run => run.batchId === selectedBatch))?.candidateFingerprint ?? null;
  const selectedRuns = runs.filter(run => selectedBatch && run.batchId === selectedBatch && selectedCandidate && run.candidateFingerprint === selectedCandidate);
  const scoped = scopedStates(config,{projectRoot});
  const behaviorProofs = new Map();
  const behaviorProof = run => {
    if (behaviorProofs.has(run.id)) return behaviorProofs.get(run.id);
    const state = scoped.find(item => item.id === (run.state?.id || run.stateId));
    let proof = { valid: false, journeyId: state?.journeyId, reasons: ['No complete accepted state with a paired behavior contract.'] };
    if (state?.behavior && run.executionStatus === 'complete' && run.acceptanceStatus === 'accepted' && run.evidence?.valid && run.evidence.kind === 'native' && run.metrics?.contract?.valid) {
      try {
        const reference = inspectReference({config,state,projectRoot});
        proof = reference.valid && reference.fingerprint === run.evidence.referenceFingerprint ? inspectBehavior({config,state,run,projectRoot,referenceMetadata:reference.metadata}) : { valid:false, journeyId:state.journeyId, reasons:['Native behavior reference is missing, changed or invalid.'] };
      } catch (error) { proof = {valid:false,journeyId:state.journeyId,reasons:[error.message]}; }
    }
    proof = {...proof,runId:run.id}; behaviorProofs.set(run.id,proof); return proof;
  };
  for (const node of nodes.values()) {
    delete node.transitionEvidence; delete node.behaviorEvidence;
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
    // A hashed statement is not proof. States derive from accepted comparisons,
    // structural nodes from their descendants, transitions from actual phase artifacts.
    if (node.type === 'transition') {
      const transitionStates = scoped.filter(state => state.transitionId === node.id && state.required !== false && !state.exclusion);
      const proofs = transitionStates.map(state => { const records=selectedRuns.filter(item => (item.state?.id || item.stateId) === state.id); return records.length===1 ? inspectTransition({config,node,run:records[0],projectRoot}) : {valid:false,reason:`${state.id}: exactly one selected transition comparison is required.`}; });
      const paired = config.scope?.motion === 'interactive' ? selectedRuns.filter(item => item.state?.transitionId === node.id || (node.journeyId && item.state?.journeyId === node.journeyId)).map(behaviorProof).find(item => item.valid && item.verificationKind === 'paired-behavior') : null;
      const visual = proofs.length && proofs.every(item => item.valid) ? {...proofs[0],runIds:proofs.map(item=>item.runId),score:Math.min(...proofs.map(item=>item.score))} : proofs.find(item=>!item.valid);
      const proof = paired ? {...paired,behaviorVerified:true} : visual;
      if (proof?.valid) { node.status = 'verified'; node.runId = proof.runId; node.transitionEvidence = proof; }
      else { node.status = proof?.verificationKind ? 'reconstructed' : 'inferred'; node.unverifiedReason = proof?.reason || 'No accepted run with hashed native and HTML transition phases.'; if (proof) node.transitionEvidence = proof; }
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
  const unresolvedUnknowns = allUnknowns.filter(item => !(item.status === 'resolved' && item.resolution && Array.isArray(item.evidence) && item.evidence.length && item.evidence.every(evidence => {
    try { return evidence.path && evidence.sha256 && digest(readFileSync(resolve(projectRoot, evidence.path))) === evidence.sha256; } catch { return false; }
  })));
  const scope = coverageScope(config, [...nodes.values()], edges, allUnknowns,{projectRoot});
  const selectedNodeIds = new Set(scope.nodeIds), selectedUnknownIds = new Set(scope.unknownIds);
  for (const node of nodes.values()) node.inScope = selectedNodeIds.has(node.id);
  const unknowns = unresolvedUnknowns.filter(item => selectedUnknownIds.has(item.id));
  const deferredUnknowns = unresolvedUnknowns.filter(item => !selectedUnknownIds.has(item.id));
  errors.push(...scope.issues);
  // A structural node is verified only when every required descendant is verified and it has a rendered-state link.
  for (let pass = 0; pass < nodes.size; pass++) {
    let changed = false;
    for (const node of nodes.values()) {
      if (node.inScope === false || ['state', 'transition'].includes(node.type) || ['blocked', 'excluded'].includes(node.status)) continue;
      const children = edges.filter(edge => edge.from === node.id && ['contains', 'implements'].includes(edge.relation)).map(edge => nodes.get(edge.to)).filter(Boolean).filter(child => child.inScope !== false && child.required !== false && child.status !== 'excluded');
      const implementing = edges.filter(edge => edge.to === node.id && (edge.relation === 'implements' || (node.type === 'context' && edge.relation === 'rendersIn') || (['token', 'asset'].includes(node.type) && edge.relation === 'dependsOn'))).map(edge => nodes.get(edge.from)).filter(Boolean).filter(child => child.inScope !== false);
      const guards = [...children, ...implementing];
      if (guards.length && guards.every(child => child.status === 'verified') && node.status !== 'verified') { node.status = 'verified'; changed = true; }
    }
    if (!changed) break;
  }
  const dimensions = {};
  for (const type of NODE_TYPES) {
    const items = [...nodes.values()].filter(node => node.type === type);
    const included = items.filter(node => node.inScope !== false && node.required !== false && node.status !== 'excluded');
    dimensions[type] = {
      total: items.length, outOfScope: items.filter(node => node.inScope === false).length, required: included.length, excluded: items.filter(node => node.status === 'excluded').length,
      optional: items.filter(node => node.required === false).length, verified: included.filter(node => node.status === 'verified').length,
      blocked: included.filter(node => node.status === 'blocked').length,
      missing: included.filter(node => node.status !== 'verified').length,
      ratio: included.length ? included.filter(node => node.status === 'verified').length / included.length : null,
    };
  }
  const graph = {
    schemaVersion: 1, mode: coverage.mode || 'source-assisted', batchId: selectedBatch, candidateFingerprint: selectedCandidate,
    nodes: [...nodes.values()], edges, unknowns, deferredUnknowns, resolvedUnknowns: allUnknowns.filter(item => !unresolvedUnknowns.includes(item)), dimensions, errors, policy: coverage.acceptance || {},
    requestedScope: config.scope ? { extent: config.scope.extent, motion: config.scope.motion, journeyIds: config.scope.journeyIds || [] } : null,
    discovery: { available: [...(inventory.nodes || []), ...(coverage.nodes || [])].some(node => NODE_TYPES.includes(node.type) && node.type !== 'state') && edges.length > 0, source: inventoryLoaded ? 'inventory' : (coverage.nodes || []).length ? 'explicit-graph' : 'configured-states-only' },
    journeys: (config.scope?.journeyIds || []).map(id => {
      const states = scoped.filter(state => state.journeyId === id || state.journey === id || state.transitionId === id), contracts = states.filter(state => state.behavior && !state.exclusion);
      const proofs = contracts.map(state => { const records = selectedRuns.filter(run => (run.state?.id || run.stateId) === state.id); return records.length === 1 ? behaviorProof(records[0]) : {valid:false,journeyId:id,reasons:[`${state.id}: exactly one selected behavior run is required.`]}; });
      const verified = proofs.length > 0 && proofs.every(proof => proof.valid && proof.verificationKind === 'paired-behavior' && proof.journeyId === id);
      return {id,stateIds:states.map(state => state.id),status:verified?'verified':'unverified',behaviorVerified:verified,proofs,reasons:verified?[]:proofs.length?proofs.flatMap(proof => proof.reasons || []):['No paired native and HTML action/outcome verification contract is recorded; visual comparisons do not establish behavior.']};
    }),
    scopeFingerprint: digest(stableJson({ nodes: [...nodes.values()].map(({ id, type, required, inScope }) => ({ id, type, required, inScope })), edges, unknowns })),
  };
  graph.acceptance = evaluateCoverage(graph);
  return graph;
}

export function evaluateCoverage(graph) {
  const unresolved = graph.nodes.filter(node => node.inScope !== false && node.required !== false && node.status !== 'excluded' && node.status !== 'verified').map(node => ({ id: node.id, type: node.type, status: node.status, reason: node.blockedReason || node.unverifiedReason || 'Verification evidence is missing.' }));
  const reasons = [...(graph.errors || [])];
  if (!graph.nodes.some(node => node.inScope !== false)) reasons.push('Coverage scope is empty.');
  if (!graph.nodes.some(node => node.type === 'state' && node.inScope !== false && node.required !== false && node.status !== 'excluded')) reasons.push('No required native state is declared.');
  if (unresolved.length) reasons.push(`${unresolved.length} required coverage item(s) lack verification.`);
  if (graph.unknowns.length && (!graph.policy.allowUnknowns || graph.requestedScope?.extent === 'full-app')) reasons.push(`${graph.unknowns.length} discovery unknown(s) remain.${graph.requestedScope?.extent === 'full-app' && graph.policy.allowUnknowns ? ' allowUnknowns narrows a claim and cannot establish full-app completeness.' : ''}`);
  if (graph.requestedScope?.extent === 'full-app' && !graph.discovery?.available) reasons.push('Full-app scope requires a discovered inventory or explicit structural coverage graph; configured still states alone cannot establish completeness.');
  if (graph.requestedScope?.motion === 'transitions') {
    const transitions = graph.nodes.filter(node => node.inScope !== false && node.type === 'transition' && node.required !== false && node.status !== 'excluded');
    if (!transitions.length) reasons.push('Transition scope has no native transition comparison; declare the selected transition and capture start, intermediate and end phases.');
    for (const node of transitions) if (node.status !== 'verified' || node.transitionEvidence?.valid !== true || node.transitionEvidence?.verificationKind !== 'sampled-visual-transition') reasons.push(`Transition ${node.id} lacks evaluator-verified native and HTML phase evidence.`);
  }
  if (graph.requestedScope?.motion === 'interactive') {
    if (!graph.requestedScope.journeyIds.length) reasons.push('Interactive scope must explicitly name the journeys whose behavior is required.');
    for (const id of graph.requestedScope.journeyIds) { const journey=graph.journeys?.find(item=>item.id===id); if(!journey?.behaviorVerified || journey.status!=='verified' || !journey.proofs?.length || journey.proofs.some(proof=>proof.valid!==true || proof.verificationKind!=='paired-behavior' || proof.journeyId!==id)) reasons.push(`Journey ${id}: paired native and HTML action/outcome verification is missing or failed. ${(journey?.reasons||[]).join(' ')}`); }
  }
  return { accepted: reasons.length === 0, status: reasons.length ? 'unverified' : 'accepted', reasons, unresolved, unknownCount: graph.unknowns.length };
}

/** dependsOn points from consumer to dependency; parentGuard points from child to guard state. */
export function affectedStates(config, changedIds = []) {
  const nodes = config.coverage?.nodes || [];
  const edges = config.coverage?.edges || [];
  const reached = new Set(changedIds);
  const states = scopedStates(config);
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
