import { existsSync, readFileSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, resolve, join, relative, basename } from 'node:path';
import { PNG } from 'pngjs';
import { loadConfig, hashFile, fingerprint, timestampId, writeJson, within } from '../core.mjs';
import { importReference, inspectReference } from '../evidence.mjs';
import { assertSchema } from '../schema.mjs';
import { flattenElements, locate } from './protocol.mjs';
import { stateWithinScope, scopeIssues } from '../scope.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const rectangle = value => value && ['x','y','width','height'].every(key => Number.isFinite(value[key])) && value.width > 0 && value.height > 0;
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
function colorSpace(value) {
  // Naming aliases for the same sRGB space; wide-gamut images need explicit color management.
  return /^(srgb|kCGColorSpaceSRGB)$/i.test(value || '') ? 'srgb' : value;
}
function paddingSides(value = 0) {
  const result = typeof value === 'number' ? { top: value, right: value, bottom: value, left: value } : { top: 0, right: 0, bottom: 0, left: 0, ...value };
  if (!Object.values(result).every(number => Number.isFinite(number) && number >= 0)) throw new Error('Capture padding must contain nonnegative finite points');
  return result;
}

/** Ingest an actual operator capture. Missing facts stay in an intake record, never a guessed reference. */
export async function recordNativeState({ configPath, manifestPath, intent = {}, imagePath, force = false } = {}) {
  const loaded = loadConfig(configPath), { config, projectRoot } = loaded;
  configPath = loaded.configPath; manifestPath = resolve(manifestPath);
  const manifest = json(manifestPath), capture = manifest.capture || {}, observation = manifest.observation || {};
  const id = intent.id || manifest.stateId;
  if (!/^[a-z0-9][a-z0-9._-]+$/.test(id || '')) throw new Error('Recording needs a safe state id');
  const prior = config.states.find(state => state.id === id);
  const family = intent.family || intent.surfaceId || prior?.family || id;
  const scope = scopeIssues(config, { allowMissingStates: true });
  if (scope.length) throw new Error(scope.join(' '));
  if (!stateWithinScope(config, { ...prior, ...intent, id, family })) throw new Error(`State ${id} is outside the confirmed reconstruction scope`);
  if (prior?.reference?.image && existsSync(resolve(projectRoot, prior.reference.image)) && !force) throw new Error('Reference already exists. Use force to archive and replace it.');
  if (manifest.kind !== 'native-capture' || manifest.provenance?.origin !== 'native' || /browser|playwright|web|demo-seed/i.test(manifest.provenance?.adapter || '')) throw new Error('Recording requires an actual native operator manifest; browser evidence cannot be relabeled');
  if (manifest.executionStatus && manifest.executionStatus !== 'complete') throw new Error('A failed native capture cannot become a reference');
  if (capture.originalResolution !== true) throw new Error('Recording requires original-resolution native pixels');
  if (manifest.stateId && manifest.stateId !== id) throw new Error(`Manifest identifies ${manifest.stateId}; cannot silently relabel it as ${id}`);
  const originalPath = imagePath ? resolve(imagePath) : capture.path ? resolve(dirname(manifestPath), capture.path) : null;
  if (!originalPath || !existsSync(originalPath)) throw new Error('Provide the original imagePath or a manifest capture.path that exists');
  const imageBytes = readFileSync(originalPath), image = PNG.sync.read(imageBytes), originalHash = hashFile(originalPath);
  if (capture.sha256 && capture.sha256 !== originalHash) throw new Error('Original native image differs from capture hash');
  if ((capture.pixelWidth != null && capture.pixelWidth !== image.width) || (capture.pixelHeight != null && capture.pixelHeight !== image.height)) throw new Error('Native image dimensions differ from capture manifest');

  const nativeEnvironment = manifest.nativeEnvironment || {}, declared = manifest.environment || {}, missing = [], unknowns = [];
  const choose = (field, observed, supplied) => {
    if (observed != null && supplied != null && observed !== supplied) throw new Error(`Intent ${field} conflicts with the recorded native capture`);
    return observed ?? supplied;
  };
  const fixtureRecord = manifest.fixture || declared.fixture;
  const fixture = choose('fixture', typeof fixtureRecord === 'string' ? fixtureRecord : fixtureRecord?.id, intent.fixture ?? prior?.fixture);
  const fixtureHash = manifest.fixtureHash || declared.fixtureHash || (fixtureRecord && typeof fixtureRecord === 'object' ? fingerprint(fixtureRecord) : intent.fixtureHash || prior?.fixtureHash);
  const environment = {
    platform: nativeEnvironment.platform || declared.platform || intent.platform,
    os: capture.os || nativeEnvironment.os || declared.os || intent.os,
    theme: choose('theme', declared.theme ?? capture.theme, intent.theme ?? prior?.theme),
    interaction: choose('interaction', declared.interaction ?? capture.interaction, intent.interaction ?? prior?.interaction ?? manifest.journey?.step ?? manifest.step),
    backdrop: choose('backdrop', declared.backdrop ?? capture.backdrop, intent.backdrop ?? prior?.backdrop),
    displayScale: capture.displayScale ?? nativeEnvironment.displayScale ?? intent.displayScale,
    locale: (capture.locale || nativeEnvironment.locale || declared.locale || intent.locale)?.replaceAll('_', '-'),
    colorSpace: colorSpace(capture.colorSpace || capture.capturePolicy?.colorSpace || nativeEnvironment.colorSpace || intent.colorSpace),
    accessibility: capture.accessibility || nativeEnvironment.accessibility || declared.accessibility || intent.accessibility
  };
  if (capture.active != null || observation.active != null) environment.focus = (capture.active ?? observation.active) ? 'active' : 'inactive';
  if (nativeEnvironment.device?.name) environment.device = nativeEnvironment.device.name;
  for (const [key, value] of Object.entries(environment)) if (value == null || value === '') missing.push(`environment.${key}`);
  if (!['macos','ios','ipados'].includes(environment.platform)) missing.push('environment.platform must identify macos, ios or ipados');
  if (environment.colorSpace && environment.colorSpace !== 'srgb') missing.push(`Native color space ${environment.colorSpace} needs a documented sRGB capture/conversion before browser comparison`);
  const nativeBuild = capture.nativeBuild || nativeEnvironment.nativeBuild || manifest.nativeBuild || declared.nativeBuild || intent.nativeBuild;
  const capturedAt = manifest.createdAt || capture.capturedAt || observation.timestamp || intent.capturedAt;
  if (!nonempty(nativeBuild)) missing.push('nativeBuild');
  if (!nonempty(fixture)) missing.push('fixture');
  if (!capturedAt || !Number.isFinite(Date.parse(capturedAt))) missing.push('capturedAt');
  if (!nonempty(manifest.provenance.adapter)) missing.push('provenance.adapter');
  if (!nonempty(manifest.provenance.version) || manifest.provenance.version === 'unknown') missing.push('provenance.version');
  if (!capture.stabilization || capture.stabilization.stable !== true) missing.push('capture.stabilization: stable native frames required');
  if (!manifest.expected && !manifest.readiness?.semanticAssertions) unknowns.push('No native readiness assertions were recorded; this is an observed still only.');
  if (!fixtureHash) unknowns.push('No controlled fixture payload/hash was recorded.');
  const sourceHashes = manifest.sourceHashes || manifest.provenance.sourceHashes || {};
  if (!Object.keys(sourceHashes).length) unknowns.push('No source-to-build mapping was captured; source-assisted completeness is unverified.');
  for (const [file, hash] of Object.entries(sourceHashes)) if (!existsSync(resolve(projectRoot, file)) || hashFile(resolve(projectRoot, file)) !== hash) missing.push(`Captured source hash is unavailable or stale: ${file}`);

  const scale = environment.displayScale;
  const viewport = Number.isFinite(scale) && scale > 0 ? { width: image.width / scale, height: image.height / scale, deviceScaleFactor: scale } : null;
  if (!viewport || !Number.isInteger(viewport.width) || !Number.isInteger(viewport.height)) missing.push('displayScale must map original pixels to an integer browser viewport without resizing');
  if (config.states.some(state => state.id !== id) && viewport && (fingerprint(config.target.viewport) !== fingerprint(viewport) || (config.target.locale && config.target.locale !== environment.locale))) missing.push('Native viewport/locale differs from existing states; use a separate project or explicit profile');

  const target = intent.target;
  if (target && Boolean(target.locator) === Boolean(target.bounds)) throw new Error('Capture target requires exactly one native locator or capture-local logical bounds');
  let logical = viewport ? { x: 0, y: 0, width: viewport.width, height: viewport.height } : null;
  if (target?.locator) {
    const nativeBounds = locate(observation, target.locator).bounds;
    if (!rectangle(nativeBounds)) throw new Error('Native target locator does not expose finite bounds');
    if (observation.coordinateSpace?.startsWith('macos-global') && !rectangle(capture.windowBounds)) throw new Error('Native global target bounds need the captured window origin');
    const origin = capture.windowBounds || { x: 0, y: 0 };
    logical = { ...nativeBounds, x: nativeBounds.x - origin.x, y: nativeBounds.y - origin.y };
  } else if (target?.bounds) logical = target.bounds;
  if (target && !intent.selector && !prior?.selector) missing.push('selector for the corresponding HTML target');
  const padding = paddingSides(intent.padding ?? prior?.capture?.padding ?? 0);
  const crop = logical && { x: logical.x - padding.left, y: logical.y - padding.top, width: logical.width + padding.left + padding.right, height: logical.height + padding.top + padding.bottom };
  if (logical && !rectangle(logical)) throw new Error('Native logical capture bounds are invalid');
  const px = crop && Number.isFinite(scale) ? Object.fromEntries(Object.entries(crop).map(([key, value]) => [key, Math.round(value * scale)])) : null;
  if (px && (px.x < 0 || px.y < 0 || px.width <= 0 || px.height <= 0 || px.x + px.width > image.width || px.y + px.height > image.height)) throw new Error('Padded native crop extends outside original context');
  const revision = timestampId(), recordDir = join(projectRoot, 'references', '.records', id, revision), recordPath = join(recordDir, 'record.json');
  const record = { schemaVersion: 1, stateId: id, status: missing.length ? 'needs-context' : 'recorded', originalSha256: originalHash, intent, missing: [...new Set(missing)], unknowns, recordedAt: new Date().toISOString(), sourceManifestSha256: hashFile(manifestPath) };
  mkdirSync(recordDir, { recursive: true });
  copyFileSync(originalPath, join(recordDir, 'original.png')); copyFileSync(manifestPath, join(recordDir, 'native-manifest.json'));
  writeJson(join(recordDir, 'observation.json'), observation, { exclusive: true });
  if (missing.length) { writeJson(recordPath, record, { exclusive: true }); return { ...record, configPath, recordPath }; }

  const state = { ...prior, id, family, ...(intent.surfaceId ? { surfaceId: intent.surfaceId } : {}), level: intent.level || prior?.level || (target ? 'component' : environment.platform === 'macos' ? 'window' : 'screen'),
    theme: environment.theme, interaction: environment.interaction, backdrop: environment.backdrop, fixture, ...(fixtureHash ? { fixtureHash } : {}),
    url: intent.url ?? prior?.url ?? `?state=${encodeURIComponent(id)}`, selector: intent.selector || prior?.selector || 'body',
    ...(intent.readySelector || prior?.readySelector ? { readySelector: intent.readySelector || prior.readySelector } : {}),
    journeyId: manifest.journey?.id || manifest.journeyId,
    reference: { ...(prior?.reference || { kind: 'native', image: `references/${id}.png` }), revision, nativeBuild },
    nativeSource: prior?.nativeSource || Object.keys(sourceHashes).map(file => ({ file, decides: 'Source hash recorded by native capture.' })),
    capture: { ...prior?.capture, padding, fullContext: true }
  };
  if (state.reference.kind !== 'native') throw new Error('Cannot replace a non-native reference classification through native recording');
  for (const field of ['image','metadata']) if (state.reference[field] && !within(projectRoot, resolve(projectRoot, state.reference[field]))) throw new Error('Recorded reference destination must stay inside the project');
  const elements = {}, duplicateIds = new Set();
  for (const element of flattenElements(observation.elements)) if (element.identifier && rectangle(element.bounds)) {
    const origin = capture.windowBounds || { x: 0, y: 0 };
    if (elements[element.identifier]) { delete elements[element.identifier]; duplicateIds.add(element.identifier); continue; }
    if (duplicateIds.has(element.identifier)) continue;
    elements[element.identifier] = { ...element.bounds, x: element.bounds.x - origin.x, y: element.bounds.y - origin.y, source: 'native-accessibility' };
  }
  const derived = new PNG({ width: px.width, height: px.height }); PNG.bitblt(image, derived, px.x, px.y, px.width, px.height, 0, 0);
  const croppedPath = join(recordDir, 'crop.png'); writeFileSync(croppedPath, PNG.sync.write(derived), { flag: 'wx' });
  const journeyPath = manifest.journey?.path && resolve(dirname(manifestPath), manifest.journey.path);
  if (journeyPath && existsSync(journeyPath)) copyFileSync(journeyPath, join(recordDir, 'journey.json'));
  const { sourceManifest: originalSourceManifest, resultBundle: originalResultBundle, ...capturedProvenance } = manifest.provenance;
  const metadata = { schemaVersion: 2, stateId: id, kind: 'native', revision, capturedAt, imageSha256: hashFile(croppedPath), nativeBuild, fixture, ...(fixtureHash ? { fixtureHash } : {}), environment,
    capture: { logicalBounds: logical, cropBounds: crop, pixelWidth: px.width, pixelHeight: px.height, padding, cursor: capture.cursor === 'visible' ? 'visible' : ['hidden','excluded'].includes(capture.cursor || capture.capturePolicy?.cursor) ? 'hidden' : 'unspecified', phase: capture.stabilization.animationTime ?? capture.phase ?? null,
      contextImage: 'original.png', contextSha256: originalHash, parentBounds: { x: 0, y: 0, width: viewport.width, height: viewport.height }, stabilization: capture.stabilization, elements,
      geometryProvenance: target?.locator ? 'Observed native locator bounds relative to the captured window/device origin.' : target?.bounds ? 'Explicit native capture-local crop; original full context retained.' : 'Original complete native capture; no resizing.' },
    provenance: { ...capturedProvenance, origin: 'native', ...(state.journeyId ? { journeyId: state.journeyId } : {}), trace: relative(projectRoot, journeyPath && existsSync(journeyPath) ? join(recordDir, 'journey.json') : join(recordDir, 'native-manifest.json')), sourceImage: relative(projectRoot, join(recordDir, 'original.png')), sourceManifest: relative(projectRoot, join(recordDir, 'native-manifest.json')), attestedBy: 'native operator capture manifest', sourceManifestSha256: hashFile(manifestPath), ...(originalSourceManifest || originalResultBundle ? { originalLocations: { sourceManifest: originalSourceManifest, resultBundle: originalResultBundle, note: 'Original capture locations; the retained sourceManifest above is the portable evidence. The XCTest result bundle is not distributed.' } } : {}), ...(capture.binarySha256 || nativeEnvironment.binarySha256 ? { binarySha256: capture.binarySha256 || nativeEnvironment.binarySha256 } : {}) },
    sourceHashes, notes: ['Recorded from original native pixels; HTML fidelity has not been evaluated.', ...unknowns].join(' ') };
  const updated = { ...config, target: { ...config.target, viewport, locale: environment.locale, colorSpace: 'srgb' }, states: [...config.states.filter(item => item.id !== id), state] };
  assertSchema('state-map.schema.json', updated); assertSchema('schemas/reference.schema.json', metadata);
  const imported = importReference({ config: updated, state, projectRoot, imagePath: croppedPath, metadata, metadataRoot: recordDir, force });
  const inspected = inspectReference({ config: updated, state: imported.state, projectRoot });
  if (!inspected.valid) throw new Error(inspected.reasons.join('\n'));
  updated.states[updated.states.indexOf(state)] = imported.state;
  writeJson(configPath, updated); writeJson(recordPath, { ...record, reference: relative(projectRoot, imported.image), revision }, { exclusive: true });
  return { ...record, configPath, recordPath, state: imported.state, reference: imported.image, metadata: resolve(projectRoot, imported.state.reference.metadata || `${imported.state.reference.image}.json`), revision, acceptanceStatus: 'unevaluated' };
}
