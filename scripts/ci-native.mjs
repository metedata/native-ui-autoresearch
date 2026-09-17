#!/usr/bin/env node
// A dedicated simulator is created and removed; tracked references are never rewritten.
import { spawnSync } from 'node:child_process';
import { run } from './native/protocol.mjs';
import { repoRoot } from './core.mjs';
import { join } from 'node:path';
let device;
try {
  const inventory=JSON.parse(await run('xcrun',['simctl','list','--json']));
  const runtime=inventory.runtimes.filter(item=>item.isAvailable&&item.identifier.includes('.iOS-')).sort((a,b)=>b.version.localeCompare(a.version,undefined,{numeric:true}))[0];
  const type=inventory.devicetypes.filter(item=>item.productFamily==='iPhone').at(-1);
  if(!runtime||!type)throw new Error('Install an available iPhone simulator runtime before running this capture lane.');
  device=(await run('xcrun',['simctl','create',`Native UI CI ${Date.now()}`,type.identifier,runtime.identifier])).trim();
  await run('xcrun',['simctl','boot',device]);
  await run('xcrun',['simctl','bootstatus',device,'-b'],{timeout:180000});
  await run(process.execPath,[join(repoRoot,'scripts/native.mjs'),'ios-replay','--project','examples/native/NativeFixtures.xcodeproj','--scheme','NativeFixtureIOS','--device',device,'--journey','examples/native/journeys/ios-edit-save.json','--output','examples/native/captures/ci-ios'],{cwd:repoRoot,timeout:1100000});
  console.log('Original native iOS journey captures saved. Native fidelity still requires HTML comparison and verification.');
} catch(error) { console.error(error.message);process.exitCode=1; }
finally { if(device){spawnSync('xcrun',['simctl','shutdown',device]);spawnSync('xcrun',['simctl','delete',device]);} }
