#!/usr/bin/env node
import { resolve,join } from 'node:path';
import { existsSync,readFileSync } from 'node:fs';
import { loadConfig,parseArgs,isMain,writeJson,fingerprint } from './core.mjs';
import { evaluateBatch } from './acceptance.mjs';
import { loadRunRecords } from './coverage.mjs';
import { snapshotInputs } from './provenance.mjs';
import { inspectReference } from './evidence.mjs';
import { collectHumanDecisions } from './report.mjs';
export { evaluateBatch } from './acceptance.mjs';
export function validateFreshBatch({config,projectRoot,runs,batchId,currentSnapshot}){
 const source=currentSnapshot||snapshotInputs({config,projectRoot}),selected=runs.filter(run=>run.batchId===batchId),reasons=[];
 for(const run of selected){
  if(run.source?.configSha256!==source.configSha256||run.candidateFingerprint!==source.candidateFingerprint)reasons.push('Current configuration/implementation differs from the evaluated candidate.');
  if(!run.source?.evaluatorFingerprint||run.source.evaluatorFingerprint!==source.evaluatorFingerprint)reasons.push('Evaluator code or schemas changed since this batch was captured.');
  if(!run.source?.evaluationFingerprint||run.source.evaluationFingerprint!==source.evaluationFingerprint)reasons.push('Native references, fixtures, source evidence or coverage inputs changed since this batch was captured.');
  if(fingerprint(run.source?.nativeAnchors||[])!==fingerprint(source.nativeAnchors))reasons.push('Native source anchors changed since this batch was captured.');
  const state=config.states.find(state=>state.id===run.state?.id);
  if(!state){reasons.push(`State ${run.state?.id} is no longer declared.`);continue;}
  const reference=inspectReference({config,state,projectRoot});
  if(!reference.valid)reasons.push(...reference.reasons.map(reason=>`${state.id}: ${reason}`));
  if(!run.evidence?.referenceFingerprint||run.evidence.referenceFingerprint!==reference.fingerprint)reasons.push(`${state.id}: selected reference revision differs from the captured reference.`);
 }
 return [...new Set(reasons)];
}
if(isMain(import.meta.url))try{
 const args=parseArgs(process.argv.slice(2),['config','profile','batch','baseline','output']);if(!args.batch)throw new Error('--batch is required; verification never combines unrelated latest runs.');
 const {config,projectRoot}=loadConfig(args.config,{profile:args.profile});const outputDir=resolve(projectRoot,config.outputDir),runs=loadRunRecords(outputDir);const baseline=args.baseline||config.acceptance?.baselineBatch;
 const result=evaluateBatch({config,runs,projectRoot,batchId:args.batch,baselineRuns:baseline?runs.filter(r=>r.batchId===baseline):[],humanDecisions:collectHumanDecisions(outputDir,runs)});
 const freshness=validateFreshBatch({config,projectRoot,runs,batchId:args.batch});
 if(freshness.length){result.accepted=false;result.status=result.acceptanceStatus='rejected';result.reasons.push(...freshness);}
 const file=resolve(projectRoot,args.output||join(outputDir,'batches',args.batch,'verification.json'));writeJson(file,result);console.log(JSON.stringify(result,null,2));if(!result.accepted)process.exitCode=1;
}catch(e){console.error(e.message);process.exitCode=1;}
