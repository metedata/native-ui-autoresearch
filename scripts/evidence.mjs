import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { basename, dirname, join, resolve, relative } from 'node:path';
import os from 'node:os';
import { assertSchema, schemaErrors } from './schema.mjs';
import { fingerprint, hashFile, readPng, repoRoot, timestampId, writeJson } from './core.mjs';

function attachments(metadata) {
  const capture = metadata.capture || {}, result = [];
  for (const [key, hash] of [['contextImage','contextSha256'],['parentImage','parentSha256']]) if (capture[key]) result.push({ holder:capture, key, hash, name:`${key}.png` });
  for (const [index, frame] of (capture.frames || []).entries()) {
    if (!Number.isFinite(frame.time) || frame.time < 0 || typeof frame.image !== 'string') throw new Error('Native frames need finite nonnegative time and image path.');
    result.push({ holder:frame, key:'image', hash:'sha256', name:`frame-${String(index).padStart(4,'0')}.png` });
  }
  return result;
}
function archiveMetadata(metadata, originalDirectory, archiveDirectory) {
  const archived = structuredClone(metadata);
  for (const item of attachments(archived)) {
    const source = resolve(originalDirectory, item.holder[item.key]);
    if (existsSync(source)) { copyFileSync(source, join(archiveDirectory, item.name)); item.holder[item.key] = item.name; }
  }
  return archived;
}

export function referencePaths(state, projectRoot = repoRoot) {
  const image = resolve(projectRoot, state.reference.image);
  return { image, metadata: resolve(projectRoot, state.reference.metadata || `${state.reference.image}.json`) };
}
export function inspectReference({ config, state, projectRoot = config.__projectRoot || repoRoot }) {
  const paths = referencePaths(state, projectRoot), reasons = [];
  let metadata = null, image = null;
  try { image = readPng(paths.image); } catch (error) { reasons.push(`Unreadable reference image: ${error.message}`); }
  try { metadata = JSON.parse(readFileSync(paths.metadata, 'utf8')); } catch (error) { reasons.push(`Unreadable reference metadata: ${error.message}`); }
  if (metadata) {
    reasons.push(...schemaErrors('schemas/reference.schema.json', metadata));
    if (Date.parse(metadata.capturedAt) > Date.now() + 300000) reasons.push('Native capture timestamp is in the future.');
    if (metadata.stateId !== state.id) reasons.push('Reference state ID differs from configured state.');
    if (metadata.kind !== state.reference.kind) reasons.push('Reference kind differs between config and metadata.');
    if (metadata.kind === 'native' && /web|browser|playwright|demo-seed/i.test(metadata.provenance?.adapter || '')) reasons.push('A browser capture cannot be native evidence.');
    if (image && metadata.imageSha256 !== hashFile(paths.image)) reasons.push('Reference image hash differs from metadata.');
    for (const field of ['theme', 'interaction', 'backdrop']) if (metadata.environment?.[field] !== state[field]) reasons.push(`Reference ${field} does not match state.`);
    if (!state.fixture && metadata.kind === 'native') reasons.push('Native state must declare its fixture.');
    if (state.fixture && metadata.fixture !== state.fixture) reasons.push('Reference fixture does not match state.');
    if (state.fixtureHash && metadata.fixtureHash !== state.fixtureHash) reasons.push('Reference fixture hash is stale.');
    if (state.reference.nativeBuild && metadata.nativeBuild !== state.reference.nativeBuild) reasons.push('Native reference build is stale.');
    if (state.reference.revision && metadata.revision !== state.reference.revision) reasons.push('Reference revision differs from selected revision.');
    if (image && (image.width !== metadata.capture?.pixelWidth || image.height !== metadata.capture?.pixelHeight)) reasons.push('Reference pixel dimensions differ from metadata.');
    const bounds = metadata.capture?.cropBounds, scale = metadata.environment?.displayScale;
    if (image && bounds && scale && (Math.abs(bounds.width * scale - image.width) > 1 || Math.abs(bounds.height * scale - image.height) > 1)) reasons.push('Reference point-to-pixel geometry is inconsistent.');
    for (const [path, hash] of Object.entries(metadata.sourceHashes || {})) {
      const absolute = resolve(projectRoot, path);
      if (!existsSync(absolute) || hashFile(absolute) !== hash) reasons.push(`Stale native source anchor: ${path}`);
    }
    try { for (const item of attachments(metadata)) {
      const absolute = resolve(dirname(paths.metadata), item.holder[item.key]);
      try { readPng(absolute); } catch { reasons.push(`Missing or invalid ${item.name}.`); continue; }
      if (!item.holder[item.hash] || hashFile(absolute) !== item.holder[item.hash]) reasons.push(`${item.name} hash differs from metadata.`);
    } } catch (error) { reasons.push(error.message); }
    if (state.capture?.frames?.length) {
      const frames=metadata.capture?.frames||[], configured=state.capture.referenceFrames||[];
      if(frames.length!==state.capture.frames.length||configured.length!==frames.length)reasons.push('Native frame provenance does not cover the required timeline.');
      for(const [index,time] of state.capture.frames.entries()) {
        const frame=frames[index], target=configured[index];
        if(!frame||!target||frame.time!==time||target.time!==time) { reasons.push('Native frame phases differ from configured timeline.'); continue; }
        const file=resolve(projectRoot,target.image);
        if(!existsSync(file)||hashFile(file)!==frame.sha256)reasons.push('Configured temporal reference is not the attested native frame.');
      }
    }
  }
  return { valid: reasons.length === 0, eligible: reasons.length === 0 && metadata?.kind === 'native', kind: metadata?.kind || state.reference.kind, reasons, metadata, paths, fingerprint: metadata ? fingerprint(metadata) : null };
}

