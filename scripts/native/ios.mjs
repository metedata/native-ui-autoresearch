import fs from 'node:fs/promises';
import path from 'node:path';
import { run, sha256, UnsupportedCapability, writeJSON, withNativeSessionLock } from './protocol.mjs';
import { validateJourney } from './replay.mjs';

export async function readSimulatorEnvironment(device) {
  const [devicesJSON,runtimesJSON,xcode,locale] = await Promise.all([
    run('xcrun',['simctl','list','devices','--json']),run('xcrun',['simctl','list','runtimes','--json']),run('xcodebuild',['-version']),run('xcrun',['simctl','spawn',device,'defaults','read','-g','AppleLocale']).catch(()=>null)
  ]);
  const devices=JSON.parse(devicesJSON).devices,runtimes=JSON.parse(runtimesJSON).runtimes;
  for(const [runtimeId,entries] of Object.entries(devices)) {
    const selected=entries.find(item=>item.udid===device);if(!selected)continue;
    const runtime=runtimes.find(item=>item.identifier===runtimeId);
    if(!runtime)throw new Error('Simulator runtime metadata is unavailable');
    return {schemaVersion:1,platform:/ipad/i.test(selected.deviceTypeIdentifier||selected.name)?'ipados':'ios',
      os:`${runtime.name} (${runtime.buildversion||runtime.version}) Simulator`,
      device:{id:selected.udid,name:selected.name,type:selected.deviceTypeIdentifier||null},
      runtime:{identifier:runtime.identifier,version:runtime.version,build:runtime.buildversion||null},
      xcode:xcode.trim(),locale:locale?.trim().replaceAll('_','-')||null,recordedAt:new Date().toISOString(),source:'xcrun simctl list devices/runtimes, simulator AppleLocale and xcodebuild -version'};
  }
  throw new Error(`Configured simulator does not exist: ${device}`);
}

export class SimulatorCaptureOperator {
  constructor({ device, bundleId, appPath }) {
    if (!device || device === 'booted') throw new Error('Use an explicit dedicated simulator UDID; booted is ambiguous');
    Object.assign(this, { device, bundleId, appPath });
  }
  capabilities() { return Promise.resolve({ protocolVersion: 1, platform: 'ios', capture: true, originalResolution: true, observe: false, tap: false, hover: false, keyboard: false, reset: Boolean(this.appPath), record: false, explicitTime: false, reason: 'simctl captures pixels; use XCTest for semantic interaction and readiness.' }); }
  async reset({ environment, args = [] }) {
    if (!environment?.disposable || environment.bundleId !== this.bundleId || !this.appPath) throw new Error('Reset requires a disposable fixture app and matching bundle ID');
    await run('xcrun', ['simctl', 'install', this.device, this.appPath]);
    try { await run('xcrun', ['simctl', 'terminate', this.device, this.bundleId]); } catch (error) { if (!/not running|found nothing|No such process/i.test(error.message)) throw error; }
    return run('xcrun', ['simctl', 'launch', this.device, this.bundleId, ...args]);
  }
  observe() { throw new UnsupportedCapability('simctl accessibility observation; use XCTest or computer use'); }
  act() { throw new UnsupportedCapability('simctl interaction; use XCTest or computer use'); }
  waitForState() { throw new UnsupportedCapability('simctl semantic readiness; use XCTest'); }
  record() { throw new UnsupportedCapability('simctl passive action recording'); }
  async capture({ output }) {
    await fs.mkdir(path.dirname(output), { recursive: true });
    await run('xcrun', ['simctl', 'io', this.device, 'screenshot', '--type=png', output]);
    const image = await fs.readFile(output);
    return { path: output, sha256: sha256(image), pixelWidth: image.readUInt32BE(16), pixelHeight: image.readUInt32BE(20), originalResolution: true, adapter: 'simctl', device: this.device, crop: null, colorSpace: 'embedded PNG profile', cursor: 'excluded' };
  }
}

