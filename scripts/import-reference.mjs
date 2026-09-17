#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { loadConfig,parseArgs,writeJson,isMain,readPng } from './core.mjs';
import { importReference } from './evidence.mjs';
if(isMain(import.meta.url))try{
 const args=parseArgs(process.argv.slice(2),['config','state','image','metadata','force','native-commit','native-build','fixture','scale','kind','captured-at','os','platform','locale','notes','attested-by']);
 if(!args.state||!args.image)throw new Error('Required: --state ID --image PATH --metadata CAPTURE.json. Manual native imports require complete capture metadata.');
 const {config,configPath,projectRoot}=loadConfig(args.config),state=config.states.find(s=>s.id===args.state);if(!state)throw new Error(`Unknown state ${args.state}`);
 if(!args.metadata)throw new Error('A versioned --metadata capture manifest is required. Use templates/reference-metadata.template.json; build, fixture, scale and capture provenance must be explicit.');
 const metadataPath=resolve(args.metadata),metadata=JSON.parse(readFileSync(metadataPath,'utf8'));
 if(args.nativeCommit)metadata.nativeCommit=args.nativeCommit;if(args.nativeBuild)metadata.nativeBuild=args.nativeBuild;if(args.fixture)metadata.fixture=args.fixture;if(args.capturedAt)metadata.capturedAt=args.capturedAt;if(args.notes)metadata.notes=args.notes;
 if(args.scale)metadata.environment.displayScale=Number(args.scale);
 if(args.kind&&args.kind!==metadata.kind)throw new Error('--kind cannot change a capture manifest provenance classification.');
 const result=importReference({config,state,projectRoot,imagePath:resolve(args.image),metadata,metadataRoot:dirname(metadataPath),force:args.force===true});
 config.states[config.states.indexOf(state)]=result.state;writeJson(configPath,config);console.log(`Imported ${state.id}; kind=${result.metadata.kind}; revision=${result.metadata.revision}`);
}catch(e){console.error(e.message);process.exitCode=1;}
