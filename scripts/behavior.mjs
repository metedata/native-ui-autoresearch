/** Bounded paired click/fill journeys. This records behavior, not native motion fidelity. */
import { readFileSync, mkdirSync, realpathSync, lstatSync } from 'node:fs';
import { resolve, dirname, join, relative, isAbsolute } from 'node:path';
import { PNG } from 'pngjs';
import { fingerprint, hashFile, within, writeJson } from './core.mjs';
import { assertExpected, locate, flattenElements, matchesLocator } from './native/protocol.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const keys = (object, allowed) => {
  if (!object || typeof object !== 'object' || Array.isArray(object) || Object.keys(object).some(key => !allowed.includes(key))) throw new Error('Unsupported behavior contract fields');
};
const nativeMappings = { label: ['text'], value: ['value', 'text'], enabled: ['disabled'], selected: ['checked'], hittable: ['visible'], exists: ['visible'] };
function validateLocator(locator) {
  keys(locator, ['identifier', 'role', 'label', 'ancestor']);
  for (const key of ['identifier', 'role', 'label']) if (locator[key] !== undefined && (typeof locator[key] !== 'string' || !locator[key])) throw new Error('Invalid native outcome locator');
  if (locator.ancestor) validateLocator(locator.ancestor);
  matchesLocator({ ancestors: [] }, locator);
}
function contract(state) {
  const behavior = state.behavior;
  keys(behavior, ['nativeReplay', 'steps']); keys(behavior.nativeReplay, ['path', 'sha256']);
  if (typeof behavior.nativeReplay.path !== 'string' || !/^[a-f0-9]{64}$/.test(behavior.nativeReplay.sha256 || '')) throw new Error('Behavior needs a hashed native replay result');
  if (!Array.isArray(behavior.steps) || !behavior.steps.length) throw new Error('Behavior needs every native journey step');
  const ids = new Set();
  for (const step of behavior.steps) {
    keys(step, ['nativeStepId', 'actions', 'assertions']);
    if (typeof step.nativeStepId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(step.nativeStepId) || ids.has(step.nativeStepId)) throw new Error('Behavior step IDs must be unique safe names');
    ids.add(step.nativeStepId);
    if (!Array.isArray(step.actions) || !Array.isArray(step.assertions) || !step.assertions.length) throw new Error('Every behavior step needs actions and paired outcome assertions');
    for (const action of step.actions) {
      keys(action, ['type', 'selector', 'value']);
      if (!['click', 'fill'].includes(action.type) || typeof action.selector !== 'string' || !action.selector || (action.type === 'fill' && typeof action.value !== 'string') || (action.type === 'click' && action.value !== undefined)) throw new Error('Behavior supports explicit click and fill actions only');
    }
    for (const assertion of step.assertions) {
      keys(assertion, ['selector', 'expected', 'native']); keys(assertion.native, ['locator', 'property']);
      const expected = assertion.expected;
      if (typeof assertion.selector !== 'string' || !assertion.selector || !expected || typeof expected !== 'object' || Array.isArray(expected) || Object.keys(expected).length !== 1) throw new Error('Paired assertions need one browser outcome property');
      const [property, value] = Object.entries(expected)[0];
      if (!nativeMappings[assertion.native.property]?.includes(property) || (['text', 'value'].includes(property) ? typeof value !== 'string' : typeof value !== 'boolean')) throw new Error('Unsupported native-to-browser outcome mapping');
      // Exercise the same locator parser as native assertions, including ancestors.
      validateLocator(assertion.native.locator);
    }
  }
  return behavior;
}
function nativeFile(projectRoot, value, base, originRoot) {
  if (typeof value !== 'string' || !value) throw new Error('Native replay attachment path missing');
  let path = isAbsolute(value) && within(originRoot, value) ? resolve(projectRoot, relative(originRoot, value)) : resolve(base, value);
  if (!within(projectRoot, path) || !within(realpathSync(projectRoot), realpathSync(path)) || !lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) throw new Error('Behavior inputs must be project-local regular files');
  return path;
}
function nativeValue(observation, assertion) {
  const { locator, property } = assertion.native;
  let value;
  if (property === 'exists') {
    const found = flattenElements(observation.elements).filter(element => matchesLocator(element, locator));
    if (found.length > 1) throw new Error('Ambiguous native outcome locator');
    value = found.length === 1;
  } else {
    const element = locate(observation, locator);
    if (!Object.hasOwn(element, property)) throw new Error(`Native observation lacks ${property}`);
    value = element[property];
  }
  return property === 'enabled' ? !value : value;
}
function verifyNative({ state, projectRoot, referenceMetadata, originRoot = projectRoot, identityRequired = true }) {
  const behavior = contract(state), inputs = new Map();
  const file = (value, base = projectRoot) => {
    const path = nativeFile(projectRoot, value, base, originRoot);
    inputs.set(relative(projectRoot, path), { path: relative(projectRoot, path), sha256: hashFile(path) }); return path;
  };
  const resultPath = file(behavior.nativeReplay.path), root = dirname(resultPath), result = read(resultPath);
  if (hashFile(resultPath) !== behavior.nativeReplay.sha256) throw new Error('Native replay result changed');
  const journeyPath = file('journey.json', root), journey = read(journeyPath), journeyHash = hashFile(journeyPath);
  const tracePath = file('trace.jsonl', root), trace = readFileSync(tracePath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  if (result.executionStatus !== 'complete' || result.journey !== journey.id || fingerprint(trace) !== fingerprint(result.trace)) throw new Error('Native replay is incomplete or trace differs');
  if (!Array.isArray(journey.steps) || fingerprint(journey.steps.map(step => step.id)) !== fingerprint(behavior.steps.map(step => step.nativeStepId))) throw new Error('Behavior mapping must cover the entire native journey in order');
  if (state.journeyId !== journey.id) throw new Error('State journeyId differs from native replay');
  if (!journey.steps.some(step => step.actions?.length)) throw new Error('A still pose is not an interaction journey');
  if (!Array.isArray(result.captures) || result.captures.length !== journey.steps.length) throw new Error('Native journey requires a captured destination for every step');
  if (trace.some(event => !['action', 'capture'].includes(event.type))) throw new Error('Native behavior trace contains failure or unsupported events');
  const expectedTrace = journey.steps.flatMap(step => [...(step.actions || []).map(() => ({ type: 'action', step: step.id })), { type: 'capture', step: step.id }]);
  if (fingerprint(trace.map(({ type, step }) => ({ type, step }))) !== fingerprint(expectedTrace)) throw new Error('Native trace order differs from journey');
  let matchesReference = false;
  const steps = [];
  for (const [index, step] of journey.steps.entries()) {
    const mapping = behavior.steps[index];
    const manifestPath = file(`${step.id}/native-manifest.json`, root), manifest = read(manifestPath);
    const before = read(file(`${step.id}/before.json`, root)), observed = read(file(`${step.id}/observed.json`, root));
    if (fingerprint(result.captures[index]) !== fingerprint(manifest) || manifest.journey?.id !== journey.id || manifest.journey?.step !== step.id || manifest.journey?.sha256 !== fingerprintJSON(journey)) throw new Error('Native step manifest does not match its replay');
    if (manifest.journey.path && file(manifest.journey.path, dirname(manifestPath)) !== journeyPath) throw new Error('Native manifest points to another journey');
    if (manifest.provenance?.origin !== 'native' || /browser|playwright|web|demo/i.test(manifest.provenance?.adapter || '') || !manifest.provenance?.adapter) throw new Error('Behavior requires actual native capture provenance');
    if (fingerprint(manifest.expected) !== fingerprint(step.expected)) throw new Error('Native expected outcome changed');
    if (fingerprint(observed) !== fingerprint(manifest.observation)) throw new Error('Native destination observation differs from captured manifest');
    assertExpected(observed, step.expected); assertExpected(manifest.observation, step.expected);
    const capture = manifest.capture;
    if (!capture || capture.originalResolution !== true || capture.stabilization?.stable !== true || !/^[a-f0-9]{64}$/.test(capture.sha256 || '')) throw new Error('Native destination lacks original stable capture evidence');
    const imagePath = file(capture.path, dirname(manifestPath));
    if (hashFile(imagePath) !== capture.sha256) throw new Error('Native destination screenshot changed');
    const image = PNG.sync.read(readFileSync(imagePath));
    if ((capture.pixelWidth != null && capture.pixelWidth !== image.width) || (capture.pixelHeight != null && capture.pixelHeight !== image.height)) throw new Error('Native screenshot geometry differs from manifest');
    const nativeActions = step.actions || [], actionTrace = trace.filter(event => event.type === 'action' && event.step === step.id);
    if (nativeActions.length !== mapping.actions.length || actionTrace.length !== nativeActions.length) throw new Error('Browser and traced native action counts differ');
    for (let actionIndex = 0; actionIndex < nativeActions.length; actionIndex++) {
      const action = nativeActions[actionIndex], event = actionTrace[actionIndex], web = mapping.actions[actionIndex];
      if (fingerprint(event.action) !== fingerprint(action) || event.result !== 'performed' || !event.sourceObservation || !event.resultObservation || (actionIndex === 0 && event.sourceObservation !== before.id) || (actionIndex > 0 && event.sourceObservation !== actionTrace[actionIndex - 1].resultObservation)) throw new Error('Native action trace is missing or discontinuous');
      if (web.type === 'click' ? !['click', 'tap'].includes(action.type) : action.type !== 'type' || (action.text ?? action.value) !== web.value) throw new Error('Browser action does not map to native action and input');
    }
    const captureTrace = trace.filter(event => event.type === 'capture' && event.step === step.id);
    if (captureTrace.length !== 1 || captureTrace[0].sha256 !== capture.sha256 || captureTrace[0].result !== 'captured') throw new Error('Native destination capture is not in the trace');
    const fixture = manifest.fixture ?? manifest.environment?.fixture, fixtureId = typeof fixture === 'string' ? fixture : fixture?.id;
    const nativeBuild = capture.nativeBuild ?? manifest.nativeBuild ?? manifest.environment?.nativeBuild;
    if (identityRequired) {
      if (!referenceMetadata?.nativeBuild || nativeBuild !== referenceMetadata.nativeBuild || !referenceMetadata.fixture || fixtureId !== referenceMetadata.fixture) throw new Error('Behavior native build or fixture differs from the run reference');
      const fixtureHash = manifest.fixtureHash ?? manifest.environment?.fixtureHash ?? (fixture && typeof fixture === 'object' ? fingerprint(fixture) : null);
      if (referenceMetadata.fixtureHash && fixtureHash !== referenceMetadata.fixtureHash) throw new Error('Native behavior fixture payload differs from reference');
      const sourceHashes = manifest.sourceHashes ?? manifest.provenance?.sourceHashes ?? manifest.environment?.sourceHashes ?? {};
      for (const [source, hash] of Object.entries(referenceMetadata.sourceHashes || {})) if (sourceHashes[source] !== hash) throw new Error('Native behavior source/build mapping differs from reference');
      if (manifest.stateId === state.id && [referenceMetadata.imageSha256, referenceMetadata.capture?.contextSha256].includes(capture.sha256)) matchesReference = true;
    }
    const outcomes = mapping.assertions.map(assertion => {
      const actual = nativeValue(manifest.observation, assertion), expected = Object.values(assertion.expected)[0];
      if (actual !== expected) throw new Error(`Native mapped outcome differs: ${assertion.selector}`);
      return { native: assertion.native, expected, actual };
    });
    steps.push({ id: step.id, nativeBuild, fixture: fixtureId, outcomes, image: relative(projectRoot, imagePath), imageSha256: capture.sha256 });
  }
  if (identityRequired && !matchesReference) throw new Error('Native replay does not contain this run reference capture');
  if (trace.length !== journey.steps.reduce((sum, step) => sum + (step.actions?.length || 0) + 1, 0)) throw new Error('Native trace has unmapped actions or captures');
  return { journeyId: journey.id, journeySha256: journeyHash, inputs: [...inputs.values()].sort((a, b) => a.path.localeCompare(b.path)), steps };
}
// replayJourney hashes the serialized journey, separately from the on-disk JSON file.
import { createHash } from 'node:crypto';
const fingerprintJSON = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Project-relative original files to archive and fingerprint with evaluation inputs. */
export function listBehaviorInputs({ state, projectRoot }) {
  if (!state.behavior) return [];
  return verifyNative({ state, projectRoot, identityRequired: false }).inputs.map(input => input.path);
}
async function domObservation(page, selectors) {
  const result = {};
  for (const selector of new Set(selectors)) {
    const locator = page.locator(selector), count = await locator.count();
    result[selector] = count === 1 ? { count, ...await locator.evaluate(el => ({ text: el.textContent?.trim() || '', value: el.value, disabled: !!el.disabled, checked: !!el.checked })), visible: await locator.isVisible() } : { count, visible: false };
  }
  return result;
}
function assertBrowser(actual, specs) {
  for (const spec of specs) {
    const value = actual[spec.selector], [property, expected] = Object.entries(spec.expected)[0];
    if (!value || (expected !== false || property !== 'visible' ? value.count !== 1 : value.count > 1) || value[property] !== expected) throw new Error(`Browser outcome differs: ${spec.selector} ${property}`);
  }
}
async function settle(page) { await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); }); }

