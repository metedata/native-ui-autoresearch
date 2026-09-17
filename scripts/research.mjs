#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { args, contained, digest, isMain, readJson, safePath, stableJson, walkFiles, writeJson } from './automation/io.mjs';
import { affectedStates, loadRunRecords } from './coverage.mjs';
import { loadConfig } from './core.mjs';
import { scopedStates, scopeIssues } from './scope.mjs';

const toolkitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXCLUDED = new Set(['.git', 'node_modules', 'DerivedData', '.build', '.worktrees', '.backups', '.research', 'runs']);
const FORBIDDEN = /(?:^|\/)(?:scripts|references|schemas|native-source|node_modules|\.git|\.research)(?:\/|$)|(?:^|\/)(?:ui-research\.config\.json|state-map\.schema\.json|package(?:-lock)?\.json|AGENTS\.md|inventory\.json|.*\.schema\.json|\.env(?:\..*)?)$/;

function fileHash(path) { return existsSync(path) ? digest(readFileSync(path)) : null; }
function fileMap(root, excludedRoots = []) {
  return Object.fromEntries(walkFiles(root, { exclude: EXCLUDED }).filter(path => !excludedRoots.some(excluded => contained(excluded, path))).map(path => [relative(root, path), fileHash(path)]));
}
function hashMap(files) { return digest(stableJson(files)); }
function sourceFiles(config, projectRoot) {
  const files = new Set();
  const add = path => { if (path) files.add(resolve(projectRoot, path)); };
  for (const state of config.states || []) {
    add(state.reference?.image); add(state.reference?.metadata || (state.reference?.image ? `${state.reference.image}.json` : null));
    for (const source of state.nativeSource || []) add(source.file);
    const metadataPath = state.reference?.metadata || (state.reference?.image ? `${state.reference.image}.json` : null);
    if (metadataPath && existsSync(resolve(projectRoot, metadataPath))) {
      const metadata = readJson(resolve(projectRoot, metadataPath));
      for (const path of Object.keys(metadata.sourceHashes || {})) add(path);
      for (const key of ['contextImage', 'parentImage']) if (metadata.capture?.[key]) files.add(resolve(dirname(resolve(projectRoot, metadataPath)), metadata.capture[key]));
    }
  }
  if (config.coverage?.inventory) add(config.coverage.inventory);
  if (config.native?.fixtures) add(config.native.fixtures);
  return [...files].sort();
}
function frozenInputs(configPath, config, projectRoot, sessionRoot) {
  const files = new Set([configPath, ...sourceFiles(config, projectRoot)]);
  for (const path of walkFiles(join(toolkitRoot, 'scripts'))) files.add(path);
  if (existsSync(join(toolkitRoot, 'schemas'))) for (const path of walkFiles(join(toolkitRoot, 'schemas'))) files.add(path);
  for (const path of ['package-lock.json', 'state-map.schema.json']) if (existsSync(join(toolkitRoot, path))) files.add(join(toolkitRoot, path));
  const implementationRoots = (config.research?.implementationRoots || ['web']).map(path => safePath(projectRoot, path));
  for (const path of walkFiles(projectRoot, { exclude: EXCLUDED })) if (!implementationRoots.some(root => contained(root, path)) && !contained(sessionRoot, path) && !contained(resolve(projectRoot, config.outputDir || 'runs'), path)) files.add(path);
  return Object.fromEntries([...files].map(path => [path, fileHash(path)]));
}
function assertFrozen(expected) {
  const changed = Object.entries(expected).filter(([path, hash]) => fileHash(path) !== hash).map(([path]) => path);
  if (changed.length) throw new Error(`Evaluation inputs changed during research; start a new session after reviewing them: ${changed.join(', ')}`);
}
function copyProject(sourceRoot, candidateRoot, { outputRoot, sessionRoot, extraFiles = [] } = {}) {
  mkdirSync(candidateRoot, { recursive: true });
  for (const path of walkFiles(sourceRoot, { exclude: EXCLUDED })) {
    if ((outputRoot && contained(outputRoot, path)) || (sessionRoot && contained(sessionRoot, path)) || /(?:^|\/)\.env(?:\.|$)/.test(path)) continue;
    const destination = resolve(candidateRoot, relative(sourceRoot, path)); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(path, destination);
  }
  for (const path of extraFiles) {
    if (!existsSync(path)) continue;
    // Candidate root mirrors the original absolute path below an isolated filesystem directory.
    const destination = resolve(candidateRoot, relative(sourceRoot, path));
    mkdirSync(dirname(destination), { recursive: true }); copyFileSync(path, destination);
  }
}
function mirrorPath(sessionRoot, id, projectRoot) { return join(sessionRoot, 'candidates', id, 'filesystem', projectRoot.replace(/^[A-Za-z]:[\\/]|^\/+/, '')); }

