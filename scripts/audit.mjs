#!/usr/bin/env node
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { loadConfig,parseArgs,isMain,writeJson } from './core.mjs';
import { inspectReference } from './evidence.mjs';
import { buildCoverage,loadRunRecords } from './coverage.mjs';
export function auditProject({config,projectRoot}){
 const references=config.states.map(state=>{const evidence=inspectReference({config,state,projectRoot});return {stateId:state.id,kind:evidence.kind,status:!evidence.valid?'invalid':evidence.eligible?'ready':'non-authoritative',reasons:evidence.reasons,revision:evidence.metadata?.revision};});
 return {schemaVersion:2,references,coverage:buildCoverage({config,projectRoot,runs:loadRunRecords(resolve(projectRoot,config.outputDir))}),ready:references.filter(r=>r.status==='ready').length,eligible:references.length>0&&references.every(r=>r.status==='ready')};
}
if(isMain(import.meta.url))try{const args=parseArgs(process.argv.slice(2),['config','profile','output','strict']);const {config,projectRoot}=loadConfig(args.config,{profile:args.profile});const audit=auditProject({config,projectRoot});const output=resolve(projectRoot,args.output||'references/AUDIT.md');mkdirSync(dirname(output),{recursive:true});writeFileSync(output,['# Native reference audit','','Ready means valid native capture evidence, not accepted HTML fidelity.','',...audit.references.map(r=>`- **${r.stateId}: ${r.status}** (${r.kind})${r.reasons.length?' — '+r.reasons.join('; '):''}`),'',`Native references ready: ${audit.ready}/${audit.references.length}`,''].join('\n'));writeJson(output.replace(/\.md$/i,'')+'.json',audit);console.log(`Audit: ${output}`);if(args.strict&&!audit.eligible)process.exitCode=1;}catch(e){console.error(e.message);process.exitCode=1;}
