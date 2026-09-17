import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { exportBundle, validateComponentManifest } from "../scripts/export.mjs";
import { snapshotInputs, copyEvaluationBundle } from "../scripts/provenance.mjs";
import { evaluateBatch } from "../scripts/acceptance.mjs";
import { hashFile } from "../scripts/core.mjs";
import { renderFrames } from "../examples/video/render-frames.mjs";
const repo=resolve(dirname(fileURLToPath(import.meta.url)),".."),json=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+"\n");
function fixture(){
 const root=mkdtempSync(join(tmpdir(),"nui-export-test-"));
 for(const path of["runtime","web","examples/website","examples/video"])cpSync(join(repo,path),join(root,path),{recursive:true});
 const state={id:"notice-card.rest.light.canvas-a",family:"notice-card",level:"component",theme:"light",interaction:"rest",backdrop:"canvas-a",reference:{kind:"native",image:"test-only.png"}};
 const config={name:"Test-only synthetic acceptance",goal:.9,outputDir:"runs",target:{baseUrl:"web/index.html",viewport:{width:900,height:700,deviceScaleFactor:1}},acceptance:{requireVision:false},states:[state]};
 const runDir=join(root,"runs","test-run");mkdirSync(runDir,{recursive:true});
 const source=snapshotInputs({config,projectRoot:root,bundleDir:join(runDir,"source-bundle")});
 copyEvaluationBundle({snapshot:source,projectRoot:root,bundleDir:join(runDir,"evaluation-bundle")});
 const run={id:"test-run",createdAt:"2026-09-17T00:00:00Z",batchId:"test-batch",state,executionStatus:"complete",acceptanceStatus:"accepted",candidateFingerprint:source.candidateFingerprint,compatibilityFingerprint:"test-environment",inputStable:true,score:1,metrics:{score:1,alpha:{score:1},contract:{valid:true}},evidence:{valid:true,kind:"native"},vision:{status:"not-requested"},capture:{environment:{os:"test-only"}},artifacts:{}};
 json(join(runDir,"source.json"),source);json(join(runDir,"run.json"),run);json(join(runDir,"config.json"),config);
 const batch=evaluateBatch({config,runs:[run],projectRoot:root,batchId:run.batchId});
 mkdirSync(join(root,"runs","batches","test-batch"),{recursive:true});json(join(root,"runs","batches","test-batch","acceptance.json"),batch);json(join(root,"runs","batches","test-batch","verification.json"),batch);
 return{root,runDir,run,config,source};
}
test("draft requires explicit opt-in; accepted export copies captured files rather than current source",async()=>{
 const f=fixture();try{
  await assert.rejects(exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"refused")}),/explicit --run/);
  const snapshotHash=hashFile(join(f.runDir,"source-bundle","runtime","surface.js"));
  writeFileSync(join(f.root,"runtime","surface.js"),"// current code intentionally changed\n");
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"accepted"),runIds:[f.run.id]});
  assert.equal(result.manifest.releaseStatus,"accepted");
  assert.equal(hashFile(join(result.outputDir,"runtime","surface.js")),snapshotHash);
  assert.equal(result.manifest.validatedStates.length,1);
  assert.ok(existsSync(join(result.outputDir,"examples/video/render-frames.mjs")));
  await assert.rejects(exportBundle({config:f.config,projectRoot:f.root,outputDir:result.outputDir,draft:true}),/already exists/);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
test("reject tampered source and stored acceptance; no partial export survives",async()=>{
 const f=fixture();try{
  const path=join(f.runDir,"source-bundle","runtime","surface.css");writeFileSync(path,"tampered");
  await assert.rejects(exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"bad"),runIds:[f.run.id]}),/changed or missing/);
  assert.equal(existsSync(join(f.root,"bad")),false);
 }finally{rmSync(f.root,{recursive:true,force:true});}
 const g=fixture();try{
  json(join(g.root,"runs","batches","test-batch","acceptance.json"),{accepted:false});
  await assert.rejects(exportBundle({config:g.config,projectRoot:g.root,outputDir:join(g.root,"bad"),runIds:[g.run.id]}),/Stored batch acceptance/);
 }finally{rmSync(g.root,{recursive:true,force:true});}
});
test("demo cannot be promoted by accepted export; draft keeps no validated states",async()=>{
 const f=fixture();try{
  f.run.evidence.kind="demo-seed";json(join(f.runDir,"run.json"),f.run);
  await assert.rejects(exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"bad"),runIds:[f.run.id]}),/not accepted native/);
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"draft"),draft:true});
  assert.equal(result.manifest.releaseStatus,"draft");assert.deepEqual(result.manifest.validatedStates,[]);
  assert.match(result.manifest.limitations.join(" "),/no native fidelity/);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
test("component contract records editable slots and approximation limits",()=>{
 const manifest=JSON.parse(readFileSync(join(repo,"runtime/component-manifest.json"),"utf8"));
 assert.deepEqual(validateComponentManifest(manifest),[]);
 assert.match(manifest.material.limitations.join(" "),/Liquid Glass/);
 assert.ok(validateComponentManifest({...manifest,elements:["same","same"]}).includes("Duplicate semantic element IDs"));
});
test("draft includes the union of source and research implementation roots",async()=>{
 const f=fixture();try{
  f.config.sourceRoots=["runtime","examples/website","examples/video"];
  f.config.research={implementationRoots:["web"]};
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"union-draft"),draft:true});
  for(const path of["web/index.html","runtime/surface.js","examples/website/index.html","examples/video/index.html"])assert.ok(existsSync(join(result.outputDir,path)),path);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
test("frame exporter executes the exact draft bundle and rejects changed export files",async()=>{
 const f=fixture();try{
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"draft"),draft:true});
  await assert.rejects(renderFrames({bundleRoot:result.outputDir,outputDir:join(f.root,"refused"),times:[1]}),/draft/);
  const frames=await renderFrames({bundleRoot:result.outputDir,outputDir:join(f.root,"frames"),times:[3.125,7,0,3.125],draft:true,browserChannel:process.env.PLAYWRIGHT_CHANNEL==="bundled"?null:process.env.PLAYWRIGHT_CHANNEL||"chrome"});
  assert.equal(frames.frames.length,4);assert.equal(frames.frames[0].sha256,frames.frames[3].sha256);
  assert.equal(frames.candidateFingerprint,result.manifest.candidateFingerprint);
  writeFileSync(join(result.outputDir,"runtime/surface.css"),"tampered");
  await assert.rejects(renderFrames({bundleRoot:result.outputDir,outputDir:join(f.root,"bad-frames"),times:[1],draft:true}),/changed/);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