export function comparisonContract({ config, state, reference, capture }) {
  const reasons = [...reference.reasons];
  const meta = reference.metadata;
  if (!meta) return { valid: false, reasons, reason: reasons.join(' ') };
  for (const field of ['theme','interaction','backdrop']) if (capture.environment?.[field] !== meta.environment[field]) reasons.push(`HTML ${field} differs from native reference.`);
  if (capture.fixture !== meta.fixture) reasons.push('HTML fixture differs from native reference.');
  if (capture.environment?.displayScale !== meta.environment.displayScale) reasons.push('HTML/native display scales differ.');
  if (capture.environment?.locale !== meta.environment.locale) reasons.push('HTML/native locale differs.');
  if (capture.environment?.colorSpace !== meta.environment.colorSpace) reasons.push('Color profiles differ; provide a documented normalized sRGB capture.');
  if (Math.abs((capture.phase ?? 0) - (meta.capture.phase ?? 0)) > 0.000001) reasons.push('Animation phases differ.');
  const nativeAccess = meta.environment.accessibility || {}, webAccess = capture.environment?.accessibility || {};
  for (const key of Object.keys(nativeAccess)) if (webAccess[key] !== undefined && nativeAccess[key] !== webAccess[key]) reasons.push(`Accessibility setting differs: ${key}.`);
  if (capture.runtime?.stateId && capture.runtime.stateId !== state.id) reasons.push('Runtime reports a different state ID.');
  if (capture.runtime?.fixture && capture.runtime.fixture !== meta.fixture) reasons.push('Runtime reports a different fixture.');
  return { valid: reasons.length === 0, reasons, reason: reasons.length ? reasons.join(' ') : null };
}

export function demoMetadata({ config, state, capture, imagePath }) {
  const image = readPng(imagePath);
  return {
    schemaVersion: 2, stateId: state.id, kind: 'demo-seed', revision: timestampId(), capturedAt: new Date().toISOString(), imageSha256: hashFile(imagePath), fixture: state.fixture || 'demo-v2',
    environment: { ...capture.environment, platform: 'web', os: `${os.platform()} ${os.release()}` },
    capture: { logicalBounds: capture.bounds, cropBounds: capture.cropBounds, pixelWidth: image.width, pixelHeight: image.height, padding: capture.padding, cursor: 'hidden', phase: capture.phase ?? 0, stabilization: capture.stabilization, elements: capture.elements, semantics: capture.semantics },
    provenance: { origin: 'web-demo', adapter: 'playwright-demo', version: '2.0.0' },
    notes: 'Browser-generated smoke evidence. Ineligible for native fidelity acceptance.'
  };
}

