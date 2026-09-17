import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { proposeWithCodex } from '../scripts/automation/codex-provider.mjs';

test('Codex adapter uses read-only structured proposals and records invocation without paid calls', async t => {
  const root = mkdtempSync(join(tmpdir(), 'codex-provider-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const candidateRoot = join(root, 'candidate'); mkdirSync(candidateRoot); writeFileSync(join(candidateRoot, 'ui-research.config.json'), JSON.stringify({ research: { implementationRoots: ['web'] } }));
  const requestPath = join(root, 'request.json'); const responsePath = join(root, 'response.json');
  writeFileSync(requestPath, JSON.stringify({ protocol: 'native-ui-research-proposal-v1', candidateRoot, previous: { priorities: { queue: [] }, runs: [] } }));
  const stub = join(root, 'codex-stub');
  writeFileSync(stub, `#!${process.execPath}\nconst fs=require('node:fs');const args=process.argv.slice(2);fs.writeFileSync(${JSON.stringify(join(root, 'arguments.json'))},JSON.stringify(args));fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({hypothesis:'Align the native title baseline.',changedIds:['title'],changes:[{path:'web/title.css',content:'.title { top: 2px; }'}]}));console.log(JSON.stringify({type:'test-only',paid:false}));\n`); chmodSync(stub, 0o755);
  const result = await proposeWithCodex({ requestPath, responsePath, command: stub });
  const arguments_ = JSON.parse(readFileSync(join(root, 'arguments.json')));
  assert.equal(result.changes[0].path, 'web/title.css'); assert.equal(arguments_[arguments_.indexOf('--sandbox') + 1], 'read-only'); assert.ok(arguments_.includes('--output-schema')); assert.equal(arguments_[arguments_.length - 2], '--'); assert.equal(arguments_.includes('--dangerously-bypass-approvals-and-sandbox'), false);
  assert.equal(JSON.parse(readFileSync(join(root, 'codex-provider-invocation.json'))).sandbox, 'read-only');
});
