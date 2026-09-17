import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { writeJson, hashFile, fingerprint } from '../scripts/core.mjs';
import { compareScreenshots } from '../scripts/metrics.mjs';
import { evaluateBatch } from '../scripts/acceptance.mjs';
import { snapshotInputs } from '../scripts/provenance.mjs';
import { importHumanDecision, collectHumanDecisions } from '../scripts/report.mjs';
import { writeProjectStatus } from '../scripts/status.mjs';

function png(path,value=255){const image=new PNG({width:12,height:12});for(let i=0;i<image.data.length;i+=4)image.data.set([value,value,value,255],i);writeFileSync(path,PNG.sync.write(image));}
function fixture(t,{human=false}={}) {
 const root=mkdtempSync(join(tmpdir(),'native-ui-status-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'web'));writeFileSync(join(root,'web/index.html'),'<!doctype html><style>body{margin:0}#card{width:13px;height:12px;background:#fff}</style><div id="card"></div>');
 const state={id:'card.rest',family:'card',level:'component',theme:'light',interaction:'rest',backdrop:'plain',fixture:'fixture',url:'',selector:'#card',readySelector:'#card',reference:{kind:'native',image:'reference.png'}};
 const config={name:'Status contract test',goal:.97,outputDir:'runs',sourceRoots:['web'],target:{baseUrl:'web/index.html',browserChannel:process.env.PLAYWRIGHT_CHANNEL==='bundled'?undefined:process.env.PLAYWRIGHT_CHANNEL||'chrome',viewport:{width:50,height:50,deviceScaleFactor:1}},dimensions:[{id:'geometry',label:'Geometry',question:'Same bounds?'}],states:[state],vision:{enabled:false,required:false},acceptance:{requireVision:false,requireHuman:human},scope:{status:'confirmed',purpose:'video',extent:'selected',description:'One still asset',confirmedBy:'Test author',stateIds:[state.id],motion:'still'}};
 const configPath=join(root,'ui-research.config.json');writeJson(configPath,config);png(join(root,'reference.png'));
 const metadata={schemaVersion:2,stateId:state.id,kind:'native',revision:'test',capturedAt:'2026-01-01T00:00:00Z',imageSha256:hashFile(join(root,'reference.png')),nativeBuild:'synthetic-test',fixture:'fixture',environment:{platform:'macos',os:'synthetic-test',theme:'light',interaction:'rest',backdrop:'plain',displayScale:1,locale:'en-US',colorSpace:'srgb',accessibility:{}},capture:{logicalBounds:{x:0,y:0,width:12,height:12},cropBounds:{x:0,y:0,width:12,height:12},pixelWidth:12,pixelHeight:12,cursor:'hidden'},provenance:{origin:'native',adapter:'synthetic-test',version:'1'}};
 writeJson(join(root,'reference.png.json'),metadata);
 const runDir=join(root,'runs','run-one');mkdirSync(runDir,{recursive:true});copyFileSync(join(root,'reference.png'),join(runDir,'native.png'));copyFileSync(join(root,'reference.png'),join(runDir,'html.png'));
 const metrics=compareScreenshots({nativePath:join(runDir,'native.png'),htmlPath:join(runDir,'html.png'),diffPath:join(runDir,'diff.png')});
 const source=snapshotInputs({config,projectRoot:root});
 const run={id:'run-one',batchId:'batch-one',createdAt:'2026-01-01T00:00:00Z',state,source,candidateFingerprint:source.candidateFingerprint,compatibilityFingerprint:'test-comparison',executionStatus:'complete',acceptanceStatus:'accepted',inputStable:true,score:metrics.score,metrics,evidence:{valid:true,kind:'native',referenceFingerprint:fingerprint(metadata)},vision:{status:'not-requested'},artifacts:{native:'native.png',html:'html.png',diff:'diff.png'}};
 writeJson(join(runDir,'run.json'),run);
 const decision=(value,createdAt)=>({schemaVersion:1,runId:run.id,stateId:state.id,candidateFingerprint:run.candidateFingerprint,compatibilityFingerprint:run.compatibilityFingerprint,decision:value,reviewer:'Test author',note:'Exact candidate review',createdAt});
 if(human)importHumanDecision({decision:decision('approve','2026-01-01T01:00:00Z'),outputDir:join(root,'runs')});
 const verified=evaluateBatch({config,runs:[run],projectRoot:root,batchId:run.batchId,humanDecisions:collectHumanDecisions(join(root,'runs'),[run])});
 assert.equal(verified.accepted,true,verified.reasons.join());writeJson(join(root,'runs/batches/batch-one/verification.json'),verified);
 return {root,configPath,config,run,runDir,decision};
}
test('generated status recomputes new exact-candidate human decisions',t=>{
 const f=fixture(t,{human:true});assert.equal(writeProjectStatus(f.configPath).latestEvaluation.currentAcceptance,'accepted');
 importHumanDecision({decision:f.decision('request-changes','2026-01-01T02:00:00Z'),outputDir:join(f.root,'runs')});
 const status=writeProjectStatus(f.configPath);assert.equal(status.latestEvaluation.fresh,true);assert.equal(status.latestEvaluation.currentAcceptance,'rejected');assert.match(status.latestEvaluation.reasons.join(),/Human reviewer requested/);
});
test('valid PNG tampering invalidates current acceptance without source changes',t=>{
 const f=fixture(t);assert.equal(writeProjectStatus(f.configPath).latestEvaluation.currentAcceptance,'accepted');
 png(join(f.runDir,'html.png'),0);
 const status=writeProjectStatus(f.configPath);assert.equal(status.latestEvaluation.fresh,true);assert.equal(status.latestEvaluation.currentAcceptance,'rejected');assert.match(status.latestEvaluation.reasons.join(),/html comparison artifact.*changed/);
 assert.equal(evaluateBatch({config:f.config,runs:[f.run],projectRoot:f.root,batchId:f.run.batchId}).accepted,false);
});
test('unreadable verification produces honest status instead of crashing',t=>{
 const f=fixture(t);writeFileSync(join(f.root,'runs/batches/batch-one/verification.json'),'BROKEN');
 const status=writeProjectStatus(f.configPath);assert.equal(status.latestEvaluation.currentAcceptance,'unverified');assert.match(status.latestEvaluation.reasons.join(),/unreadable/);
});
test('front-door compare signals invalid crop contracts as command failure',t=>{
 const f=fixture(t);const result=spawnSync(process.execPath,[resolve('scripts/ui.mjs'),'compare','--config',f.configPath,'--no-vision'],{encoding:'utf8',timeout:30000});
 assert.equal(result.status,1,result.stdout+'\n'+result.stderr);assert.match(result.stdout,/execution complete.*fidelity rejected/,result.stderr);
});