export async function recordBehavior({ page, state, projectRoot, outputDir, referenceMetadata, timeout = 5000 }) {
  const native = verifyNative({ state, projectRoot, referenceMetadata });
  const directory = join(outputDir, 'behavior'); mkdirSync(directory, { recursive: true });
  const steps = [];
  const image = async name => {
    const path = join(directory, name); await page.screenshot({ path, animations: 'disabled', caret: 'hide', scale: 'device' });
    return { path: relative(outputDir, path), sha256: hashFile(path) };
  };
  for (const step of state.behavior.steps) {
    const selectors = [...step.actions.map(action => action.selector), ...step.assertions.map(assertion => assertion.selector)];
    await settle(page); const before = await domObservation(page, selectors), beforeImage = await image(`${step.nativeStepId}-before.png`), actions = [];
    for (const action of step.actions) {
      const locator = page.locator(action.selector);
      if (await locator.count() !== 1 || !await locator.isVisible() || !await locator.isEnabled()) throw new Error('Browser behavior action target is absent, ambiguous or disabled');
      const from = await domObservation(page, [action.selector]);
      if (action.type === 'click') await locator.click(); else await locator.fill(action.value);
      await settle(page); actions.push({ action, before: from, after: await domObservation(page, [action.selector]) });
    }
    let after, failure; const deadline = Date.now() + timeout;
    do {
      after = await domObservation(page, selectors);
      try { assertBrowser(after, step.assertions); failure = null; break; } catch (error) { failure = error; await new Promise(resolve => setTimeout(resolve, 50)); }
    } while (Date.now() < deadline);
    if (failure) throw failure;
    steps.push({ nativeStepId: step.nativeStepId, before, beforeImage, actions, after, afterImage: await image(`${step.nativeStepId}-after.png`) });
  }
  const report = { schemaVersion: 1, kind: 'paired-behavior-observation', contractFingerprint: fingerprint(state.behavior), nativeOriginRoot: projectRoot, native, steps };
  const path = join(directory, 'result.json'); writeJson(path, report, { exclusive: true });
  return { path: relative(outputDir, path), sha256: hashFile(path) };
}

