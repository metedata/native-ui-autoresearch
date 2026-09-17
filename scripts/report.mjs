#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, isAbsolute, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { loadConfig, parseArgs, repoRoot } from "./lib.mjs";
import { buildCoverage } from "./coverage.mjs";
import { scopeSummary, scopedStates } from "./scope.mjs";

const toolRoot=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const readJson=path=>JSON.parse(readFileSync(path,"utf8"));
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
function artifactPath(folder,path){
 if(!path||typeof path!=="string"||isAbsolute(path)||path.split(/[\\/]/).includes("..")||/^[a-z]+:/i.test(path))return null;
 return [folder,...path.split("/")].map(encodeURIComponent).join("/");
}
export function collectRuns(outputDir){
 if(!existsSync(outputDir))return [];
 const runs=[];
 for(const entry of readdirSync(outputDir,{withFileTypes:true})){
  if(!entry.isDirectory()||!existsSync(join(outputDir,entry.name,"run.json")))continue;
  try{
   const run=readJson(join(outputDir,entry.name,"run.json"));
   run.reportArtifacts=Object.fromEntries(Object.entries(run.artifacts||{}).map(([key,path])=>[key,artifactPath(entry.name,path)]));
   run.reportRecord=artifactPath(entry.name,"run.json");run.reportKey=entry.name;
   run.evidenceKind=run.evidence?.kind||run.state?.reference?.kind||"unknown";
   run.executionStatus ||= run.status||"unknown";run.acceptanceStatus ||= "unverified";
   run.compatibilityGroup=run.compatibilityFingerprint||"legacy-unverified:"+entry.name;
   runs.push(run);
  }catch(error){console.warn("Skipping unreadable run "+entry.name+": "+error.message);}
 }
 return runs.sort((a,b)=>String(a.createdAt||a.id).localeCompare(String(b.createdAt||b.id)));
}
export function compatibleHistory(runs,run){return runs.filter(candidate=>candidate.state?.id===run.state?.id&&candidate.compatibilityGroup===run.compatibilityGroup);}
export function validateHumanDecision(decision,runs){
 const errors=[],run=runs.find(item=>item.id===decision.runId);
 if(decision.schemaVersion!==1)errors.push("schemaVersion must be 1");
 if(!["approve","request-changes","defer"].includes(decision.decision))errors.push("Invalid human decision");
 if(typeof decision.reviewer!=="string"||!decision.reviewer.trim())errors.push("A named reviewer is required");
 if(typeof decision.note!=="string"||!decision.note.trim())errors.push("A review note is required");
 if(!run)errors.push("The run does not exist");
 if(run&&(!run.candidateFingerprint||!run.compatibilityFingerprint))errors.push("The run lacks an identified candidate and comparison revision");
 if(run&&(decision.stateId!==run.state?.id||decision.candidateFingerprint!==run.candidateFingerprint||decision.compatibilityFingerprint!==run.compatibilityFingerprint))errors.push("Decision does not identify the exact run revision");
 if(!Number.isFinite(Date.parse(decision.createdAt)))errors.push("A valid creation timestamp is required");
 return errors;
}
export function importHumanDecision({decision,outputDir,runs=collectRuns(outputDir)}){
 const errors=validateHumanDecision(decision,runs);if(errors.length)throw new Error(errors.join("; "));
 const serialized=JSON.stringify(decision,null,2)+"\n",digest=createHash("sha256").update(serialized).digest("hex");
 const directory=join(outputDir,"human-decisions");mkdirSync(directory,{recursive:true});
 const path=join(directory,digest+".json");if(!existsSync(path))writeFileSync(path,serialized,{flag:"wx"});return path;
}
export function collectHumanDecisions(outputDir,runs){
 const directory=join(outputDir,"human-decisions");if(!existsSync(directory))return [];
 return readdirSync(directory).filter(name=>name.endsWith(".json")).flatMap(name=>{
  try{const decision=readJson(join(directory,name));return validateHumanDecision(decision,runs).length?[]:[{...decision,record:"human-decisions/"+encodeURIComponent(name)}];}catch{return [];}
 });
}
export async function buildReport({config,outputDir,projectRoot=repoRoot}){
 mkdirSync(outputDir,{recursive:true});
 const runs=collectRuns(outputDir),coverage=buildCoverage({config,runs,projectRoot});
 const inScope=new Set(scopedStates(config,{projectRoot}).map(state=>state.id));
 const states=(config.states||[]).map(state=>({...state,inScope:inScope.has(state.id),referenceAvailable:!!state.reference?.image&&existsSync(resolve(projectRoot,state.reference.image))}));
 const stateIds=new Set(states.map(state=>state.id));
 for(const node of coverage.nodes||[])if(node.type==="state"&&!stateIds.has(node.stateId||node.id)){states.push({id:node.stateId||node.id,family:node.family||"discovered",level:"state",inScope:node.inScope!==false,referenceAvailable:!!node.referenceAvailable});stateIds.add(node.stateId||node.id);}
 for(const run of runs)if(run.state?.id&&!states.some(state=>state.id===run.state.id))states.push({...run.state,legacy:true});
 const data={scope:scopeSummary(config,{projectRoot}),project:config.name,goal:config.goal,generatedAt:new Date().toISOString(),states,runs,coverage,humanDecisions:collectHumanDecisions(outputDir,runs)};
 const serialized=JSON.stringify(data).replaceAll("<","\\u003c").replaceAll("\u2028","\\u2028").replaceAll("\u2029","\\u2029");
 const css=readFileSync(join(toolRoot,"runtime/gallery.css"),"utf8"),client=readFileSync(join(toolRoot,"runtime/gallery.js"),"utf8");
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeHtml(config.name)+' — evidence gallery</title><style>'+css+'</style></head><body><header class="topbar"><strong id="project"></strong><small id="generated"></small></header><section class="coverage"><div class="coverage-top"><strong id="coverageSummary"></strong><p id="coverageScope" class="muted"></p></div><details><summary>Coverage dimensions, discovered surfaces, and unknowns</summary><div id="coverageDimensions"></div><ul id="unknowns"></ul><table><tbody id="inventoryRows"></tbody></table></details></section><div class="layout"><aside><div class="filters"><input id="search" aria-label="Search states" placeholder="Search states"><select id="family" aria-label="Family"><option value="">All families</option></select><select id="status" aria-label="Acceptance"><option value="">All decisions</option><option>accepted</option><option>rejected</option><option>unverified</option><option>missing</option><option value="out-of-scope">outside scope</option></select><select id="evidence" aria-label="Evidence"><option value="">All evidence</option><option>native</option><option>demo-seed</option><option>context-only</option><option>unknown</option></select></div><div id="stateList"></div></aside><main id="detail"></main></div><script>const DATA='+serialized+';\n'+client+'</script></body></html>';
 const outputPath=join(outputDir,"index.html");writeFileSync(outputPath,html);return outputPath;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=parseArgs(process.argv.slice(2),["config","profile","importDecision"]);const loaded=loadConfig(args.config||"ui-research.config.json",{profile:args.profile}),projectRoot=loaded.projectRoot||repoRoot,outputDir=resolve(projectRoot,loaded.config.outputDir||"runs");
 if(args.importDecision)console.log("Human record: "+importHumanDecision({decision:readJson(resolve(args.importDecision)),outputDir}));
 console.log("Report: "+await buildReport({config:loaded.config,outputDir,projectRoot}));
}
