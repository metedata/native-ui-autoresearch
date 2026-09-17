import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { sha256, delay, writeJSON, requireCapability, assertExpected, validateAction } from './protocol.mjs';
import { assertSchema } from '../schema.mjs';

export function validateJourney(journey) {
  assertSchema('schemas/journey.schema.json', journey);
  if (journey.schemaVersion !== 1 || !journey.id || !journey.platform || !journey.environment || !Array.isArray(journey.steps)) throw new Error('Journey requires schemaVersion 1, id, platform, environment and steps');
  if (!['macos', 'ios', 'ipados'].includes(journey.platform)) throw new Error('Unsupported journey platform');
  if (!journey.environment.bundleId || !journey.environment.mode) throw new Error('Environment requires bundleId and source-assisted/binary-only mode');
  if (!['source-assisted', 'binary-only'].includes(journey.environment.mode)) throw new Error('Unknown environment mode');
  if (journey.reset && !journey.environment.disposable) throw new Error('Automatic reset requires disposable app data');
  for (const step of journey.steps) {
    if (!step.id || !step.expected || (!step.expected.state && !step.expected.present?.length)) throw new Error('Each step requires id and observable expected state');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(step.id)) throw new Error('Step ID must be a safe file name');
  }
  if (new Set(journey.steps.map(step => step.id)).size !== journey.steps.length) throw new Error('Step IDs must be unique');
  return journey;
}

export async function waitForExpected(operator, expected, { timeout = 10000, interval = 100 } = {}) {
  const start = Date.now(); let latest;
  do {
    latest = await operator.observe();
    try { assertExpected(latest, expected); return latest; } catch (error) { if (Date.now() - start >= timeout) throw error; }
    await delay(interval);
  } while (Date.now() - start <= timeout);
  throw new Error('Expected state timeout');
}

export async function stableCapture(operator, outputDir, policy = {}) {
  const { frames = 3, interval = 150, timeout = 5000, animationTime = null } = policy;
  if (!Number.isInteger(frames) || frames < 2 || frames > 20) throw new Error('Stable frames must be 2..20');
  const observations = []; let previous = null, stable = 0; const start = Date.now();
  if (animationTime != null) requireCapability(await operator.capabilities(), 'explicitTime');
  while (Date.now() - start < timeout) {
    const capture = await operator.capture({ output: path.join(outputDir, `frame-${observations.length}.png`), animationTime });
    if (!capture.path || capture.originalResolution !== true) throw new Error('Native capture must preserve original resolution');
    const bytes = await fs.readFile(capture.path); const hash = sha256(bytes);
    // Decode pixel hashes when an adapter supplies one (PNG encoders may change
    // metadata). A file hash is conservative: it can reject stability, never fake it.
    const comparisonHash = capture.pixelHash ?? hash;
    stable = comparisonHash === previous ? stable + 1 : 1; previous = comparisonHash;
    observations.push({ sha256: hash, pixelHash: capture.pixelHash ?? null, capturedAt: new Date().toISOString(), path: capture.path });
    if (stable >= frames) return { ...capture, sha256: hash, stabilization: { stable: true, frames, interval, elapsedMs: Date.now() - start, animationTime, observations } };
    await delay(interval);
  }
  throw new Error(`Native image did not stabilize within ${timeout} ms (${observations.length} captures); freeze animation or declare an explicit time sample`);
}