/** Recompute outcomes from immutable raw observations and hash-checked attachments. */
export function inspectBehavior({ config, state, run, projectRoot, referenceMetadata, runDir }) {
  try {
    const behavior = contract(state), attachment = run.capture?.behavior;
    if (!attachment?.path || !/^[a-f0-9]{64}$/.test(attachment.sha256 || '')) throw new Error('No browser behavior observation was recorded');
    const directory = runDir || (run.runPath ? dirname(run.runPath) : resolve(projectRoot, config.outputDir || 'runs', run.reportKey || run.id));
    const artifact = value => {
      if (typeof value !== 'string' || isAbsolute(value)) throw new Error('Behavior artifacts must be run-relative');
      const path = resolve(directory, value);
      if (!within(directory, path) || !within(realpathSync(directory), realpathSync(path)) || !lstatSync(path).isFile()) throw new Error('Behavior artifact escapes run');
      return path;
    };
    const path = artifact(attachment.path);
    if (hashFile(path) !== attachment.sha256) throw new Error('Browser behavior report changed');
    const report = read(path);
    if (report.schemaVersion !== 1 || report.kind !== 'paired-behavior-observation' || report.contractFingerprint !== fingerprint(behavior)) throw new Error('Browser behavior contract differs from evaluated state');
    const native = verifyNative({ state, projectRoot, referenceMetadata, originRoot: report.nativeOriginRoot });
    if (fingerprint(native) !== fingerprint(report.native)) throw new Error('Native behavior inputs or observations changed');
    if (fingerprint(report.steps?.map(step => step.nativeStepId)) !== fingerprint(behavior.steps.map(step => step.nativeStepId))) throw new Error('Browser behavior omitted journey steps');
    for (const [index, step] of report.steps.entries()) {
      const declared = behavior.steps[index];
      if (fingerprint(step.actions?.map(event => event.action)) !== fingerprint(declared.actions)) throw new Error('Browser action records differ from mapped native actions');
      for (const event of step.actions) {
        const before = event.before?.[event.action.selector];
        if (!before || before.count !== 1 || before.visible !== true || before.disabled !== false) throw new Error('Browser action had no enabled visible target');
        if (event.action.type === 'fill' && event.after?.[event.action.selector]?.value !== event.action.value) throw new Error('Browser fill outcome differs from requested native input');
      }
      assertBrowser(step.after, declared.assertions);
      for (const screenshot of [step.beforeImage, step.afterImage]) {
        if (!screenshot?.path || hashFile(artifact(screenshot.path)) !== screenshot.sha256) throw new Error('Browser behavior screenshot changed');
        PNG.sync.read(readFileSync(artifact(screenshot.path)));
      }
    }
    return { valid: true, verificationKind: 'paired-behavior', journeyId: native.journeyId, stepIds: native.steps.map(step => step.id), reasons: [] };
  } catch (error) { return { valid: false, verificationKind: 'paired-behavior', reasons: [error.message] }; }
}
