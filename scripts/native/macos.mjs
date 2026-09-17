import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, sha256, UnsupportedCapability } from './protocol.mjs';
import { waitForExpected } from './replay.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export async function buildMacHelper(output = path.join(repo, 'native', '.build', 'native-operator')) {
  await fs.mkdir(path.dirname(output), { recursive: true });
  const architecture = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  await run('xcrun', ['swiftc', '-parse-as-library', '-O', '-target', `${architecture}-apple-macosx14.0`, '-framework', 'AppKit', '-framework', 'ScreenCaptureKit', path.join(repo, 'native/macos/NativeOperator.swift'), '-o', output], { timeout: 120000 });
  return output;
}
export class MacOSOperator {
  constructor({ bundleId, helper = path.join(repo, 'native/.build/native-operator'), appPath, fixtureArguments = [], windowTitle }) { Object.assign(this, { bundleId, helper, appPath, fixtureArguments, windowTitle }); }
  async invoke(method, params = {}) {
    const response = JSON.parse(await run(this.helper, [], { input: JSON.stringify({ method, params: { bundleId: this.bundleId, ...params } }) + '\n' }));
    if (response.error) throw Object.assign(new Error(response.error.message), { code: response.error.code });
    return response.result;
  }
  capabilities() { return this.invoke('capabilities'); }
  observe(params) { return this.invoke('observe', params); }
  act(params) { return this.invoke('act', params); }
  async reset({ environment, args = [] } = {}) {
    if (!environment?.disposable || environment.bundleId !== this.bundleId || !this.appPath) throw new Error('Reset requires an explicitly configured disposable app path and matching bundle ID');
    await this.invoke('terminate');
    await run('/usr/bin/open', ['-n', this.appPath, '--args', ...this.fixtureArguments, ...args]);
    return { launched: this.appPath, arguments: [...this.fixtureArguments, ...args] };
  }
  waitForState({ expected, ...options }) { return waitForExpected(this, expected, options); }
  async capture(params) {
    const result = await this.invoke('capture', { windowTitle: this.windowTitle, ...params });
    result.sha256 = sha256(await fs.readFile(result.path));
    if (result.executablePath) {
      result.binarySha256 = sha256(await fs.readFile(result.executablePath));
      result.nativeBuild = `${this.bundleId}-${result.binarySha256}`;
    }
    return result;
  }
  record() { throw new UnsupportedCapability('passive event recording; use explicit exploration traces'); }
}
