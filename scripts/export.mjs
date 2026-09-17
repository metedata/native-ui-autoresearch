#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, lstatSync, mkdirSync, copyFileSync, writeFileSync, renameSync, rmSync, realpathSync } from "node:fs";
import { join, resolve, dirname, relative, sep, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { parseArgs, loadConfig, fingerprint, hashFile, repoRoot } from "./core.mjs";
import { evaluateBatch } from "./acceptance.mjs";
import { collectRuns, collectHumanDecisions } from "./report.mjs";

function read(path){return JSON.parse(readFileSync(path,"utf8"));}
function safePath(root,path){
 if(typeof path!=="string"||isAbsolute(path)||path.split(/[\\/]/).includes(".."))throw new Error("Invalid bundle path: "+path);
 const absolute=resolve(root,path),resolvedRoot=realpathSync(root);
 if(absolute!==resolve(root)&&!absolute.startsWith(resolve(root)+sep))throw new Error("Bundle path outside root");
 if(existsSync(absolute)){const real=realpathSync(absolute);if(real!==resolvedRoot&&!real.startsWith(resolvedRoot+sep))throw new Error("Bundle symlink outside root");}
 return absolute;
}
function walk(root,path,result=[]){
 if(!existsSync(path))return result;
 const stat=lstatSync(path);if(stat.isSymbolicLink())throw new Error("Export refuses source symlinks: "+path);
 if(stat.isDirectory()){for(const name of readdirSync(path).sort())if(!["node_modules",".git",".DS_Store"].includes(name)&&!name.startsWith(".env"))walk(root,join(path,name),result);}
 else if(stat.isFile())result.push({path:relative(root,path),sha256:hashFile(path),size:stat.size});
 return result;
}
function sourceRecords(runDir,run){
 const source=read(join(runDir,"source.json"));
 if(!source.files?.length||!source.candidateFingerprint)throw new Error("Run has no reproducible source snapshot");
 const files=[...source.files].sort((a,b)=>a.path.localeCompare(b.path));
 if(fingerprint(files.map(({path,sha256})=>({path,sha256})))!==source.candidateFingerprint||source.candidateFingerprint!==run.candidateFingerprint)throw new Error("Candidate fingerprint does not match source snapshot");
 const bundle=safePath(runDir,source.bundle||"source-bundle");
 for(const file of files){const path=safePath(bundle,file.path);if(!existsSync(path)||hashFile(path)!==file.sha256)throw new Error("Source snapshot changed or missing: "+file.path);}
 return {source,bundle,files};
}
function evaluationRecords(runDir,source){
 if(!Array.isArray(source.evaluationInputs)||fingerprint(source.evaluationInputs)!==source.evaluationFingerprint)throw new Error("Evaluation input fingerprint does not match source snapshot");
 const directory=safePath(runDir,source.evaluationBundle||"evaluation-bundle"),path=join(directory,"manifest.json");
 if(!existsSync(path))throw new Error("Run is missing its archived evaluation bundle");
 const manifest=read(path);
 if(manifest.evaluationFingerprint!==source.evaluationFingerprint)throw new Error("Archived evaluation fingerprint differs");
 const expected=source.evaluationInputs.filter(input=>input.exists);
 if(manifest.files?.length!==expected.length||new Set(manifest.files.map(file=>file.path)).size!==expected.length)throw new Error("Archived evaluation inputs are incomplete");
 for(const file of manifest.files){
  const input=expected.find(item=>item.path===file.path);
  if(!input||input.sha256!==file.sha256||hashFile(safePath(directory,file.archivePath))!==file.sha256)throw new Error("Archived evaluation input changed: "+file.path);
 }
 return{directory,projectRoot:join(directory,"project"),manifest};
}
export function validateComponentManifest(manifest){
 const errors=[];
 if(!manifest||typeof manifest!=="object"||Array.isArray(manifest))return ["Asset manifest must be an object"];
 if(manifest?.schemaVersion===2){
  const validPath=value=>typeof value==="string"&&value.length>0&&!isAbsolute(value)&&!value.split(/[\\/]/).some(part=>["..",""].includes(part));
  if(typeof manifest.id!=="string"||!manifest.id)errors.push("Missing asset manifest id");
  if(!Array.isArray(manifest.files)||!manifest.files.length||manifest.files.some(file=>!validPath(file)))errors.push("Asset files must be nonempty project-relative paths");
  else if(new Set(manifest.files).size!==manifest.files.length)errors.push("Duplicate asset file paths");
  if(!Array.isArray(manifest.surfaces)||!manifest.surfaces.length)errors.push("Asset manifest requires surfaces");
  const ids=new Set();
  for(const surface of Array.isArray(manifest.surfaces)?manifest.surfaces:[]){
   if(!surface||typeof surface!=="object"){errors.push("Surface must be an object");continue;}
   if(typeof surface.id!=="string"||!surface.id||ids.has(surface.id))errors.push("Surface IDs must be nonempty and unique");ids.add(surface.id);
   for(const key of ["entry",...(surface.stylesheet?["stylesheet"]:[])])if(!validPath(surface[key])||!manifest.files?.includes(surface[key]))errors.push("Surface "+key+" must name a declared file");
   for(const key of ["states","elements"])if(surface[key]!==undefined&&(!Array.isArray(surface[key])||surface[key].some(value=>typeof value!=="string"||!value)||new Set(surface[key]).size!==surface[key].length))errors.push("Surface "+key+" must contain unique strings");
  }
  if(manifest.consumers!==undefined&&!Array.isArray(manifest.consumers))errors.push("Asset consumers must be an array");
  const consumerIds=new Set();
  for(const consumer of Array.isArray(manifest.consumers)?manifest.consumers:[]){
   if(!consumer||typeof consumer!=="object"){errors.push("Consumer must be an object");continue;}
   if(typeof consumer.id!=="string"||!consumer.id||consumerIds.has(consumer.id)||!validPath(consumer.entry)||!manifest.files?.includes(consumer.entry))errors.push("Consumer requires a unique id and declared entry file");
   consumerIds.add(consumer.id);
  }
  if(manifest.knownMismatches!==undefined&&(!Array.isArray(manifest.knownMismatches)||manifest.knownMismatches.some(value=>typeof value!=="string")))errors.push("Known mismatches must be strings");
  return errors;
 }
 if(manifest.schemaVersion!==1)errors.push("Component manifest schemaVersion must be 1");
 for(const key of ["id","version","classification"])if(typeof manifest[key]!=="string"||!manifest[key])errors.push("Missing component manifest "+key);
 if(!["editable-html","editable-svg","embedded-media","documented-approximation"].includes(manifest.classification))errors.push("Invalid component classification");
 for(const key of ["states","elements","sourceOwners","assets","fonts","validatedEnvironments","knownMismatches"])if(!Array.isArray(manifest[key]))errors.push("Component "+key+" must be an array");
 for(const key of ["slots","props","tokens","bounds","safePadding","material","runtime"])if(!manifest[key]||typeof manifest[key]!=="object")errors.push("Missing component "+key);
 if(new Set(manifest.elements||[]).size!==(manifest.elements||[]).length)errors.push("Duplicate semantic element IDs");
 for(const side of ["top","right","bottom","left"])if(!Number.isFinite(manifest.safePadding?.[side])||manifest.safePadding[side]<0)errors.push("Invalid safe padding "+side);
 return errors;
}
export async function exportBundle({config,projectRoot=config.__projectRoot||repoRoot,outputDir,runIds=[],draft=false}={}){
 if(!outputDir)throw new Error("Choose an export output directory");
 outputDir=resolve(outputDir);if(existsSync(outputDir))throw new Error("Export output already exists; choose a new revision directory");
 const runsRoot=resolve(projectRoot,config.outputDir||"runs"),all=collectRuns(runsRoot);
 runIds=(Array.isArray(runIds)?runIds:[runIds]).flatMap(value=>String(value).split(",")).filter(Boolean);
 let selected=runIds.map(id=>{const run=all.find(item=>item.id===id||item.reportKey===id);if(!run)throw new Error("Unknown run: "+id);return run;});
 if(!selected.length&&!draft)throw new Error("Accepted export requires explicit --run identifiers");
 let effectiveConfig=config,bundleRoot=projectRoot,files=[],source=null,batch=null,candidateFingerprint=null,evaluation=null;
 const humanDecisions=collectHumanDecisions(runsRoot,all);
 if(selected.length){
  const candidates=new Set(selected.map(run=>run.candidateFingerprint)),batches=new Set(selected.map(run=>run.batchId));
  if(candidates.size!==1||batches.size!==1||!selected[0].candidateFingerprint||!selected[0].batchId)throw new Error("Export runs must identify one candidate and one batch");
  candidateFingerprint=selected[0].candidateFingerprint;
  if(!draft){
   const batchRuns=all.filter(run=>run.batchId===selected[0].batchId&&run.candidateFingerprint===candidateFingerprint);
   selected=batchRuns;
   for(const run of selected)if(run.executionStatus!=="complete"||run.evidenceKind!=="native")throw new Error("Run is not accepted native evidence: "+run.id);
  }
  const firstDir=join(runsRoot,selected[0].reportKey);
  const snapshot=sourceRecords(firstDir,selected[0]);source=snapshot.source;bundleRoot=snapshot.bundle;files=snapshot.files;
  const configPath=join(firstDir,"config.json");if(!existsSync(configPath)&&!draft)throw new Error("Accepted run is missing its immutable config snapshot");
  if(existsSync(configPath))effectiveConfig=read(configPath);
  if(!draft){const comparable=structuredClone(effectiveConfig);delete comparable.outputDir;delete comparable.research;if(fingerprint(comparable)!==source.configSha256)throw new Error("Config snapshot does not match its recorded hash");}
  for(const run of selected){const dir=join(runsRoot,run.reportKey),other=sourceRecords(dir,run);if(other.source.candidateFingerprint!==candidateFingerprint)throw new Error("Mixed candidate source snapshots");if(!draft){const archive=evaluationRecords(dir,other.source);evaluation ||= archive;if(archive.manifest.evaluationFingerprint!==evaluation.manifest.evaluationFingerprint)throw new Error("Mixed evaluation scopes");}}
  if(!draft){
   const storedPath=join(runsRoot,"batches",selected[0].batchId,"acceptance.json");
   if(!existsSync(storedPath))throw new Error("Batch has no stored acceptance record");
   const stored=read(storedPath);
   if(stored.candidateFingerprint!==candidateFingerprint||fingerprint([...(stored.runIds||[])].sort())!==fingerprint(selected.map(run=>run.id).sort()))throw new Error("Stored batch acceptance does not match this exact revision");
   const verifiedPath=join(runsRoot,"batches",selected[0].batchId,"verification.json");
   if(!existsSync(verifiedPath))throw new Error("Run batch requires an accepted verification record before export");
   const verified=read(verifiedPath);
   if(!verified.accepted||verified.acceptanceStatus!=="accepted"||verified.candidateFingerprint!==candidateFingerprint||verified.configFingerprint!==fingerprint(effectiveConfig)||fingerprint([...(verified.runIds||[])].sort())!==fingerprint(selected.map(run=>run.id).sort()))throw new Error("Verification does not accept this exact revision");
   const baselineId=effectiveConfig.acceptance?.baselineBatch;
   batch=evaluateBatch({config:effectiveConfig,runs:selected.map(run=>({...run,runPath:join(runsRoot,run.reportKey,'run.json')})),projectRoot:evaluation.projectRoot,batchId:selected[0].batchId,baselineRuns:baselineId?all.filter(run=>run.batchId===baselineId):[],humanDecisions});
   if(!batch.accepted)throw new Error("Batch acceptance failed: "+batch.reasons.join("; "));
  }
 }else{
  const roots=[...new Set([...(effectiveConfig.sourceRoots||["runtime","web","examples/website","examples/video"]),...(effectiveConfig.research?.implementationRoots||[])])];
  for(const root of roots)walk(projectRoot,safePath(projectRoot,root),files);
  files=[...new Map(files.map(file=>[file.path,file])).values()].sort((a,b)=>a.path.localeCompare(b.path));
  candidateFingerprint=fingerprint(files.map(({path,sha256})=>({path,sha256})));
 }
 const runtimeRoot=effectiveConfig.export?.runtimeRoot||"runtime",componentPath=effectiveConfig.export?.manifest||join(runtimeRoot,"component-manifest.json");
 const component=read(safePath(bundleRoot,componentPath)),manifestErrors=validateComponentManifest(component);
 if(manifestErrors.length)throw new Error(manifestErrors.join("; "));
 const generic=component.schemaVersion===2;
 const declaredFiles=generic?[componentPath,...component.files]:[join(runtimeRoot,component.runtime.entry),...(component.runtime.stylesheet?[join(runtimeRoot,component.runtime.stylesheet)]:[])];
 for(const path of declaredFiles){
  safePath(bundleRoot,path);
  if(!files.some(file=>file.path===path))throw new Error("Declared asset missing from candidate snapshot: "+path);
 }
 if(generic)files=files.filter(file=>declaredFiles.includes(file.path));
 for(const file of files)if(file.path==="export-manifest.json"||file.path==="evidence"||file.path.startsWith("evidence/"))throw new Error("Source file uses reserved export path: "+file.path);
 const tmp=outputDir+".tmp-"+randomUUID();mkdirSync(dirname(outputDir),{recursive:true});mkdirSync(tmp);
 try{
  for(const file of files){const original=safePath(bundleRoot,file.path),target=safePath(tmp,file.path);mkdirSync(dirname(target),{recursive:true});copyFileSync(original,target);if(hashFile(target)!==file.sha256)throw new Error("Source changed during export");}
  mkdirSync(join(tmp,"evidence"));
  for(const run of selected){
   const dir=join(tmp,"evidence",run.reportKey);mkdirSync(dir);
   for(const file of ["run.json","source.json","config.json","reference.json","metrics.json","vision.json"]){const original=join(runsRoot,run.reportKey,file);if(existsSync(original))copyFileSync(original,join(dir,file));}
   const runRoot=join(runsRoot,run.reportKey);
   const artifacts=new Set([...Object.values(run.artifacts||{}),...(run.capture?.frames||[]).map(frame=>frame.image)].filter(Boolean));
   if(run.capture?.behavior?.path){
    artifacts.add(run.capture.behavior.path);
    const behavior=read(safePath(runRoot,run.capture.behavior.path));
    for(const step of behavior.steps||[])for(const attachment of [step.beforeImage,step.afterImage])if(attachment?.path)artifacts.add(attachment.path);
   }
   for(const artifact of artifacts){const original=safePath(runRoot,artifact);if(existsSync(original)&&lstatSync(original).isFile()){const target=safePath(dir,artifact);mkdirSync(dirname(target),{recursive:true});copyFileSync(original,target);}}
  }
  if(batch)writeFileSync(join(tmp,"evidence","batch-acceptance.json"),JSON.stringify(batch,null,2)+"\n");
  if(batch)copyFileSync(join(runsRoot,"batches",selected[0].batchId,"verification.json"),join(tmp,"evidence","verification.json"));
  if(evaluation){for(const file of walk(evaluation.directory,evaluation.directory)){const target=safePath(join(tmp,"evidence"),"evaluation-bundle/"+file.path);mkdirSync(dirname(target),{recursive:true});copyFileSync(safePath(evaluation.directory,file.path),target);}}
  for(const decision of humanDecisions.filter(item=>selected.some(run=>run.id===item.runId))){const path=safePath(tmp,"evidence/"+decision.record);mkdirSync(dirname(path),{recursive:true});copyFileSync(safePath(runsRoot,decision.record),path);}
  // Demo helpers remain backward compatible, but an app-owned bundle needs no
  // particular website, video renderer, runtime directory or package manager.
  if(!generic){
   const packagePath=join(repoRoot,"node_modules/playwright/package.json"),playwrightVersion=existsSync(packagePath)?read(packagePath).version:null;
   const has=path=>files.some(file=>file.path===path),scripts={},dependencies={};
   if(has("runtime/server.mjs")&&!has("serve.mjs")){
    scripts.serve="node serve.mjs";
    writeFileSync(join(tmp,"serve.mjs"),'import { serveDirectory } from "./runtime/server.mjs";\nimport {fileURLToPath} from "node:url";\nconst server=await serveDirectory(fileURLToPath(new URL(".",import.meta.url)),{port:Number(process.env.PORT||4173)});console.log(server.url);\n');
   }
   if(has("examples/video/render-frames.mjs")){scripts.frames="node examples/video/render-frames.mjs";if(playwrightVersion)dependencies.playwright=playwrightVersion;}
   if(!has("package.json"))writeFileSync(join(tmp,"package.json"),JSON.stringify({name:"native-ui-asset-export",private:true,type:"module",scripts,dependencies},null,2)+"\n");
   if(!has("index.html"))writeFileSync(join(tmp,"index.html"),'<!doctype html><meta charset="utf-8"><title>Native UI asset export</title><h1>'+component.id.replace(/[<>&]/g,"")+'</h1><p>'+(draft?"Draft · native fidelity unverified":"Accepted native comparison revision · see exact validation scope")+'</p><p>'+[...["examples/website/index.html","examples/video/index.html"].filter(has).map(path=>'<a href="'+path+'">'+path+'</a>'),'<a href="export-manifest.json">Manifest and limitations</a>'].join(' · ')+'</p>');
  }
  const exportFiles=walk(tmp,tmp);
  const consumers=generic?(component.consumers||[]):[...["website","video"].filter(kind=>files.some(file=>file.path===`examples/${kind}/index.html`)).map(kind=>({id:kind,kind,entry:`examples/${kind}/index.html`}))];
  const manifest={schemaVersion:1,id:"export-"+candidateFingerprint.slice(0,16)+"-"+(draft?"draft":"accepted"),createdAt:new Date().toISOString(),releaseStatus:draft?"draft":"accepted",scope:effectiveConfig.scope?structuredClone(effectiveConfig.scope):null,candidateFingerprint,sourceSnapshot:source?{candidateFingerprint:source.candidateFingerprint,configSha256:source.configSha256,evaluatorVersion:source.evaluatorVersion}:null,batchId:selected[0]?.batchId||null,runIds:selected.map(run=>run.id),validatedStates:draft?[]:selected.map(run=>({id:run.state.id,compatibilityFingerprint:run.compatibilityFingerprint,environment:run.capture?.environment||source.environment,evidenceKind:run.evidenceKind})),component,surfaces:generic?component.surfaces:[{id:component.id,entry:join(runtimeRoot,component.runtime.entry),states:component.states,elements:component.elements}],consumers,consumerValidation:Object.fromEntries(consumers.map(consumer=>[consumer.id,"requires-contextual-validation"])),files:exportFiles,limitations:[...(component.knownMismatches||[]),...(component.material?.limitations||[]),...(draft?["Explicit draft export; no native fidelity acceptance."]:[])]};
  writeFileSync(join(tmp,"export-manifest.json"),JSON.stringify(manifest,null,2)+"\n");
  renameSync(tmp,outputDir);return {outputDir,manifest};
 }catch(error){rmSync(tmp,{recursive:true,force:true});throw error;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=parseArgs(process.argv.slice(2),["config","profile","output","run","draft"]);
 const {config,projectRoot}=loadConfig(args.config||"ui-research.config.json",{profile:args.profile});
 const result=await exportBundle({config,projectRoot,outputDir:args.output,runIds:args.run||[],draft:args.draft===true});
 console.log(result.manifest.releaseStatus+" export: "+result.outputDir);
}