export function validateProposal(proposal, implementationRoots = ['web'], protectedPaths = []) {
  const errors = [];
  if (!proposal || typeof proposal !== 'object') return ['Proposal must be an object.'];
  if (typeof proposal.hypothesis !== 'string' || proposal.hypothesis.trim().length < 8) errors.push('A concrete visual hypothesis is required.');
  if (!Array.isArray(proposal.changes) || !proposal.changes.length) return [...errors, 'Proposal needs at least one file change.'];
  if (proposal.changes.length > 100) errors.push('At most 100 file changes are permitted per hypothesis.');
  const seen = new Set();
  for (const change of proposal.changes) {
    const path = typeof change.path === 'string' ? change.path.replaceAll('\\', '/') : '';
    if (!path || isAbsolute(path) || path.split('/').includes('..') || path.includes('\0') || path.startsWith('.') || path.includes('//')) errors.push(`Unsafe candidate path: ${change.path}`);
    if (FORBIDDEN.test(path)) errors.push(`Evaluation/reference/configuration files cannot be changed by the repair loop: ${path}`);
    if (protectedPaths.includes(path)) errors.push(`This file is a frozen evaluation input: ${path}`);
    if (!implementationRoots.some(root => path === root || path.startsWith(`${root.replace(/\/$/, '')}/`))) errors.push(`Path is outside implementationRoots: ${path}`);
    if (seen.has(path)) errors.push(`Duplicate candidate path: ${path}`); seen.add(path);
    if (change.delete !== true && typeof change.content !== 'string') errors.push(`Change needs string content or delete:true: ${path}`);
    if (change.delete === true && change.content !== undefined) errors.push(`Change cannot both delete and write: ${path}`);
    if (typeof change.content === 'string' && Buffer.byteLength(change.content) > 5_000_000) errors.push(`Candidate file exceeds 5 MB: ${path}`);
  }
  return errors;
}

export function applyProposal({ proposal, candidateRoot, implementationRoots = ['web'], protectedPaths = [] }) {
  const errors = validateProposal(proposal, implementationRoots, protectedPaths); if (errors.length) throw new Error(errors.join('\n'));
  const prepared = proposal.changes.map(change => ({ ...change, absolute: safePath(candidateRoot, change.path) }));
  // Validate the whole proposal before applying its first file.
  for (const change of prepared) if (existsSync(change.absolute) && !lstatSync(change.absolute).isFile()) throw new Error(`Candidate change is not a regular file: ${change.path}`);
  const patch = prepared.map(change => ({ path: change.path, beforeSha256: fileHash(change.absolute), afterSha256: change.delete ? null : digest(change.content), before: existsSync(change.absolute) ? readFileSync(change.absolute, 'utf8') : null, after: change.delete ? null : change.content }));
  try {
    for (const change of prepared) {
      if (change.delete) rmSync(change.absolute, { force: true });
      else { mkdirSync(dirname(change.absolute), { recursive: true }); writeFileSync(change.absolute, change.content); }
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const change of patch) try {
      const path = safePath(candidateRoot, change.path);
      if (change.before === null) rmSync(path, { force: true });
      else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, change.before); }
    } catch (rollbackError) { rollbackErrors.push(`${change.path}: ${rollbackError.message}`); }
    throw new Error(`Candidate patch failed: ${error.message}${rollbackErrors.length ? `. Rollback needs attention: ${rollbackErrors.join('; ')}` : '. Prior file contents restored.'}`);
  }
  return patch;
}

/** Stable blocker identities prevent a visual gain from trading away correct behavior. */
function correctnessBlockers(run) {
  const blockers = new Set(); const metrics = run.metrics || {};
  if (run.executionStatus !== 'complete') blockers.add('execution');
  if (metrics.contract?.valid !== true) blockers.add('comparison-contract');
  if (metrics.geometry?.passed === false) blockers.add('geometry');
  if (metrics.semantic?.score === 0) {
    const findings = metrics.semantic.findings || [];
    if (!findings.length) blockers.add('semantic');
    for (const finding of findings) blockers.add(`semantic:${finding.element || finding.selector || finding.id || finding.kind || ''}:${finding.reason || finding.type || 'assertion'}`);
  }
  if (metrics.temporal?.valid === false) blockers.add('temporal-contract');
  const motion = metrics.temporal?.motionGeometry;
  if (motion?.status === 'rejected' || motion?.valid === false) blockers.add('motion-geometry');
  for (const assertion of run.capture?.semantics?.assertions || []) if (assertion.passed === false) blockers.add(`behavior:${assertion.selector || assertion.id || assertion.type || 'assertion'}`);
  if (run.vision?.status === 'reviewed') {
    if (run.vision.pass === false) blockers.add('vision-rejected');
    for (const concern of run.vision.methodologyConcerns || []) if (concern.blocking) blockers.add(`methodology:${concern.category}`);
    for (const finding of run.vision.findings || []) if (['major', 'critical'].includes(finding.severity)) blockers.add(`vision:${finding.dimension}:${finding.location}`);
  }
  return blockers;
}
function failureCount(run) {
  return Array.isArray(run.acceptance?.failures) ? run.acceptance.failures.length : run.acceptanceStatus === 'rejected' ? 1 : 0;
}

