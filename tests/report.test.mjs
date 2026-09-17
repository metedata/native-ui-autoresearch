import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildReport, collectRuns, compatibleHistory, importHumanDecision, collectHumanDecisions } from "../scripts/report.mjs";
const json=(path,value)=>writeFileSync(path,JSON.stringify(value));
function run(output,id,compatibility="v1"){
 const value={id,createdAt:"2026-09-17T00:00:0"+id.slice(-1)+"Z",batchId:"batch",candidateFingerprint:"candidate",compatibilityFingerprint:compatibility,state:{id:"card.rest",family:"card",reference:{kind:"demo-seed"}},executionStatus:"complete",acceptanceStatus:"unverified",score:1,artifacts:{native:"native.png",html:"html.png",context:"context.png"}};
 mkdirSync(join(output,id),{recursive:true});json(join(output,id,"run.json"),value);return value;
}
test("gallery includes never-run states, explicit evidence and compatibility partitions",async()=>{
 const root=mkdtempSync(join(tmpdir(),"nui-report-test-"));try{
  const output=join(root,"runs");const a=run(output,"run1"),b=run(output,"run2","v2"),c=run(output,"run3","v1");
  const config={name:'Unsafe <script>project</script>',states:[a.state,{id:"card.missing",family:"card",reference:{kind:"native",image:"missing.png"}}]};
  const html=readFileSync(await buildReport({config,outputDir:output,projectRoot:root}),"utf8");
  assert.match(html,/card\.missing/);assert.match(html,/demo-seed/);assert.match(html,/never change machine decisions/);
  assert.ok(!html.includes("<title>Unsafe <script>"));assert.ok(html.includes("\\u003cscript>"));
  const runs=collectRuns(output);assert.deepEqual(compatibleHistory(runs,runs[0]).map(r=>r.id),["run1","run3"]);
  assert.equal(b.id,"run2");assert.equal(c.id,"run3");
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("human records are immutable and separate; mismatched revision cannot be imported",()=>{
 const root=mkdtempSync(join(tmpdir(),"nui-human-test-"));try{
  const current=run(root,"run1"),before=readFileSync(join(root,"run1","run.json"),"utf8");
  const decision={schemaVersion:1,runId:current.id,stateId:current.state.id,candidateFingerprint:current.candidateFingerprint,compatibilityFingerprint:current.compatibilityFingerprint,decision:"approve",reviewer:"Test reviewer",note:"Test record only",createdAt:"2026-09-17T00:00:00Z"};
  const path=importHumanDecision({decision,outputDir:root});assert.equal(importHumanDecision({decision,outputDir:root}),path);
  assert.equal(collectHumanDecisions(root,collectRuns(root)).length,1);
  assert.equal(readFileSync(join(root,"run1","run.json"),"utf8"),before);
  assert.throws(()=>importHumanDecision({decision:{...decision,candidateFingerprint:"other"},outputDir:root}),/exact run revision/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
