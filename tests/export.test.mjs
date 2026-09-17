import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { exportBundle, validateComponentManifest } from "../scripts/export.mjs";
import { snapshotInputs, snapshotEvaluationInputs, copyEvaluationBundle } from "../scripts/provenance.mjs";
import { evaluateBatch } from "../scripts/acceptance.mjs";
import { hashFile } from "../scripts/core.mjs";
import { renderFrames } from "../examples/video/render-frames.mjs";
import { chromium } from "playwright";
import { serveDirectory } from "../runtime/server.mjs";
import { createHash } from "node:crypto";
const repo=resolve(dirname(fileURLToPath(import.meta.url)),".."),json=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+"\n");
function fixture({generic=false,retained=false}={}){
 const root=mkdtempSync(join(tmpdir(),"nui-export-test-"));
 if(!generic)for(const path of["runtime","web","examples/website","examples/video"])cpSync(join(repo,path),join(root,path),{recursive:true});
 if(generic){
  mkdirSync(join(root,"assets"));
  writeFileSync(join(root,"assets/surface.js"),`export function mount(container){
   const title=document.createElement('h1');title.dataset.elementId='panel-title';container.append(title);
   return {ready:async()=>document.fonts.ready,render:({state,props={},time})=>{if(!['open','closed'].includes(state)||!Number.isFinite(time)||time<0)throw new Error('Invalid frame');title.textContent=props.title||'Inspector';title.hidden=state==='closed';title.style.transform='translateX('+Math.min(time,1)*12+'px)';},destroy:()=>title.remove()};
  }`);
  writeFileSync(join(root,"assets/surface.css"),'body{margin:0;background:#eef}h1{font:24px sans-serif;padding:20px;}');
  writeFileSync(join(root,"assets/preview.html"),'<!doctype html><title>Independent inspector</title><link rel="stylesheet" href="surface.css"><div id="panel"></div><script type="module">import {mount} from "./surface.js";window.asset=mount(document.getElementById("panel"));await window.asset.ready();window.asset.render({state:"open",time:0});window.captureReady=true;</script>');
  json(join(root,"assets/manifest.json"),{schemaVersion:2,id:"inspector-assets",files:["assets/surface.js","assets/surface.css","assets/preview.html"],surfaces:[{id:"inspector",entry:"assets/surface.js",stylesheet:"assets/surface.css",states:["open","closed"],elements:["panel-title"]}],consumers:[{id:"preview",kind:"website",entry:"assets/preview.html"}],knownMismatches:[]});
 }
 const family=generic?"inspector":"notice-card";
 const state={id:family+".rest.light.canvas-a",family,level:"component",theme:"light",interaction:"rest",backdrop:"canvas-a",reference:{kind:"native",image:"test-only.png"}};
 const config={name:"Test-only synthetic acceptance",goal:.9,outputDir:"runs",target:{baseUrl:generic?"assets/preview.html":"web/index.html",viewport:{width:900,height:700,deviceScaleFactor:1}},acceptance:{requireVision:false},states:[state],...(generic?{sourceRoots:["assets"],export:{manifest:"assets/manifest.json"},scope:{status:"confirmed",confirmedBy:"Test fixture author",purpose:"video",extent:"selected",description:"Only the rest state for the test shot.",motion:"still",stateIds:[state.id]}}:{})};
 if(retained){
  mkdirSync(join(root,"references"));mkdirSync(join(root,"references/.records"));
  json(join(root,"references/.records/native-manifest.json"),{capture:{path:"/original-machine/capture.png"},testFixture:true});
  writeFileSync(join(root,"references/.records/original.png"),"synthetic original attachment bytes");
  writeFileSync(join(root,"references/.records/trace.jsonl"),'{}\n');
  json(join(root,"references/.records/observation.json"),{elements:[]});
  json(join(root,"test-only.png.json"),{provenance:{sourceManifest:"references/.records/native-manifest.json",sourceManifestSha256:hashFile(join(root,"references/.records/native-manifest.json")),sourceImage:"references/.records/original.png",trace:"references/.records/trace.jsonl",observation:"references/.records/observation.json",originalLocations:{sourceManifest:"/not-distributed/source.json",resultBundle:"/not-distributed/run.xcresult"}}});
 }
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

test("an app-owned asset exports and renders without any notice-card runtime or demo paths",async()=>{
 const f=fixture({generic:true});let browser,server;
 try{
  const originalScope=structuredClone(f.config.scope);
  // A later working configuration cannot change the accepted snapshot's claim.
  f.config.scope.description="A later unrelated scope";
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"portable"),runIds:[f.run.id]});
  assert.equal(result.manifest.releaseStatus,"accepted");
  assert.deepEqual(result.manifest.scope,originalScope);
  assert.equal(result.manifest.surfaces[0].id,"inspector");
  assert.equal(existsSync(join(result.outputDir,"runtime")),false);
  assert.equal(existsSync(join(result.outputDir,"examples")),false);
  assert.equal(existsSync(join(result.outputDir,"package.json")),false);
  assert.deepEqual(result.manifest.consumerValidation,{preview:"requires-contextual-validation"});
  assert.match(readFileSync(join(result.outputDir,"assets/preview.html"),"utf8"),/Independent inspector/);
  server=await serveDirectory(result.outputDir);
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHANNEL==="bundled"?{}:{channel:process.env.PLAYWRIGHT_CHANNEL||"chrome"})});
  const page=await browser.newPage({viewport:{width:320,height:200}}),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto(server.url+"/assets/preview.html");await page.waitForFunction(()=>window.captureReady);
  const frame=async(state,time,title)=>{
   await page.evaluate(({state,time,title})=>window.asset.render({state,time,props:{title}}),{state,time,title});
   return createHash("sha256").update(await page.screenshot()).digest("hex");
  };
  const expected=await frame("open",.25,"Editable inspector");
  await frame("closed",7,"Hidden");await frame("open",0,"Reset");await frame("open",.9,"Other");
  assert.equal(await frame("open",.25,"Editable inspector"),expected);
  assert.equal(await page.locator('[data-element-id="panel-title"]').textContent(),"Editable inspector");
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server?.close();rmSync(f.root,{recursive:true,force:true});}
});