/** Correctness and acceptance progress precede the visual tie-breaker, within the explicit regression budget. */
export function compareCandidate({ baseline, best, candidate, requiredStateIds, minImprovement = 0.001, maxRegression = 0 }) {
  const reasons = []; const lists = [baseline, best, candidate].map(result => result.runs || []);
  const batchAccepted = value => value.acceptance?.accepted === true && value.acceptance?.acceptanceStatus === 'accepted';
  const acceptedBatchGain = Number(batchAccepted(candidate)) - Number(batchAccepted(best));
  const verifiedCoverage = value => new Set([...(value.acceptance?.coverage?.nodes || []).filter(node => node.inScope !== false && node.required !== false && node.status === 'verified').map(node => `node:${node.id}`), ...(value.acceptance?.coverage?.journeys || []).filter(journey => journey.status === 'verified' && journey.behaviorVerified).map(journey => `journey:${journey.id}`)]);
  const previousCoverage = verifiedCoverage(best), currentCoverage = verifiedCoverage(candidate);
  const verifiedCoverageGain = [...currentCoverage].filter(id => !previousCoverage.has(id)).length;
  for (const id of previousCoverage) if (!currentCoverage.has(id)) reasons.push(`Previously verified coverage lost proof (${id}).`);
  if ((batchAccepted(best) || batchAccepted(baseline)) && !batchAccepted(candidate)) reasons.push('A previously accepted batch lost acceptance.');
  let improvement = 0; let compared = 0; let acceptedGain = 0; let resolvedBlockers = 0; let resolvedFailures = 0; let resolvedUnknowns = 0;
  const candidates = new Set(lists[2].map(run => run.candidateFingerprint));
  const batches = new Set(lists[2].map(run => run.batchId));
  if (candidates.size !== 1 || ![...candidates][0] || batches.size !== 1 || ![...batches][0]) reasons.push('Candidate results must be one fingerprint in one complete batch.');
  for (const stateId of requiredStateIds) {
    const matches = lists.map(runs => runs.filter(run => (run.state?.id || run.stateId) === stateId));
    if (matches.some(items => items.length !== 1)) { reasons.push(`${stateId}: baseline or candidate result is missing or duplicated.`); continue; }
    const [initial, previous, current] = matches.map(items => items[0]);
    if (current.executionStatus !== 'complete' || current.metrics?.contract?.valid !== true || !Number.isFinite(current.metrics?.score ?? current.score)) { reasons.push(`${stateId}: invalid candidate execution or comparison contract.`); continue; }
    if (!current.compatibilityFingerprint || current.compatibilityFingerprint !== initial.compatibilityFingerprint || current.compatibilityFingerprint !== previous.compatibilityFingerprint) { reasons.push(`${stateId}: comparison input fingerprint changed.`); continue; }
    const score = current.metrics?.score ?? current.score; const original = initial.metrics?.score ?? initial.score; const old = previous.metrics?.score ?? previous.score;
    if (!Number.isFinite(original) || !Number.isFinite(old)) { reasons.push(`${stateId}: baseline score is not finite.`); continue; }
    if (score < original - maxRegression || score < old - maxRegression) reasons.push(`${stateId}: regression exceeds the allowed ${maxRegression}.`);
    if ([initial, previous].some(run => run.acceptanceStatus === 'accepted') && current.acceptanceStatus !== 'accepted') reasons.push(`${stateId}: a previously accepted state lost acceptance.`);
    const currentBlockers = correctnessBlockers(current), priorBlockers = correctnessBlockers(previous);
    for (const blocker of currentBlockers) if (!priorBlockers.has(blocker)) reasons.push(`${stateId}: new correctness blocker (${blocker}).`);
    resolvedBlockers += [...priorBlockers].filter(blocker => !currentBlockers.has(blocker)).length;
    acceptedGain += Number(current.acceptanceStatus === 'accepted') - Number(previous.acceptanceStatus === 'accepted');
    resolvedFailures += failureCount(previous) - failureCount(current);
    resolvedUnknowns += (previous.acceptance?.unverified?.length || 0) - (current.acceptance?.unverified?.length || 0);
    improvement += score - old; compared++;
  }
  const averageImprovement = compared ? improvement / compared : 0;
  if (!requiredStateIds.length) reasons.push('At least one required state must be compared.');
  if (resolvedFailures < 0) reasons.push('Candidate introduces additional acceptance failures.');
  if (resolvedUnknowns < 0) reasons.push('Candidate introduces additional verification gaps.');
  const progress = acceptedGain > 0 || acceptedBatchGain > 0 || verifiedCoverageGain > 0 ? 'acceptance' : resolvedBlockers > 0 ? 'correctness' : resolvedFailures > 0 ? 'failures' : resolvedUnknowns > 0 ? 'verification' : 'visual';
  if (progress === 'visual' && averageImprovement < minImprovement) reasons.push(`Average improvement ${averageImprovement.toFixed(6)} is below ${minImprovement}; no correctness or acceptance progress.`);
  return { keep: reasons.length === 0, reasons, progress, acceptedGain, acceptedBatchGain, verifiedCoverageGain, resolvedBlockers, resolvedFailures, resolvedUnknowns, averageImprovement, comparedStates: compared, accepted: candidate.acceptance?.accepted === true && candidate.acceptance?.acceptanceStatus === 'accepted' };
}