export function importReference({ config, state, projectRoot = config.__projectRoot || repoRoot, imagePath, metadata, metadataRoot = dirname(imagePath), force = false }) {
  const png = readPng(imagePath);
  const value = structuredClone(metadata);
  const imageHash=hashFile(imagePath);
  if(value.imageSha256&&value.imageSha256!==imageHash)throw new Error('Imported image hash does not match its native metadata.');
  if(value.capture?.pixelWidth!==undefined&&(value.capture.pixelWidth!==png.width||value.capture.pixelHeight!==png.height))throw new Error('Imported image dimensions do not match metadata.');
  value.schemaVersion = 2; value.stateId ??= state.id;
  value.revision ??= timestampId(); value.capturedAt ??= new Date().toISOString();
  value.imageSha256 = hashFile(imagePath);
  if (value.capture) { value.capture.pixelWidth = png.width; value.capture.pixelHeight = png.height; }
  assertSchema('schemas/reference.schema.json', value);
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value.revision)||!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(state.id))throw new Error('State and revision must be safe path identifiers.');
  if(Date.parse(value.capturedAt)>Date.now()+300000)throw new Error('Imported capture timestamp is in the future.');
  if (value.stateId !== state.id) throw new Error('Cannot import capture for another state.');
  if (value.kind === 'native' && /web|browser|playwright|demo-seed/i.test(value.provenance.adapter)) throw new Error('Browser captures cannot be promoted to native evidence.');
  for (const key of ['theme','interaction','backdrop']) if (value.environment[key] !== state[key]) throw new Error(`Imported ${key} differs from target state.`);
  if (state.fixture && value.fixture !== state.fixture) throw new Error('Imported fixture differs from target state.');
  const paths = referencePaths(state, projectRoot);
  if ((existsSync(paths.image) || existsSync(paths.metadata)) && !force) throw new Error('Reference already exists. Use --force to archive and replace it.');
  const revisionDir = join(dirname(paths.image), '.revisions', state.id, value.revision);
  if (existsSync(revisionDir)) throw new Error('Reference revision already exists; choose a new revision.');
  // Validate every attachment before writing either the current reference or its revision.
  const copied = [];
  for (const item of attachments(value)) {
    const source = resolve(metadataRoot, item.holder[item.key]); readPng(source);
    const hash = hashFile(source);
    if (item.holder[item.hash] && item.holder[item.hash] !== hash) throw new Error(`Attachment hash mismatch: ${item.name}`);
    copied.push({ source, ...item, hashValue:hash });
  }
  mkdirSync(revisionDir, { recursive: true });
  if (existsSync(paths.image)) {
    const oldDir = join(dirname(paths.image), '.revisions', state.id, `previous-${timestampId()}`);
    mkdirSync(oldDir, { recursive: true }); copyFileSync(paths.image, join(oldDir, 'image.png'));
    if (existsSync(paths.metadata)) {
      try { writeJson(join(oldDir,'metadata.json'),archiveMetadata(JSON.parse(readFileSync(paths.metadata,'utf8')),dirname(paths.metadata),oldDir)); }
      catch { copyFileSync(paths.metadata,join(oldDir,'metadata.json')); }
    }
  }
  copyFileSync(imagePath, join(revisionDir, 'image.png'));
  for (const attachment of copied) {
    copyFileSync(attachment.source, join(revisionDir, attachment.name));
    attachment.holder[attachment.key] = relative(dirname(paths.metadata),join(revisionDir,attachment.name));
    attachment.holder[attachment.hash] = attachment.hashValue;
  }
  const archived=structuredClone(value);
  for(const item of attachments(archived))item.holder[item.key]=item.name;
  writeJson(join(revisionDir, 'metadata.json'), archived, { exclusive: true });
  mkdirSync(dirname(paths.image), { recursive: true });
  const pending = `${paths.image}.${timestampId()}.tmp`; copyFileSync(imagePath, pending); renameSync(pending, paths.image);
  writeJson(paths.metadata, value);
  return { metadata: value, image: paths.image, revisionDir, state: { ...state, fixture: value.fixture, reference: { ...state.reference, kind: value.kind } } };
}