// XCTest owns the app for a whole journey. Unlike simctl, this performs actual
// semantic queries, gestures and assertions, and saves native screen attachments.
export async function replayXCTest(options) {
  return withNativeSessionLock(`ios:${options.device}`,()=>replayXCTestSession(options));
}
export async function normalizeXCTestCaptures({ journey, outputDir, nativeEnvironment, attachments }) {
  const entries = JSON.parse(await fs.readFile(path.join(attachments, 'manifest.json'), 'utf8')).flatMap(test => test.attachments || []);
  const captures = [];
  for (const step of journey.steps.filter(step => step.capture !== false)) {
    const find = (prefix, extension) => {
      const found = entries.filter(entry => entry.suggestedHumanReadableName?.startsWith(prefix) && (!extension || entry.exportedFileName?.endsWith(extension)));
      if (found.length !== 1) throw new Error(`Expected one native XCTest attachment for ${prefix}; found ${found.length}`);
      return found[0];
    };
    const image = find(`${step.id}-native_`, '.png'), metadata = find(`${step.id}-native-manifest_`);
    const original = JSON.parse(await fs.readFile(path.join(attachments, metadata.exportedFileName), 'utf8'));
    const imagePath = path.join(attachments, image.exportedFileName);
    const manifest = { ...original, environment: { ...journey.environment, platform: journey.platform }, nativeEnvironment,
      nativeBuild: nativeEnvironment.nativeBuild, journey: { id: journey.id, step: step.id, path: path.join(outputDir, 'journey.json'), sha256: sha256(JSON.stringify(journey)) },
      expected: step.expected, createdAt: original.createdAt || (Number.isFinite(image.timestamp) ? new Date(image.timestamp * 1000).toISOString() : null),
      capture: { ...original.capture, path: imagePath, sha256: sha256(await fs.readFile(imagePath)) },
      provenance: { ...original.provenance, sourceManifest: path.join(attachments, metadata.exportedFileName), resultBundle: path.join(outputDir, 'journey.xcresult') }
    };
    const manifestPath = path.join(outputDir, 'states', step.id, 'native-manifest.json');
    await writeJSON(manifestPath, manifest); captures.push({ stateId: manifest.stateId, manifestPath, imagePath });
  }
  return captures;
}
async function replayXCTestSession({ project, scheme = 'NativeFixtureIOS', device, journey, outputDir, derivedData }) {
  validateJourney(journey);
  const capabilities=new Set(['observe','capture','originalResolution','reset','tap','click','type','longPress','swipe']);
  for(const capability of journey.requires||[])if(!capabilities.has(capability))throw new UnsupportedCapability(`XCTest ${capability}`);
  for(const step of journey.steps)if(step.stabilization?.animationTime!=null)throw new UnsupportedCapability('XCTest explicit animation time; app-owned time control is required');
  for(const step of journey.steps)if(step.expected.state || step.expected.fixture)throw new UnsupportedCapability('XCTest app state/fixture property; use expected.assertions with an observed locator property');
  if (!device || device === 'booted') throw new Error('An explicit dedicated simulator UDID is required');
  if (!journey.environment?.disposable) throw new Error('XCTest replay requires disposable fixture data');
  await fs.mkdir(outputDir, { recursive: true });
  const nativeEnvironment=await readSimulatorEnvironment(device);
  const buildPath = path.resolve(derivedData ?? path.join(outputDir, 'DerivedData'));
  await run('xcodebuild', ['build-for-testing', '-project', path.resolve(project), '-scheme', scheme, '-destination', `platform=iOS Simulator,id=${device}`, '-derivedDataPath', buildPath, 'CODE_SIGNING_ALLOWED=NO'], { timeout: 300000 });
  const products = path.join(buildPath, 'Build/Products');
  const candidates = (await fs.readdir(products)).filter(name => name.startsWith(`${scheme}_`) && name.endsWith('.xctestrun'));
  if (candidates.length !== 1) throw new Error(`Expected one xctestrun, found ${candidates.length}`);
  const xctestrun = path.join(products, candidates[0]);
  const data = JSON.parse(await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', xctestrun]));
  const targets=data.__xctestrun_metadata__?.FormatVersion===1?Object.values(data).filter(value=>value?.TestBundlePath):(data.TestConfigurations||[]).flatMap(configuration=>configuration.TestTargets||[]);
  const targetPaths=[...new Set(targets.map(target=>target.UITargetAppPath).filter(Boolean))];
  if(targetPaths.length!==1)throw new Error('Expected one XCTest target app to record native build identity');
  const targetApp=targetPaths[0].replaceAll('__TESTROOT__',products);
  const runnerExecutable=(await run('/usr/bin/plutil',['-extract','CFBundleExecutable','raw','-o','-',path.join(targetApp,'Info.plist')])).trim();
  const runnerBundle=(await run('/usr/bin/plutil',['-extract','CFBundleIdentifier','raw','-o','-',path.join(targetApp,'Info.plist')])).trim();
  // A reusable UI-test runner may inspect an installed app, including a system
  // surface. Its own compiled fixture is never attested as the inspected app.
  const inspectedApp = runnerBundle === journey.environment.bundleId ? targetApp : (await run('xcrun', ['simctl','get_app_container',device,journey.environment.bundleId,'app'])).trim();
  const actualBundle=(await run('/usr/bin/plutil',['-extract','CFBundleIdentifier','raw','-o','-',path.join(inspectedApp,'Info.plist')])).trim();
  const executable=(await run('/usr/bin/plutil',['-extract','CFBundleExecutable','raw','-o','-',path.join(inspectedApp,'Info.plist')])).trim();
  if(actualBundle!==journey.environment.bundleId)throw new Error('Inspected simulator app bundle differs from configured native app');
  nativeEnvironment.binarySha256=sha256(await fs.readFile(path.join(inspectedApp,executable)));
  nativeEnvironment.nativeBuild=`${actualBundle}-${nativeEnvironment.binarySha256}`;
  nativeEnvironment.inspectedBundleId=actualBundle;
  nativeEnvironment.runner={bundleId:runnerBundle,binarySha256:sha256(await fs.readFile(path.join(targetApp,runnerExecutable)))};
  await writeJSON(path.join(outputDir,'native-environment.json'),nativeEnvironment);
  let modified = 0;
  for (const configuration of data.TestConfigurations ?? []) for (const target of configuration.TestTargets ?? []) {
    target.EnvironmentVariables = { ...(target.EnvironmentVariables ?? {}), NATIVE_JOURNEY: JSON.stringify(journey) }; modified++;
  }
  if (data.__xctestrun_metadata__?.FormatVersion === 1) for (const [key, target] of Object.entries(data)) {
    if (key.startsWith('__') || !target.TestBundlePath) continue;
    target.EnvironmentVariables = { ...(target.EnvironmentVariables ?? {}), NATIVE_JOURNEY: JSON.stringify(journey) }; modified++;
  }
  if (!modified) throw new Error('Unsupported xctestrun format; no test targets');
  // Keep beside the original so __TESTROOT__ resolves to built products.
  const customRun = path.join(products, 'NativeJourney.xctestrun');
  await fs.writeFile(customRun, JSON.stringify(data));
  await run('/usr/bin/plutil', ['-convert', 'xml1', customRun]);
  const resultBundle = path.resolve(outputDir, 'journey.xcresult');
  let testFailure;
  try {
    await run('xcodebuild', ['test-without-building', '-xctestrun', customRun, '-destination', `platform=iOS Simulator,id=${device}`, '-resultBundlePath', resultBundle], { timeout: 300000 });
  } catch (error) { testFailure = error; }
  const attachments = path.resolve(outputDir, 'attachments');
  await run('xcrun', ['xcresulttool', 'export', 'attachments', '--path', resultBundle, '--output-path', attachments]);
  await writeJSON(path.join(outputDir, 'journey.json'), journey);
  const captures = testFailure ? [] : await normalizeXCTestCaptures({ journey, outputDir, nativeEnvironment, attachments });
  await writeJSON(path.join(outputDir, 'native-manifest.json'), {
    schemaVersion: 1, kind: 'native-capture', authoritative: false, adapter: 'XCTest',
    journeyId: journey.id, device, environment: journey.environment, nativeEnvironment, attachments, resultBundle, captures,
    executionStatus: testFailure ? 'failed' : 'complete', acceptanceStatus: 'unevaluated',
    note: 'Original screen captures and AX observations are retained as XCTest attachments. Import validated captures as references separately.'
  });
  if (testFailure) throw testFailure;
  return { resultBundle, attachments, captures, executionStatus: 'complete' };
}