/** Rank trustworthy defects by visual impact, shared reuse, reviewer severity and remaining uncertainty. */
export function prioritizeMismatches({ config, runs = [] } = {}) {
  const queue = []; const prerequisites = []; const severityWeights = { minor: 0.25, major: 0.65, critical: 1 };
  const dimensionWeights = { geometry: 1.5, semantic: 1.5, typography: 1.3, iconography: 1.3, edge: 0.8, material: 1, alpha: 1, structural: 1, pixel: 0.6, context: 0.8, parent: 1, temporal: 1.2 };
  for (const state of scopedStates(config)) {
    if (state.required === false || state.exclusion) continue;
    const records = runs.filter(run => (run.state?.id || run.stateId) === state.id);
    if (records.length !== 1) { prerequisites.push({ stateId: state.id, kind: 'capture', reason: 'Exactly one current candidate run is required before selecting a repair.' }); continue; }
    const run = records[0];
    if (run.executionStatus !== 'complete' || !run.evidence?.valid || run.evidence.kind !== 'native' || !run.metrics?.contract?.valid) {
      prerequisites.push({ stateId: state.id, kind: 'evidence', reason: 'Repair reference provenance, native capture or comparison contract before optimizing implementation.', findings: run.evidence?.reasons || run.acceptance?.reasons || [], runId: run.id }); continue;
    }
    const findings = run.vision?.findings || [];
    const deficits = Object.entries(dimensionWeights).flatMap(([id, weight]) => Number.isFinite(run.metrics?.[id]?.score) && run.metrics?.[id]?.applicable !== false ? [{ id, deficit: Math.max(0, 1 - run.metrics[id].score), weight }] : []);
    const weightTotal = deficits.reduce((sum, item) => sum + item.weight, 0);
    const dimensionalDeficit = weightTotal ? deficits.reduce((sum, item) => sum + item.deficit * item.weight, 0) / weightTotal : Math.max(0, 1 - (run.metrics?.score ?? 0));
    const severity = findings.reduce((maximum, finding) => Math.max(maximum, severityWeights[finding.severity] ?? 0.5), 0);
    const confidence = findings.map(finding => finding.confidence).filter(Number.isFinite);
    const uncertainty = run.vision?.status !== 'reviewed' ? 1 : confidence.length ? 1 - confidence.reduce((sum, value) => sum + Math.max(0, Math.min(1, value)), 0) / confidence.length : 0.25;
    const affected = affectedStates(config, [state.id]); const reuseCount = Math.max(1, affected.length);
    const perceptualImpact = Math.max(0.1, Math.min(5, Number(state.priority?.perceptualImpact) || 1));
    const priority = (0.55 * dimensionalDeficit + 0.3 * severity + 0.15 * uncertainty) * Math.log2(reuseCount + 1) * perceptualImpact;
    if (run.acceptanceStatus === 'accepted' && !findings.length) continue;
    queue.push({ stateId: state.id, runId: run.id, batchId: run.batchId, candidateFingerprint: run.candidateFingerprint, priority, dimensionalDeficit, severity, uncertainty, perceptualImpact, reuseCount, affectedStateIds: affected, dimensions: deficits.sort((a, b) => b.deficit * b.weight - a.deficit * a.weight), findings, recommendation: uncertainty > 0.7 && dimensionalDeficit < 0.01 ? 'Inspect missing semantic/vision evidence before changing code.' : 'Propose one concrete change in the highest-impact failing dimension.' });
  }
  queue.sort((a, b) => b.priority - a.priority || a.stateId.localeCompare(b.stateId));
  return { schemaVersion: 1, method: 'weighted-deficit-severity-uncertainty-times-reuse', queue, prerequisites };
}

