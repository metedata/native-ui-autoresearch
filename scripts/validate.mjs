#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, parseArgs, isMain, repoRoot } from './core.mjs';
import { schemaErrors } from './schema.mjs';
import { inspectReference } from './evidence.mjs';
import { validateCoverage } from './coverage.mjs';
import { scopedStates, scopeIssues } from './scope.mjs';
export function validateConfig(config,{projectRoot=config.__projectRoot||repoRoot,checkReferences=false}={}) {
 const errors=schemaErrors('state-map.schema.json',config),warnings=[];
 if(errors.length)return {valid:false,errors,warnings};
 const scopeErrors=scopeIssues(config,{allowMissingStates:config.mode==='discovery'});(config.mode==='discovery'?warnings:errors).push(...scopeErrors);
 const selected=new Set(scopedStates(config,{projectRoot}).map(state=>state.id));
 const ids=new Set();
 for(const state of config.states){if(ids.has(state.id))errors.push(`Duplicate state ID: ${state.id}`);ids.add(state.id);}
 const dimensions=new Set();for(const d of config.dimensions){if(dimensions.has(d.id))errors.push(`Duplicate dimension: ${d.id}`);dimensions.add(d.id);}
 for(const state of config.states){
  if(state.exclusion&&(!state.exclusion.reason||!state.exclusion.approvedBy))errors.push(`${state.id}: exclusions need reason and approvedBy`);
  for(const guard of state.guards||[])if(!ids.has(guard))errors.push(`${state.id}: unknown guard ${guard}`);
  for(const anchor of state.nativeSource||[])if(!existsSync(resolve(projectRoot,anchor.file)))warnings.push(`${state.id}: missing source anchor ${anchor.file}`);
  if(!selected.has(state.id))continue;
  const ref=inspectReference({config,state,projectRoot});if(!ref.valid)(checkReferences?errors:warnings).push(...ref.reasons.map(r=>`${state.id}: ${r}`));
  const regionIds=new Set();for(const region of state.regions||[]){if(!/^[a-z0-9._-]+$/.test(region.id)||regionIds.has(region.id))errors.push(`${state.id}: invalid/duplicate region ID`);regionIds.add(region.id);}
  if(state.capture?.mode==='timeline'&&!state.capture.runtimeGlobal)warnings.push(`${state.id}: using default __nativeUI timeline API`);
 }
 errors.push(...validateCoverage(config));
 return {valid:!errors.length,errors,warnings};
}
if(isMain(import.meta.url)){
 try{const args=parseArgs(process.argv.slice(2),['config','profile','strict']);const {config,projectRoot}=loadConfig(args.config,{profile:args.profile});const result=validateConfig(config,{projectRoot,checkReferences:args.strict===true});for(const x of result.warnings)console.warn(`WARN: ${x}`);for(const x of result.errors)console.error(`ERROR: ${x}`);console.log(`${result.valid?'Validation passed':'Validation failed'}: ${config.states?.length||0} states.`);if(!result.valid)process.exitCode=1;}catch(e){console.error(e.message);process.exitCode=1;}
}
