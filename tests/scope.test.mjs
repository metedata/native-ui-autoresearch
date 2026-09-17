import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scopedStates, scopeIssues, coverageScope } from '../scripts/scope.mjs';
import { selectStates, writeJson, fingerprint } from '../scripts/core.mjs';
import { snapshotInputs } from '../scripts/provenance.mjs';
import { writeProjectStatus } from '../scripts/status.mjs';
import { initializeProject } from '../scripts/init.mjs';
const scope = extra => ({ status: 'confirmed', confirmedBy: 'Test owner', purpose: 'video', extent: 'selected', description: 'One shot of the editor', motion: 'still', stateIds: ['editor.rest'], ...extra });
const states = [{id:'editor.rest',family:'editor'}, {id:'editor.saved',family:'editor',journeyId:'save'}, {id:'settings.rest',family:'settings'}];

test('selected video states do not imply all states of the same surface or website', () => {
  const config = {scope:scope(),states};
  assert.deepEqual(scopedStates(config).map(s=>s.id), ['editor.rest']);
  assert.throws(()=>selectStates(config,{state:'settings.rest'}), /Unknown state/);
  assert.deepEqual(scopedStates({...config,scope:scope({purpose:'website'})}).map(s=>s.id), ['editor.rest']);
  assert.equal(scopedStates({...config,scope:scope({surfaceIds:['editor']})}).length, 2);
});
test('requested journey states and parent guards are part of the compared scope', t => {
  const root=mkdtempSync(join(tmpdir(),'scope-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  writeJson(join(root,'inventory.json'),{nodes:[],edges:[{from:'editor.saved',to:'settings.rest',relation:'parentGuard'}]});
  const config={scope:scope({journeyIds:['save']}),states,coverage:{inventory:'inventory.json'}};
  assert.deepEqual(scopedStates(config,{projectRoot:root}).map(s=>s.id), states.map(s=>s.id));
});
test('missing selections, incomplete intent and full-app discovery stay explicit', () => {
  assert.ok(scopeIssues({scope:scope({stateIds:['never-recorded']}),states}).some(s=>s.includes('not been recorded')));
  assert.ok(scopeIssues({scope:scope({status:'draft'}),states}).some(s=>s.includes('confirm')));
  assert.ok(scopeIssues({scope:scope({extent:'full-app'}),states}).some(s=>s.includes('discovery graph')));
  assert.ok(scopeIssues({scope:scope({motion:'interactive'}),states}).some(s=>s.includes('journeys')));
  assert.deepEqual(scopeIssues({scope:scope({stateIds:['future-state']}),states:[]},{allowMissingStates:true}),[]);
});
test('coverage keeps related uncertainty active and defers unrelated discoveries', () => {
  const config={scope:scope(),states:[{...states[0],nativeSource:[{file:'Editor.swift'}]},...states.slice(1)]};
  const nodes=states.map(s=>({id:s.id,type:'state'}));
  const unknowns=[{id:'editor-unknown',source:{file:'Editor.swift'}},{id:'settings-unknown',stateId:'settings.rest'}];
  const selected=coverageScope(config,nodes,[],unknowns);
  assert.deepEqual(selected.nodeIds,['editor.rest']); assert.deepEqual(selected.unknownIds,['editor-unknown']);
});
test('init refuses malformed confirmed scope before creating files', t => {
  const root=mkdtempSync(join(tmpdir(),'scope-init-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  assert.throws(()=>initializeProject({directory:root,scope:scope({motion:'guessed-motion'})}),/must be equal|motion/);
  assert.equal(existsSync(join(root,'ui-research.config.json')),false);
});
test('generated status checks verification identity and scope freshness without overwriting decisions', t => {
  const root=mkdtempSync(join(tmpdir(),'scope-status-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'web'));writeFileSync(join(root,'web/app.js'),'export const ready=true;');
  writeFileSync(join(root,'CONTEXT.md'),'User decisions stay here.');
  const config={name:'Scope test',goal:.9,outputDir:'runs',sourceRoots:['web'],target:{baseUrl:'web/app.js'},scope:scope(),states:[{...states[0],reference:{image:'missing.png'}}]};
  const configPath=join(root,'ui-research.config.json');writeJson(configPath,config);
  const source=snapshotInputs({config,projectRoot:root});
  writeJson(join(root,'runs/run-1/run.json'),{id:'run-1',batchId:'batch-1',candidateFingerprint:source.candidateFingerprint,source,state:config.states[0],createdAt:'2026-01-01T00:00:00Z'});
  const verification={batchId:'wrong-batch',candidateFingerprint:source.candidateFingerprint,configFingerprint:fingerprint(config),runIds:['run-1'],accepted:true,acceptanceStatus:'accepted'};
  writeJson(join(root,'runs/batches/batch-1/verification.json'),verification);
  assert.equal(writeProjectStatus(configPath).latestEvaluation.currentAcceptance,'unverified');
  writeJson(join(root,'runs/batches/batch-1/verification.json'),{...verification,batchId:'batch-1'});
  assert.equal(writeProjectStatus(configPath).latestEvaluation.currentAcceptance,'unverified'); // A label cannot replace missing native reference and evaluation evidence.
  config.scope.description='A different requested output';writeJson(configPath,config);
  assert.equal(writeProjectStatus(configPath).latestEvaluation.currentAcceptance,'unverified');
  assert.equal(readFileSync(join(root,'CONTEXT.md'),'utf8'),'User decisions stay here.');
});

test('plain archived configs retain inventory parent guards and their uncertainty',t=>{
 const root=mkdtempSync(join(tmpdir(),'archived-scope-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const inventory={nodes:[{id:'guard-alias',type:'state',stateId:'parent.rest'}],edges:[{from:'editor.rest',to:'guard-alias',relation:'parentGuard'}],unknowns:[{id:'parent-runtime',description:'Parent placement remains uncertain.',source:{file:'Parent.swift'}}]};
 writeJson(join(root,'inventory.json'),inventory);writeFileSync(join(root,'Parent.swift'),'struct Parent {}');
 const config=JSON.parse(JSON.stringify({scope:scope(),states:[states[0],{id:'parent.rest',nativeSource:[{file:'Parent.swift'}],reference:{image:'parent.png'}}],coverage:{inventory:'inventory.json'}}));
 const nodes=[...inventory.nodes,...config.states.map(state=>({id:state.id,type:'state'}))];
 const selected=coverageScope(config,nodes,inventory.edges,inventory.unknowns,{projectRoot:root});
 assert.ok(selected.nodeIds.includes('parent.rest'));assert.deepEqual(selected.unknownIds,['parent-runtime']);
 const snap=snapshotInputs({config:{...config,mode:'discovery'},projectRoot:root});
 assert.ok(snap.nativeAnchors.some(anchor=>anchor.path==='Parent.swift'));assert.ok(snap.evaluationInputs.some(input=>input.path==='parent.png'));
});
