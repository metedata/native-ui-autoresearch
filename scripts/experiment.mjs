#!/usr/bin/env node
import { existsSync, mkdirSync,copyFileSync,readFileSync } from 'node:fs';
import { dirname,join,resolve,basename } from 'node:path';
import { loadConfig,parseArgs,selectStates,timestampId,slug,writeJson,fingerprint,isMain } from './core.mjs';
import { createCaptureSession,captureState } from './capture.mjs';
import { compareScreenshots,compareSequence } from './metrics.mjs';
import { inspectReference,comparisonContract } from './evidence.mjs';
import { snapshotInputs,copySourceBundle,copyEvaluationBundle,inputsUnchanged,compatibilityFingerprint } from './provenance.mjs';
import { runVisionReview } from './vision.mjs';
import { evaluateState,evaluateBatch } from './acceptance.mjs';
import { validateConfig } from './validate.mjs';
import { writeReview } from './lib.mjs';
import { buildReport } from './report.mjs';
import { scopedStates, scopeIssues } from './scope.mjs';

export async function runExperiment({config,projectRoot=config.__projectRoot,states=scopedStates(config,{projectRoot}),label=null,visionEnabled=config.vision?.enabled===true,batchId=timestampId(),concurrency=1}){
 const scopeErrors=scopeIssues(config);if(scopeErrors.length)throw new Error(scopeErrors.join('\n'));
 const allowedStates=new Set(scopedStates(config,{projectRoot}).map(state=>state.id));if(states.some(state=>!allowedStates.has(state.id)))throw new Error('Requested comparison is outside the confirmed scope.');
 const validation=validateConfig(config,{projectRoot});if(!validation.valid)throw new Error(validation.errors.join('\n'));
 if(!states.length)throw new Error('No states configured. Discover native states and import their references first.');
 if(!/^[a-zA-Z0-9._-]+$/.test(batchId))throw new Error('Invalid batch identifier.');
 const outputDir=resolve(projectRoot,config.outputDir),batchDir=join(outputDir,'batches',batchId);mkdirSync(outputDir,{recursive:true});mkdirSync(dirname(batchDir),{recursive:true});mkdirSync(batchDir,{recursive:false});
 const source=snapshotInputs({config,projectRoot});writeJson(join(batchDir,'source.json'),source,{exclusive:true});writeJson(join(batchDir,'config.json'),config,{exclusive:true});
 const session=await createCaptureSession({config,projectRoot}),results=[];let cursor=0,visionCalls=0;
 try{
 async function worker(){for(;;){const index=cursor++;if(index>=states.length)return;const state=states[index];const id=`${batchId}-${String(index+1).padStart(3,'0')}-${slug(state.id)}`,runDir=join(outputDir,id);mkdirSync(runDir,{recursive:false});
  let metrics=null,capture=null,error=null,executionStatus='complete',vision={status:'skipped',reason:'Vision disabled; smoke evidence only.'};
  const evidence=inspectReference({config,state,projectRoot});
  const paths={nativePath:join(runDir,'native.png'),htmlPath:join(runDir,'html.png'),diffPath:join(runDir,'diff.png')};
  copySourceBundle({snapshot:source,projectRoot,bundleDir:join(runDir,'source-bundle')});copyEvaluationBundle({snapshot:source,projectRoot,bundleDir:join(runDir,'evaluation-bundle')});writeJson(join(runDir,'source.json'),source,{exclusive:true});writeJson(join(runDir,'config.json'),config,{exclusive:true});
  if(evidence.metadata)writeJson(join(runDir,'reference.json'),evidence.metadata,{exclusive:true});
  try{
   if(!existsSync(evidence.paths.image))throw new Error('Reference image missing.');copyFileSync(evidence.paths.image,paths.nativePath);
   for(const [key,name] of [['contextImage','native-context.png'],['parentImage','native-parent.png']])if(evidence.metadata?.capture?.[key]){const sourcePath=resolve(dirname(evidence.paths.metadata),evidence.metadata.capture[key]);if(existsSync(sourcePath)){copyFileSync(sourcePath,join(runDir,name));paths[key==='contextImage'?'nativeContextPath':'nativeParentPath']=join(runDir,name);}}
   capture=await captureState({config,state,outputPath:paths.htmlPath,session,projectRoot});paths.contextPath=capture.contextPath;if(capture.parentPath)paths.parentPath=capture.parentPath;
   metrics=compareScreenshots({...paths,referenceMetadata:evidence.metadata,capture,state,geometryTolerance:config.acceptance?.geometryTolerance??0.5,threshold:state.pixelThreshold??0.1});
   const contract=comparisonContract({config,state,reference:evidence,capture});metrics.contract={...metrics.contract,valid:metrics.contract.valid&&contract.valid,reasons:[...(metrics.contract.reason?[metrics.contract.reason]:[]),...contract.reasons]};metrics.contract.reason=metrics.contract.reasons.join(' ')||null;
   if(!metrics.contract.valid){metrics.score=0;metrics.scorePercent=0;}
   if(paths.nativeContextPath)metrics.context=compareScreenshots({nativePath:paths.nativeContextPath,htmlPath:paths.contextPath,diffPath:join(runDir,'context-diff.png')});
   if(paths.nativeParentPath&&paths.parentPath)metrics.parent=compareScreenshots({nativePath:paths.nativeParentPath,htmlPath:paths.parentPath,diffPath:join(runDir,'parent-diff.png')});
   if(capture.frames.length){const nativeFrames=(state.capture?.referenceFrames||[]).map((f,i)=>{const target=join(runDir,`native-frame-${i}.png`);copyFileSync(resolve(projectRoot,f.image),target);return {...f,elements:evidence.metadata?.capture?.frames?.[i]?.elements,image:target};});metrics.temporal=compareSequence({nativeFrames,htmlFrames:capture.frames.map(f=>({...f,image:join(runDir,f.image)})),outputDir:runDir});}
   if(visionEnabled){if(visionCalls++>=(config.vision?.maxCalls??Infinity))vision={status:'skipped',reason:'Vision request budget exhausted.'};else try{vision=await runVisionReview({config,state,metrics,artifacts:paths,runDir});}catch(e){vision={status:'error',reason:e.message};}}
  }catch(e){executionStatus='error';error=e.message;}
  const inputStable=inputsUnchanged({source,snapshot:source,config,projectRoot});
  const acceptance=evaluateState({config,state,metrics,vision,evidence,capture,executionStatus,inputStable});
  const run={schemaVersion:2,id,batchId,createdAt:new Date().toISOString(),label,project:config.name,state,executionStatus,acceptanceStatus:acceptance.status,acceptance,status:executionStatus==='error'?'error':!metrics?.contract.valid?'invalid-contract':'complete',error,goal:config.goal,score:metrics?.score??null,metrics,capture,vision,evidence:{valid:evidence.valid,eligible:evidence.eligible,kind:evidence.kind,reasons:evidence.reasons,revision:evidence.metadata?.revision,referenceFingerprint:evidence.fingerprint},source,candidateFingerprint:source.candidateFingerprint,compatibilityFingerprint:capture?compatibilityFingerprint({config,state,evidence,capture,source}):null,inputStable,artifacts:{native:existsSync(paths.nativePath)?'native.png':null,html:existsSync(paths.htmlPath)?'html.png':null,diff:metrics?'diff.png':null,metrics:metrics?'metrics.json':null,vision:'vision.json',source:'source.json',sourceBundle:'source-bundle',evaluationBundle:'evaluation-bundle',reference:evidence.metadata?'reference.json':null,context:capture?'context.png':null,parent:capture?.parentPath?'parent.png':null,nativeContext:paths.nativeContextPath?'native-context.png':null,nativeParent:paths.nativeParentPath?'native-parent.png':null,timeline:capture?.frames.length?'timeline.json':null,review:metrics?'review.md':null}};
  if(metrics)writeJson(join(runDir,'metrics.json'),metrics,{exclusive:true});writeJson(join(runDir,'vision.json'),vision,{exclusive:true});if(metrics)writeReview({path:join(runDir,'review.md'),state,metrics,vision,label,acceptance});writeJson(join(runDir,'run.json'),run,{exclusive:true});results.push(run);console.log(`${state.id}: ${metrics?metrics.scorePercent.toFixed(2)+'%':'n/a'} · execution ${executionStatus} · fidelity ${acceptance.status}`);
 }}
 await Promise.all(Array.from({length:Math.max(1,Math.min(8,concurrency))},worker));
 }finally{await session.close();}
 const acceptance=evaluateBatch({config,runs:results,projectRoot,batchId});writeJson(join(batchDir,'acceptance.json'),acceptance,{exclusive:true});writeJson(join(batchDir,'batch.json'),{schemaVersion:2,batchId,candidateFingerprint:source.candidateFingerprint,runIds:results.map(r=>r.id),acceptanceStatus:acceptance.status},{exclusive:true});
 await buildReport({config,outputDir,projectRoot});return {batchId,results,acceptance,outputDir};
}
if(isMain(import.meta.url))try{
 const args=parseArgs(process.argv.slice(2),['config','profile','state','family','all','vision','label','batch','concurrency','verify']);const {config,projectRoot}=loadConfig(args.config,{profile:args.profile});const result=await runExperiment({config,projectRoot,states:selectStates(config,args),label:args.label||null,batchId:args.batch||timestampId(),visionEnabled:args.vision===false?false:args.vision===true||config.vision?.enabled===true,concurrency:Number(args.concurrency||1)});
 console.log(`Batch: ${result.batchId}\nReport: ${join(result.outputDir,'index.html')}`);if(result.results.some(r=>r.executionStatus==='error'||!r.metrics?.contract?.valid||r.vision.status==='error')||(args.verify&&!result.acceptance.accepted))process.exitCode=1;
}catch(e){console.error(e.stack||e.message);process.exitCode=1;}
