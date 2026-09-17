#!/usr/bin/env node
// Import ONLY actual native sample captures. This command never renders HTML or
// invents native pixels. It creates a new immutable reference revision per state.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { importReference, inspectReference } from '../evidence.mjs';
import { hashFile, repoRoot, writeJson } from '../core.mjs';
import { flattenElements, sha256 } from './protocol.mjs';
import { assertSchema } from '../schema.mjs';

const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const platform = args[0], input = path.resolve(args[1] ?? '');
const replace = args[2] === '--replace';
if (!['macos', 'ios'].includes(platform) || !args[1] || (args[2] && !replace) || args.length > 3) throw new Error('Usage: node scripts/native/import-example.mjs macos|ios <native-replay-output> [--replace]');
const sourceFile = 'examples/native/Shared/NoticeFixtureApp.swift';
const sourceHash = hashFile(path.join(repoRoot, sourceFile));
const nativeEnvironment=platform==='ios'?readJSON(path.join(input,'native-environment.json')):null;
if(platform==='ios'&&(!nativeEnvironment.os||!nativeEnvironment.device?.name||!nativeEnvironment.xcode||!nativeEnvironment.locale||!nativeEnvironment.binarySha256))throw new Error('Actual simulator/runtime/Xcode/locale/build capture environment is required; guessed platform metadata is not accepted');
const executable=path.join(repoRoot,'examples/native/DerivedData/Build/Products/Debug/NativeFixtureMac.app/Contents/MacOS/NativeFixtureMac');
if(platform==='macos'&&!fs.existsSync(executable))throw new Error('Build executable missing; cannot attest sample build identity');
const binaryHash=platform==='ios'?nativeEnvironment.binarySha256:hashFile(executable);
const fixtureHash = sha256(JSON.stringify({ version: 'notice-fixture-v1', id: 'launch-demo', time: 0, seed: 42 }));
const configPath = path.join(repoRoot, `native-${platform}.config.json`);
const priorConfig=fs.existsSync(configPath)?readJSON(configPath):{};
const config = {
  $schema: './state-map.schema.json', name: `Real ${platform === 'macos' ? 'macOS' : 'iOS'} Native Fixture`, goal: 0.97,
  outputDir: `runs/native-${platform}`, target: { baseUrl: 'web/index.html', browserEngine: 'chromium', browserChannel: 'chrome', viewport: platform === 'macos' ? { width: 900, height: 700, deviceScaleFactor: 2 } : { width: 402, height: 874, deviceScaleFactor: 3 }, captureAnimations: 'disabled', locale: 'en-US', colorSpace: 'srgb' },
  vision: { enabled: true, required: true, provider: 'codex-cli', command: 'codex', model: null },
  dimensions: readJSON(path.join(repoRoot, 'ui-research.config.json')).dimensions,
  sourceRoots: priorConfig.sourceRoots||['runtime','web','examples/website','examples/video'],
  ...(priorConfig.coverage?{coverage:priorConfig.coverage}:{}),
  ...(priorConfig.acceptance?{acceptance:priorConfig.acceptance}:{}),
  states: []
};
const native = [];
const evidenceRoot = path.join(repoRoot, 'examples/native/evidence', platform, path.basename(input));
fs.mkdirSync(evidenceRoot, { recursive: true });
for (const name of ['journey.json', 'trace.jsonl','native-environment.json']) if (fs.existsSync(path.join(input, name))) fs.copyFileSync(path.join(input, name), path.join(evidenceRoot, name));
if (platform === 'macos') {
  const result = readJSON(path.join(input, 'result.json'));
  for (const manifest of result.captures) {
    const step = manifest.journey.step;
    native.push({ step, image: manifest.capture.path, capture: manifest.capture, observation: manifest.observation, timestamp: manifest.createdAt, journeyId: manifest.journey.id, trace: path.join(input, 'trace.jsonl') });
  }
} else {
  const attachmentDir = path.join(input, 'attachments');
  const entries = readJSON(path.join(attachmentDir, 'manifest.json')).flatMap(test => test.attachments);
  for (const step of ['rest', 'editing', 'saved']) {
    const image = entries.find(entry => entry.suggestedHumanReadableName.startsWith(`${step}-native_`) && entry.exportedFileName.endsWith('.png'));
    const meta = entries.find(entry => entry.suggestedHumanReadableName.startsWith(`${step}-native-manifest_`));
    if (!image || !meta) throw new Error(`Missing actual XCTest image/manifest for ${step}`);
    const manifest = readJSON(path.join(attachmentDir, meta.exportedFileName));
    native.push({ step, image: path.join(attachmentDir, image.exportedFileName), capture: manifest.capture, observation: manifest.observation, timestamp: new Date(image.timestamp * 1000).toISOString(), journeyId: manifest.journeyId, trace: path.join(input, 'journey.json') });
  }
}
for (const evidence of native) {
  const { step, image, capture, observation } = evidence;
  if (!['rest', 'editing', 'saved'].includes(step)) continue;
  if (!capture.originalResolution) throw new Error('Example capture was not original resolution');
  writeJson(path.join(evidenceRoot, `${step}-observation.json`), observation);
  const full = PNG.sync.read(fs.readFileSync(image));
  const scale = capture.displayScale;
  const viewport = { x: 0, y: 0, width: full.width / scale, height: full.height / scale };
  const locale=(capture.locale||nativeEnvironment?.locale)?.replaceAll('_','-');
  if(!locale)throw new Error('Actual native locale is missing');
  config.target.locale=locale;
  if(!Number.isInteger(viewport.width)||!Number.isInteger(viewport.height))throw new Error('Native logical viewport must map to integer browser dimensions without resizing');
  config.target.viewport={width:viewport.width,height:viewport.height,deviceScaleFactor:scale};
  const elements = flattenElements(observation.elements).filter(element => element.identifier && element.bounds);
  const origin = platform === 'macos' ? capture.windowBounds : { x: 0, y: 0 };
  const relative = elements.map(element => ({ ...element, bounds: { ...element.bounds, x: element.bounds.x - origin.x, y: element.bounds.y - origin.y } }));
  const label = relative.find(element => element.identifier === 'notice-label');
  if (!label) throw new Error('Native notice label is absent');
  const padding = platform === 'macos' ? { top: 32, right: 80, bottom: 88, left: 80 } : 0;
  // On macOS AX merges the card container. The source owns its explicit width,
  // padding and minimum height; label bounds establish the actual runtime origin.
  // Native full context is retained so this derived crop cannot hide positioning.
  const logical = platform === 'macos' ? {
    x: label.bounds.x - 24 - 12 - 16, y: label.bounds.y - 24, width: 420,
    height: Math.max(154, ...relative.filter(element => /^(notice-input|save-notice|notice-message)$/.test(element.identifier)).map(element => element.bounds.y + element.bounds.height + 24 - (label.bounds.y - 24)))
  } : viewport;
  const crop = platform === 'macos' ? { x: logical.x - 80, y: logical.y - 32, width: logical.width + 160, height: logical.height + 120 } : viewport;
  const px = { x: Math.round(crop.x * scale), y: Math.round(crop.y * scale), width: Math.round(crop.width * scale), height: Math.round(crop.height * scale) };
  if (px.x < 0 || px.y < 0 || px.x + px.width > full.width || px.y + px.height > full.height) throw new Error('Native padded crop exceeds captured context');
  const output = new PNG({ width: px.width, height: px.height }); PNG.bitblt(full, output, px.x, px.y, px.width, px.height, 0, 0);
  const staging = path.join(input, `${step}-reference-crop-${Date.now()}.png`);
  fs.writeFileSync(staging, PNG.sync.write(output), { flag: 'wx' });
  const state = {
    id: `notice-card.${step}.light.canvas-a`, family: 'notice-card', level: platform === 'macos' ? 'component' : 'window',
    theme: 'light', interaction: step, backdrop: 'canvas-a', fixture: 'launch-demo', fixtureHash,
    url: `?state=notice-card.${step}.light.canvas-a&capture=1&platform=${platform}`, selector: platform === 'macos' ? '[data-capture-id=notice-card]' : 'body', readySelector: 'body[data-ready=true]',
    reference: { image: `examples/native/references/${platform}/notice-card.${step}.light.canvas-a.png`, kind: 'native' },
    nativeSource: [{ file: sourceFile, symbol: 'NoticeCard', decides: 'Fixture states, native layout, text, appearance, source tokens and material implementation.' }],
    capture: { padding, fullContext: true, parentSelector: '#stage' }
  };
  const semanticBounds = Object.fromEntries(relative.filter(element => /^(status-dot|notice-label|edit-notice|notice-message|notice-input|save-notice|dismiss-notice|retry-notice|notice-error)$/.test(element.identifier)).map(element => [element.identifier, { ...element.bounds, source: 'native-accessibility' }]));
  const metadata = {
    schemaVersion: 2, stateId: state.id, kind: 'native', revision: `${platform}-${step}-${Date.now()}`, capturedAt: evidence.timestamp,
    imageSha256: hashFile(staging), nativeBuild: `notice-fixture-v1-binary-${binaryHash}`, nativeCommit: null,
    fixture: 'launch-demo', fixtureHash,
    environment: { platform: nativeEnvironment?.platform||platform, os: capture.os ?? nativeEnvironment.os, theme: 'light', interaction: step, backdrop: 'canvas-a', displayScale: scale, locale, colorSpace: 'srgb', accessibility: capture.accessibility ?? { observation: 'not captured by XCTest runner' }, focus: platform === 'macos' ? (observation.active ? 'active' : 'inactive') : 'active app', device: platform === 'macos' ? 'Mac native window' : nativeEnvironment.device.name },
    capture: { logicalBounds: logical, cropBounds: crop, pixelWidth: px.width, pixelHeight: px.height, cursor: 'hidden', padding, phase: 0,
      contextImage: path.basename(image), contextSha256: hashFile(image), parentImage: path.basename(image), parentSha256: hashFile(image), parentBounds: viewport,
      stabilization: capture.stabilization ?? { method: 'XCTest semantic readiness and idle wait', stable: null }, elements: semanticBounds,
      geometryProvenance: platform === 'macos' ? 'Source width/padding/minimumHeight combined with actual AX label/content bounds; full native context retained.' : 'Full device frame; native status bar and safe areas included.' },
    provenance: { origin: 'native', adapter: platform === 'macos' ? 'ScreenCaptureKit' : 'XCTest', version: '1.0.0', journeyId: evidence.journeyId, trace: path.relative(repoRoot, path.join(evidenceRoot, platform === 'macos' ? 'trace.jsonl' : 'journey.json')), sourceImage: 'Original device/window image preserved as contextImage in this immutable revision', attestedBy: 'native fixture replay with semantic assertions', binarySha256: binaryHash, ...(nativeEnvironment?{sdk:nativeEnvironment.xcode,nativeEnvironment:path.relative(repoRoot,path.join(evidenceRoot,'native-environment.json'))}:{}) },
    sourceHashes: { [sourceFile]: sourceHash }, notes: 'Real native evidence. HTML fidelity is unevaluated until the comparison and review gates pass. No native capture is generated from browser output.'
  };
  const imported = importReference({ config, state, projectRoot: repoRoot, imagePath: staging, metadata, metadataRoot: path.dirname(image), force: replace });
  const inspection = inspectReference({ config, state: imported.state, projectRoot: repoRoot });
  if (!inspection.valid) throw new Error(inspection.reasons.join('\n'));
  config.states.push(imported.state);
}
assertSchema('state-map.schema.json', config); writeJson(configPath, config);
console.log(JSON.stringify({ config: configPath, references: config.states.length, origin: 'native', acceptanceStatus: 'unevaluated' }, null, 2));