export function runCommand(command, arguments_, { cwd, timeoutMs = 120000, env = {}, signal, maxOutputBytes = 2_000_000 } = {}) {
  return new Promise((resolvePromise, reject) => {
    if (signal?.aborted) return reject(new Error('Research cancelled.'));
    const child = spawn(command, arguments_, { cwd, env: { ...process.env, ...env }, shell: false, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    let stdout = ''; let stderr = ''; let failure = null; let killTimer = null;
    const kill = () => {
      try { process.platform === 'win32' ? child.kill('SIGTERM') : process.kill(-child.pid, 'SIGTERM'); } catch {}
      killTimer = setTimeout(() => { try { process.platform === 'win32' ? child.kill('SIGKILL') : process.kill(-child.pid, 'SIGKILL'); } catch {} }, 1000); killTimer.unref();
    };
    const abort = () => { failure = new Error('Research cancelled.'); kill(); };
    const timer = setTimeout(() => { failure = new Error(`Command deadline exceeded (${timeoutMs} ms).`); kill(); }, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    const consume = (chunk, field) => {
      if (field === 'stdout') stdout += chunk.toString(); else stderr += chunk.toString();
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > maxOutputBytes) { failure = new Error('Command output budget exceeded.'); kill(); }
    };
    child.stdout.on('data', chunk => consume(chunk, 'stdout')); child.stderr.on('data', chunk => consume(chunk, 'stderr'));
    child.on('error', error => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(error); });
    child.on('close', (code, terminationSignal) => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer); signal?.removeEventListener('abort', abort);
      if (failure) reject(failure); else resolvePromise({ code, signal: terminationSignal, stdout, stderr });
    });
  });
}

async function evaluateWithToolkit({ configPath, batchId, outputRoot, vision, signal, timeoutMs }) {
  const experiment = await runCommand(process.execPath, [join(toolkitRoot, 'scripts/experiment.mjs'), '--config', configPath, '--all', '--batch', batchId, ...(vision ? ['--vision'] : ['--no-vision'])], { cwd: dirname(configPath), timeoutMs, signal });
  writeJson(join(outputRoot, `${batchId}.execution.json`), experiment);
  // Rejected fidelity is a legitimate result, not a reason to skip verification.
  const verification = await runCommand(process.execPath, [join(toolkitRoot, 'scripts/verify.mjs'), '--config', configPath, '--batch', batchId], { cwd: dirname(configPath), timeoutMs, signal });
  writeJson(join(outputRoot, `${batchId}.verification.json`), verification);
  const acceptancePath = join(outputRoot, 'batches', batchId, 'verification.json');
  const acceptance = existsSync(acceptancePath) ? readJson(acceptancePath) : { accepted: false, acceptanceStatus: 'unverified', reasons: ['Verifier produced no acceptance record.'] };
  return { runs: loadRunRecords(outputRoot).filter(run => run.batchId === batchId), acceptance, experimentExitCode: experiment.code, verificationExitCode: verification.code };
}

async function requestProposal({ provider, candidateRoot, recordDir, previous, signal, timeoutMs }) {
  if (!provider?.command || !Array.isArray(provider.args || [])) throw new Error('research.provider needs command and an argument array.');
  const responsePath = join(recordDir, 'provider-response.json'); const promptPath = join(recordDir, 'provider-request.json');
  const prompt = {
    protocol: 'native-ui-research-proposal-v1', objective: 'Propose exactly one concrete visual hypothesis improving the native-to-HTML mismatch while preserving every required state.',
    candidateRoot, responsePath, previous,
    instructions: ['Read the candidate files and evaluation results. Do not modify any file. Return a JSON proposal in stdout or write only responsePath.', 'Never edit native references, metadata, fixtures, evaluator, acceptance policy, config, or state inventory.', 'Return {hypothesis, changedIds:[coverage IDs], changes:[{path,content} or {path,delete:true}]}. Paths are relative to candidateRoot; content replaces the whole UTF-8 file.'],
  };
  writeJson(promptPath, prompt);
  const result = await runCommand(provider.command, (provider.args || []).map(value => value.replaceAll('{request}', promptPath).replaceAll('{response}', responsePath)), { cwd: recordDir, timeoutMs, signal, env: { NATIVE_UI_RESEARCH_REQUEST: promptPath, NATIVE_UI_RESEARCH_RESPONSE: responsePath } });
  writeJson(join(recordDir, 'provider-execution.json'), result);
  if (result.code !== 0) throw new Error(`Candidate provider exited ${result.code}. See provider-execution.json.`);
  return existsSync(responsePath) ? readJson(responsePath) : JSON.parse(result.stdout);
}