export async function replayJourney(operator, input, outputDir, { signal, allowedEffects = [], onEvent = () => {} } = {}) {
  const journey = validateJourney(input);
  await fs.mkdir(outputDir, { recursive: true });
  // One foreground owner per output session. Never run two native journeys in
  // parallel against the same operator/session directory.
  const sessionKey = operator.sessionKey ?? `${journey.platform}:${journey.environment.device ?? 'foreground'}`;
  const lockPath = path.join(os.tmpdir(), `native-ui-${sha256(sessionKey).slice(0, 24)}.lock`);
  const lock = await fs.open(lockPath, 'wx');
  const trace = [];
  const emit = async event => {
    const entry = { timestamp: new Date().toISOString(), ...event }; trace.push(entry);
    await fs.appendFile(path.join(outputDir, 'trace.jsonl'), JSON.stringify(entry) + '\n'); onEvent(entry);
  };
  try {
    const capabilities = await operator.capabilities();
    for (const capability of journey.requires ?? ['observe', 'capture']) requireCapability(capabilities, capability);
    await writeJSON(path.join(outputDir, 'journey.json'), journey);
    if (journey.reset) { requireCapability(capabilities, 'reset'); await operator.reset({ ...journey.reset, environment: journey.environment }); }
    const captures = [];
    for (const step of journey.steps) {
      if (signal?.aborted) throw new Error('Journey cancelled');
      let observation = await operator.observe();
      const stepDir = path.join(outputDir, step.id); await fs.mkdir(stepDir, { recursive: true });
      await writeJSON(path.join(stepDir, 'before.json'), observation);
      for (const inputAction of step.actions ?? []) {
        requireCapability(capabilities, inputAction.type === 'key' ? 'keyboard' : inputAction.type);
        const action = validateAction(inputAction, observation, { disposable: journey.environment.disposable, allowedEffects });
        await operator.act(action); const after = await operator.observe();
        await emit({ type: 'action', step: step.id, action: inputAction, sourceObservation: observation.id, resultObservation: after.id, result: 'performed' });
        observation = after;
      }
      observation = await waitForExpected(operator, step.expected, step.readiness);
      await writeJSON(path.join(stepDir, 'observed.json'), observation);
      if (step.capture !== false) {
        requireCapability(capabilities, 'originalResolution');
        const capture = await stableCapture(operator, stepDir, step.stabilization);
        const manifest = {
          schemaVersion: 1, kind: 'native-capture', authoritative: false,
          note: 'Capture evidence; must pass reference import validation before it becomes an authoritative comparison reference.',
          journey: { id: journey.id, sha256: sha256(JSON.stringify(journey)), step: step.id },
          stateId: step.state ?? step.id, nativeBuild: journey.environment.nativeBuild ?? null,
          fixture: journey.environment.fixture ?? null,
          environment: journey.environment, expected: step.expected,
          provenance: { origin: 'native', adapter: capture.adapter ?? capabilities.adapter, version: capture.version ?? capabilities.version ?? 'unknown' },
          observation, capture, capabilities, createdAt: new Date().toISOString()
        };
        await writeJSON(path.join(stepDir, 'native-manifest.json'), manifest); captures.push(manifest);
        await emit({ type: 'capture', step: step.id, sha256: capture.sha256, result: 'captured' });
      }
    }
    const result = { executionStatus: 'complete', acceptanceStatus: 'unevaluated', journey: journey.id, captures, trace };
    await writeJSON(path.join(outputDir, 'result.json'), result); return result;
  } catch (error) {
    await emit({ type: 'failure', message: error.message, code: error.code ?? null });
    throw error;
  } finally { await lock.close(); await fs.unlink(lockPath); }
}

export async function journeyFromTrace(records, { id, platform, environment }) {
  const steps = [];
  for (const record of records) {
    if (record.type !== 'interaction') continue;
    const action = record.action;
    if (action.locator?.index != null) throw new Error('Ephemeral AX indices are not portable locators');
    validateAction(action, record.before, { disposable: environment.disposable, allowedEffects: environment.allowedEffects ?? [] });
    if (!record.expected) throw new Error('Exploration interaction lacks expected outcome');
    if (!record.after?.id) throw new Error('Exploration interaction needs a resulting observation');
    assertExpected(record.after, record.expected);
    steps.push({ id: record.id, actions: [action], expected: record.expected, capture: record.capture ?? true });
  }
  return validateJourney({ schemaVersion: 1, id, platform, environment, steps, provenance: { kind: 'recorded-exploration', records: records.length } });
}