test("minimal manifest needs only declared surface files; undeclared and missing files fail",async()=>{
 const f=fixture({generic:true});try{
  const path=join(f.root,"assets/manifest.json"),manifest={schemaVersion:2,id:"minimal",files:["assets/surface.js"],surfaces:[{id:"inspector",entry:"assets/surface.js"}]};
  json(path,manifest);
  assert.deepEqual(validateComponentManifest(manifest),[]);
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"minimal"),draft:true});
  assert.deepEqual(result.manifest.consumers,[]);
  assert.deepEqual(result.manifest.files.map(file=>file.path),["assets/manifest.json","assets/surface.js"]);
  assert.equal(existsSync(join(result.outputDir,"assets/preview.html")),false);
  assert.ok(validateComponentManifest({...manifest,surfaces:[{id:"inspector",entry:"assets/missing.js"}]}).length);
  assert.ok(validateComponentManifest({...manifest,files:["../outside.js"]}).length);
  json(path,{...manifest,files:[...manifest.files,"assets/missing.js"]});
  await assert.rejects(exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"missing"),draft:true}),/missing from candidate/);
  assert.equal(existsSync(join(f.root,"missing")),false);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});

test("accepted exports retain native provenance attachments without walking original locations",async()=>{
 const f=fixture({generic:true,retained:true});try{
  const inputs=snapshotEvaluationInputs({config:f.config,projectRoot:f.root});
  for(const file of["native-manifest.json","original.png","trace.jsonl","observation.json"])assert.ok(inputs.some(input=>input.path===`references/.records/${file}`));
  assert.equal(inputs.some(input=>input.path.includes("not-distributed")),false);
  const original=readFileSync(join(f.root,"references/.records/native-manifest.json"));
  const result=await exportBundle({config:f.config,projectRoot:f.root,outputDir:join(f.root,"retained-export"),runIds:[f.run.id]});
  const archive=join(result.outputDir,"evidence/evaluation-bundle/project/references/.records");
  assert.deepEqual(readFileSync(join(archive,"native-manifest.json")),original);
  for(const file of["original.png","trace.jsonl","observation.json"])assert.ok(existsSync(join(archive,file)));
  json(join(f.root,"references/.records/native-manifest.json"),{changed:true});
  assert.throws(()=>snapshotEvaluationInputs({config:f.config,projectRoot:f.root}),/manifest changed/);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