function prepareEvaluationConfig({ config, originalRoot, candidateRoot, outputRoot }) {
  const copy = structuredClone(config); copy.outputDir = outputRoot;
  // Keep path meanings when the original config used absolute native evidence paths.
  for (const state of copy.states || []) {
    for (const key of ['image', 'metadata']) if (state.reference?.[key] && isAbsolute(state.reference[key])) state.reference[key] = relative(originalRoot, state.reference[key]);
    for (const anchor of state.nativeSource || []) if (isAbsolute(anchor.file)) anchor.file = relative(originalRoot, anchor.file);
  }
  if (copy.coverage?.inventory && isAbsolute(copy.coverage.inventory)) copy.coverage.inventory = relative(originalRoot, copy.coverage.inventory);
  const path = join(candidateRoot, 'ui-research.config.json'); writeJson(path, copy); return path;
}

export async function runResearch({ configPath, profile, proposals = [], providerEnabled = false, vision = false, session, resume = false, promote = false, signal, evaluate = evaluateWithToolkit, onProgress = () => {} } = {}) {
  configPath = resolve(configPath || 'ui-research.config.json'); const { config, projectRoot } = loadConfig(configPath, { profile }); const policy = config.research || {};
  const scopeErrors = scopeIssues(config); if (scopeErrors.length) throw new Error(scopeErrors.join('\n'));
  const implementationRoots = policy.implementationRoots || ['web'];
  if (!implementationRoots.length || implementationRoots.some(path => !path || path === '.' || isAbsolute(path) || path.split(/[\\/]/).includes('..') || FORBIDDEN.test(path))) throw new Error('research.implementationRoots must name safe implementation directories, excluding evaluator/reference/configuration paths.');
  for (const root of implementationRoots) safePath(projectRoot, root);
  const protectedPaths = [relative(projectRoot, configPath), ...sourceFiles(config, projectRoot).map(path => relative(projectRoot, path))];
  if (/^[a-z]+:/i.test(config.target?.baseUrl || '')) throw new Error('Research isolation requires a project-local HTML target. Export/build the web target to local files before running the controller; shared live servers cannot provide isolated candidates.');
  if (!(config.states || []).length) throw new Error('Research needs declared native comparison states; complete discovery first.');
  const maxIterations = policy.maxIterations ?? 5; const maxMinutes = policy.maxMinutes ?? 15; const maxNonImproving = policy.maxNonImproving ?? 2;
  if (![maxIterations, maxMinutes, maxNonImproving].every(value => Number.isFinite(value) && value > 0) || !Number.isInteger(maxIterations) || !Number.isInteger(maxNonImproving)) throw new Error('Research budgets must be positive; iteration and non-improvement budgets must be integers.');
  const outputRoot = resolve(projectRoot, config.outputDir || 'runs');
  const sessionId = session || `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  if (!/^[A-Za-z0-9._-]+$/.test(sessionId) || sessionId === '.' || sessionId === '..') throw new Error('Invalid research session ID.');
  const sessionRoot = join(outputRoot, 'research', sessionId); const checkpointPath = join(sessionRoot, 'checkpoint.json');
  if (existsSync(checkpointPath) && !resume) throw new Error('Session already exists; choose --resume to continue it.');
  if (resume && !existsSync(checkpointPath)) throw new Error('No checkpoint exists for the requested session.');
  mkdirSync(sessionRoot, { recursive: true });
  const initialFiles = fileMap(projectRoot, [outputRoot, sessionRoot]);
  const protectedInputs = frozenInputs(configPath, config, projectRoot, sessionRoot);
  const save = checkpoint => writeJson(checkpointPath, checkpoint);
  let checkpoint = resume ? readJson(checkpointPath) : {
    schemaVersion: 1, sessionId, status: 'initializing', configPath, profile: profile || null, startedAt: new Date().toISOString(), elapsedMs: 0,
    inputFingerprint: hashMap(protectedInputs), protectedInputs, initialFiles, initialFingerprint: hashMap(initialFiles),
    implementationRoots, iterations: [], nextIteration: 0, nonImproving: 0, providerEnabled, vision, baseline: null, best: null, promotion: null,
  };
  if (resume && checkpoint.status === 'promoted') throw new Error('A promoted session is complete; start a new research session.');
  if (checkpoint.inputFingerprint !== hashMap(protectedInputs) || checkpoint.initialFingerprint !== hashMap(initialFiles)) throw new Error('Checkpoint inputs changed; do not resume across implementation, evaluator, reference, or scope changes.');
  const assertSession = () => {
    assertFrozen(checkpoint.protectedInputs);
    if (hashMap(frozenInputs(configPath, config, projectRoot, sessionRoot)) !== checkpoint.inputFingerprint) throw new Error('Evaluation inputs were added or removed during research.');
    if (hashMap(fileMap(projectRoot, [outputRoot, sessionRoot])) !== checkpoint.initialFingerprint) throw new Error('Original project changed during isolated research; preserve concurrent work and start a new session.');
  };
  const started = Date.now(); const availableMs = maxMinutes * 60_000 - checkpoint.elapsedMs;
  const controller = new AbortController(); const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), Math.max(1, availableMs));
  const remaining = () => Math.max(1, Math.min(policy.commandTimeoutMs || 120_000, availableMs - (Date.now() - started)));
  const evaluateCandidate = async (candidateRoot, id) => {
    const runRoot = join(sessionRoot, 'evaluations', id); const candidateConfig = prepareEvaluationConfig({ config, originalRoot: projectRoot, candidateRoot, outputRoot: runRoot });
    const result = await evaluate({ configPath: candidateConfig, batchId: `${sessionId}-${id}`, outputRoot: runRoot, candidateRoot, vision, signal: controller.signal, timeoutMs: remaining() });
    writeJson(join(sessionRoot, 'evaluations', `${id}.json`), result); return { ...result, candidateRoot, evaluationPath: join(sessionRoot, 'evaluations', `${id}.json`) };
  };
  try {
    assertSession();
    if (!checkpoint.baseline) {
      const baselineId = `baseline-${randomUUID().slice(0, 8)}`;
      const root = mirrorPath(sessionRoot, baselineId, projectRoot); copyProject(projectRoot, root, { outputRoot, sessionRoot, extraFiles: sourceFiles(config, projectRoot) });
      onProgress({ phase: 'baseline', sessionId });
      checkpoint.pending = { id: baselineId, phase: 'baseline', candidateRoot: root }; save(checkpoint);
      checkpoint.baseline = await evaluateCandidate(root, baselineId); checkpoint.best = checkpoint.baseline; checkpoint.pending = null; checkpoint.status = 'running'; save(checkpoint);
    }
    while (checkpoint.nextIteration < maxIterations && checkpoint.nonImproving < maxNonImproving) {
      if (controller.signal.aborted) { checkpoint.status = signal?.aborted ? 'cancelled' : 'budget-exhausted'; break; }
      assertSession();
      const index = checkpoint.nextIteration; const id = `candidate-${String(index + 1).padStart(3, '0')}-${randomUUID().slice(0, 8)}`; const recordDir = join(sessionRoot, 'iterations', id); mkdirSync(recordDir, { recursive: true });
      let proposal = proposals[index];
      if (!proposal && !providerEnabled) { checkpoint.status = 'awaiting-proposal'; break; }
      const priorities = prioritizeMismatches({ config, runs: checkpoint.best.runs });
      writeJson(join(recordDir, 'priorities.json'), priorities); checkpoint.priorities = priorities;
      if (!proposal && !priorities.queue.length) { checkpoint.status = checkpoint.best.acceptance?.accepted ? 'accepted' : 'awaiting-evidence'; save(checkpoint); break; }
      checkpoint.pending = { id, index, phase: 'proposal', recordDir }; save(checkpoint);
      const beforeProvider = fileMap(checkpoint.best.candidateRoot);
      if (!proposal) proposal = await requestProposal({ provider: policy.provider, candidateRoot: checkpoint.best.candidateRoot, recordDir, previous: { acceptance: checkpoint.best.acceptance, runs: checkpoint.best.runs, priorities }, signal: controller.signal, timeoutMs: remaining() });
      assertSession();
      if (hashMap(beforeProvider) !== hashMap(fileMap(checkpoint.best.candidateRoot))) throw new Error('Provider modified the read-only candidate snapshot. Use proposal JSON instead of direct edits.');
      writeJson(join(recordDir, 'proposal.json'), proposal);
      const root = mirrorPath(sessionRoot, id, projectRoot); const record = { id, index, hypothesis: proposal.hypothesis || null, startedAt: new Date().toISOString(), decision: null, affectedStateIds: affectedStates(config, proposal.changedIds || proposal.changes?.map(change => change.path) || []), evaluatedStateIds: scopedStates(config,{projectRoot}).map(state => state.id) };
      try {
        copyProject(checkpoint.best.candidateRoot, root, { extraFiles: sourceFiles(readJson(join(checkpoint.best.candidateRoot, 'ui-research.config.json')), checkpoint.best.candidateRoot) });
        const patch = applyProposal({ proposal, candidateRoot: root, implementationRoots, protectedPaths }); writeJson(join(recordDir, 'patch.json'), patch);
        record.patchFingerprint = digest(stableJson(patch)); record.inputFingerprint = checkpoint.inputFingerprint;
        checkpoint.pending = { id, index, phase: 'evaluation', recordDir, candidateRoot: root }; save(checkpoint);
        onProgress({ phase: 'candidate', sessionId, index: index + 1, hypothesis: proposal.hypothesis });
        const candidate = await evaluateCandidate(root, id);
        assertSession();
        record.candidateFingerprint = candidate.runs?.[0]?.candidateFingerprint || hashMap(fileMap(root)); record.evaluationPath = candidate.evaluationPath;
        const decision = compareCandidate({ baseline: checkpoint.baseline, best: checkpoint.best, candidate, requiredStateIds: scopedStates(config,{projectRoot}).filter(state => state.required !== false && !state.exclusion).map(state => state.id), minImprovement: policy.minImprovement ?? 0.001, maxRegression: policy.maxRegression ?? 0 });
        record.decision = decision.keep ? 'keep' : 'revert'; record.reasons = decision.reasons; record.averageImprovement = decision.averageImprovement; record.accepted = decision.accepted;
        if (decision.keep) { checkpoint.best = candidate; checkpoint.nonImproving = 0; } else checkpoint.nonImproving++;
      } catch (error) {
        if (controller.signal.aborted) throw error;
        assertSession(); record.decision = 'revert'; record.reasons = [error.message]; checkpoint.nonImproving++;
      }
      record.finishedAt = new Date().toISOString(); writeJson(join(recordDir, 'decision.json'), record); checkpoint.iterations.push(record); checkpoint.nextIteration++; checkpoint.pending = null; save(checkpoint);
    }
    if (checkpoint.status === 'running') checkpoint.status = checkpoint.nonImproving >= maxNonImproving ? 'no-improvement' : 'budget-exhausted';
    if (promote && !['cancelled', 'error'].includes(checkpoint.status) && checkpoint.best.evaluationPath !== checkpoint.baseline.evaluationPath) {
      if (checkpoint.best.acceptance?.accepted !== true || checkpoint.best.acceptance?.acceptanceStatus !== 'accepted') checkpoint.promotion = { status: 'blocked', reason: 'The best candidate does not have complete native acceptance in one batch.' };
      else {
        assertSession();
        if (hashMap(fileMap(projectRoot, [outputRoot, sessionRoot])) !== checkpoint.initialFingerprint) throw new Error('Original implementation changed; promotion would overwrite concurrent work.');
        const currentFiles = fileMap(checkpoint.best.candidateRoot);
        const paths = new Set([...Object.keys(checkpoint.initialFiles), ...Object.keys(currentFiles)]);
        const changes = [...paths].filter(path => implementationRoots.some(root => path === root || path.startsWith(`${root}/`)) && checkpoint.initialFiles[path] !== currentFiles[path]).map(path => ({ path, ...(currentFiles[path] ? { content: readFileSync(safePath(checkpoint.best.candidateRoot, path), 'utf8') } : { delete: true }) }));
        if (changes.length) {
          const patch = applyProposal({ proposal: { hypothesis: 'Promote the fully accepted isolated candidate.', changes }, candidateRoot: projectRoot, implementationRoots, protectedPaths });
          writeJson(join(sessionRoot, 'promotion-patch.json'), patch);
        }
        checkpoint.promotion = { status: 'promoted', candidateFingerprint: checkpoint.best.runs[0]?.candidateFingerprint, batchId: checkpoint.best.acceptance.batchId || checkpoint.best.runs[0]?.batchId, files: changes.map(change => change.path), createdAt: new Date().toISOString() }; checkpoint.status = 'promoted';
      }
    }
  } catch (error) {
    checkpoint.status = controller.signal.aborted ? signal?.aborted ? 'cancelled' : 'budget-exhausted' : 'error'; checkpoint.error = error.message;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort); checkpoint.elapsedMs += Date.now() - started; checkpoint.updatedAt = new Date().toISOString(); save(checkpoint);
  }
  return { ...checkpoint, checkpointPath };
}

if (isMain(import.meta.url)) {
  const cancellation = new AbortController(); const cancel = () => cancellation.abort(); process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const options = args(); const proposals = options.proposals ? readJson(resolve(options.proposals)) : options.proposal ? [readJson(resolve(options.proposal))] : [];
    if (!Array.isArray(proposals)) throw new Error('--proposals must contain an array of proposal objects.');
    const result = await runResearch({ configPath: options.config, profile: options.profile, proposals, providerEnabled: options.provider === true, vision: options.vision === true, session: options.session, resume: options.resume === true, promote: options.promote === true, signal: cancellation.signal, onProgress: value => console.log(JSON.stringify(value)) });
    console.log(JSON.stringify({ sessionId: result.sessionId, status: result.status, iterations: result.iterations.length, promotion: result.promotion, checkpointPath: result.checkpointPath, error: result.error || null }, null, 2));
    if (['error', 'cancelled'].includes(result.status) || result.promotion?.status === 'blocked') process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
}
