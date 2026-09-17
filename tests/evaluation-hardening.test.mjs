import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import Ajv from 'ajv';
import { hashFile, writeJson } from '../scripts/core.mjs';
import { importReference, inspectReference } from '../scripts/evidence.mjs';
import { createCaptureSession, captureState } from '../scripts/capture.mjs';
import { compareMotionGeometry, compareSequence } from '../scripts/metrics.mjs';
import { visionSchema } from '../scripts/vision.mjs';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'evidence-hardening-')),image=path.join(root,'native.png'),png=new PNG({width:10,height:10});png.data.fill(255);fs.writeFileSync(image,PNG.sync.write(png));
 const state={id:'card.rest.light.a',theme:'light',interaction:'rest',backdrop:'a',fixture:'demo',reference:{image:'reference.png',kind:'native'}},config={states:[state]};
 const metadata={schemaVersion:2,stateId:state.id,kind:'native',revision:'r1',capturedAt:new Date().toISOString(),imageSha256:hashFile(image),nativeBuild:'test-build',fixture:'demo',environment:{platform:'macos',os:'test',theme:'light',interaction:'rest',backdrop:'a',displayScale:1,locale:'en-US',colorSpace:'srgb',accessibility:{}},capture:{logicalBounds:{x:0,y:0,width:10,height:10},cropBounds:{x:0,y:0,width:10,height:10},pixelWidth:10,pixelHeight:10,cursor:'hidden'},provenance:{origin:'native',adapter:'synthetic-test',version:'1'}};
 return {root,image,state,config,metadata};
}
test('native import rejects contradictory pixels, future clocks and unsafe revisions before writing',()=>{
 const f=fixture();try{
  const call=metadata=>importReference({...f,projectRoot:f.root,imagePath:f.image,metadata});
  assert.throws(()=>call({...f.metadata,imageSha256:'0'.repeat(64)}),/hash/);
  assert.throws(()=>call({...f.metadata,capture:{...f.metadata.capture,pixelWidth:100}}),/dimensions/);
  assert.throws(()=>call({...f.metadata,revision:'../../escaped'}),/safe path/);
  assert.throws(()=>call({...f.metadata,capturedAt:'2999-01-01T00:00:00Z'}),/future/);
  assert.equal(fs.existsSync(path.join(f.root,'reference.png')),false);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test('current and archived reference metadata independently resolve their attachments',()=>{
 const f=fixture();try{
  f.metadata.capture.contextImage='native.png';f.metadata.capture.contextSha256=hashFile(f.image);
  const first=importReference({...f,projectRoot:f.root,imagePath:f.image,metadata:f.metadata});
  const archived=JSON.parse(fs.readFileSync(path.join(first.revisionDir,'metadata.json')));
  assert.equal(hashFile(path.resolve(first.revisionDir,archived.capture.contextImage)),archived.capture.contextSha256);
  f.metadata.revision='r2';importReference({...f,projectRoot:f.root,imagePath:f.image,metadata:f.metadata,force:true});
  const old=fs.readdirSync(path.join(f.root,'.revisions',f.state.id)).find(name=>name.startsWith('previous-'));
  const oldDir=path.join(f.root,'.revisions',f.state.id,old),oldMeta=JSON.parse(fs.readFileSync(path.join(oldDir,'metadata.json')));
  assert.equal(hashFile(path.resolve(oldDir,oldMeta.capture.contextImage)),oldMeta.capture.contextSha256);
  assert.equal(inspectReference({config:f.config,state:f.state,projectRoot:f.root}).valid,true);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test('temporal native references require matching sidecar image hashes and phases',()=>{
 const f=fixture();try{
  f.metadata.capture.frames=[{time:0,image:'native.png',sha256:hashFile(f.image)}];
  const imported=importReference({...f,projectRoot:f.root,imagePath:f.image,metadata:f.metadata});
  f.state.capture={frames:[0],referenceFrames:[{time:0,image:'native.png'}]};
  assert.equal(inspectReference({config:f.config,state:f.state,projectRoot:f.root}).valid,true);
  f.state.capture.referenceFrames[0].time=1;
  assert.match(inspectReference({config:f.config,state:f.state,projectRoot:f.root}).reasons.join(),/phases/);
  const current=JSON.parse(fs.readFileSync(path.join(f.root,'reference.png.json')));const frame=path.resolve(f.root,current.capture.frames[0].image);fs.writeFileSync(frame,'broken');
  assert.equal(inspectReference({config:f.config,state:f.state,projectRoot:f.root}).valid,false);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test('browser assert actions execute and runtime identity requirements fail closed',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'capture-hardening-'));let session;
 try{
  fs.writeFileSync(path.join(root,'index.html'),'<style>body{margin:0}#card{width:20px;height:20px}</style><div id="card">Ready</div><script>window.__nativeUI={captureContext:()=>({fixture:"wrong"}),ready:async()=>{}}</script>');
  const state={id:'test',theme:'light',interaction:'rest',backdrop:'a',selector:'#card',fixture:'demo',reference:{image:'never.png'},actions:[{type:'assert',selector:'#card',expected:{text:'Ready'}}]},config={target:{baseUrl:'index.html',browserChannel:'chrome',viewport:{width:100,height:100,deviceScaleFactor:1},stabilization:{intervalMs:0}},states:[state]};
  Object.defineProperty(config,'__projectRoot',{value:root});session=await createCaptureSession({config,projectRoot:root});
  await captureState({config,state,session,projectRoot:root,outputPath:path.join(root,'ok','image.png')});
  state.actions[0].expected.text='Wrong';await assert.rejects(captureState({config,state,session,projectRoot:root,outputPath:path.join(root,'bad','image.png')}),/Action assertion failed/);
  state.actions=[];config.target.expectedRuntime={fixture:'demo'};await assert.rejects(captureState({config,state,session,projectRoot:root,outputPath:path.join(root,'identity','image.png')}),/Runtime environment assertion/);
  config.target.expectedRuntime={};config.target.expectedEnvironment={browser:'wrong-engine 0'};await assert.rejects(captureState({config,state,session,projectRoot:root,outputPath:path.join(root,'renderer','image.png')}),/Rendering environment assertion/);
  config.target.expectedEnvironment={};config.target.fontInventory=['MissingBundledFont'];await assert.rejects(captureState({config,state,session,projectRoot:root,outputPath:path.join(root,'font','image.png')}),/Required bundled font/);
 }finally{if(session)await session.close();fs.rmSync(root,{recursive:true,force:true});}
});
test('native motion geometry detects wrong paths and reports missing evidence',()=>{
 const frames=[0,.5,1].map(time=>({time,elements:{button:{bounds:{x:time*100,y:0,width:10,height:10},visible:true}}}));
 assert.equal(compareMotionGeometry(frames,structuredClone(frames)).status,'accepted');
 const bad=structuredClone(frames);bad[1].elements.button.bounds.y=20;
 const result=compareMotionGeometry(frames,bad);assert.equal(result.status,'rejected');assert.ok(result.maxVelocityError>0);assert.ok(result.maxAccelerationError>0);
 assert.equal(compareMotionGeometry(frames.map(({time})=>({time})),bad).status,'unverified');
});
test('vision findings require bounded confidence and concrete evidence',()=>{
 const validate=new Ajv().compile(visionSchema(1)),review={overallScore:.9,pass:false,summary:'Mismatch',findings:[{severity:'major',dimension:'geometry',location:'button',description:'Moved',suggestedFix:'Restore position',confidence:.9,evidence:'Native button starts at x10; HTML starts at x30.'}],nextFixes:[],methodologyNotes:[],methodologyConcerns:[]};
 assert.equal(validate(review),true);delete review.findings[0].evidence;assert.equal(validate(review),false);review.findings[0].evidence='Visible offset';review.findings[0].confidence=2;assert.equal(validate(review),false);
});
