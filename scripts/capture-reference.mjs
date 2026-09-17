#!/usr/bin/env node
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig,parseArgs,selectStates,writeJson } from './core.mjs';
import { captureState,createCaptureSession } from './capture.mjs';
import { demoMetadata,importReference } from './evidence.mjs';
let session,temp;
try{
 const args=parseArgs(process.argv.slice(2),['config','state','family','all','force']);const {config,configPath,projectRoot}=loadConfig(args.config);const states=selectStates(config,args);
 if(states.some(s=>s.reference.kind!=='demo-seed'))throw new Error('Demo generator cannot overwrite native/context references, including with --force. Use a separate demo state.');
 session=await createCaptureSession({config,projectRoot});temp=mkdtempSync(join(tmpdir(),'native-ui-demo-'));
 for(const state of states){const imagePath=join(temp,`${state.id}.png`),capture=await captureState({config,state,outputPath:imagePath,session,projectRoot});const metadata=demoMetadata({config,state,capture,imagePath});metadata.capture.contextImage=capture.contextPath;
 const result=importReference({config,state,projectRoot,imagePath,metadata,force:true});config.states[config.states.indexOf(state)]=result.state;console.log(`Seeded ${state.id} (demo-only).`);}
 writeJson(configPath,config);
}catch(e){console.error(e.message);process.exitCode=1;}finally{if(session)await session.close();if(temp)rmSync(temp,{recursive:true,force:true});}
