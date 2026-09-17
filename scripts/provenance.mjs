import { existsSync, readdirSync, lstatSync, readFileSync, mkdirSync, copyFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { scopedStates } from './scope.mjs';
import { listBehaviorInputs } from './behavior.mjs';
import { repoRoot, hashFile, fingerprint, writeJson, EVALUATOR_VERSION, within } from './core.mjs';
const ignored=new Set(['node_modules','.git','.worktrees','DerivedData','.build','runs','artifacts','dist','test-results','playwright-report']);
function walk(root,path,files){
  if(!existsSync(path))return;
  const stat=lstatSync(path);
  if(stat.isSymbolicLink())throw new Error(`Source snapshot refuses symlinks: ${path}`);
  if(stat.isDirectory()) { for(const item of readdirSync(path).sort())if(!ignored.has(item)&&!item.startsWith('.env'))walk(root,join(path,item),files); }
  else if(stat.isFile())files.push({path:relative(root,path),sha256:hashFile(path),size:stat.size});
}
export function snapshotInputs({config,projectRoot=config.__projectRoot||repoRoot,bundleDir}){
  const roots=[...new Set([...(config.sourceRoots||['web','runtime','examples/website','examples/video']),...(config.research?.implementationRoots||[])])];
  const files=[];
  for(const path of [...roots,...(config.snapshotFiles||[])]){const absolute=resolve(projectRoot,path);if(!within(projectRoot,absolute))throw new Error('Source snapshots must remain in the project.');walk(projectRoot,absolute,files);}
  const unique=[...new Map(files.map(f=>[f.path,f])).values()].sort((a,b)=>a.path.localeCompare(b.path));
  if(!unique.length&&config.mode!=='discovery')throw new Error('No implementation files found. Configure sourceRoots for the actual web target.');
  const command=(...args)=>{const r=spawnSync('git',args,{cwd:projectRoot,encoding:'utf8'});return r.status===0?r.stdout.trim():null;};
  const nativeAnchors=[...new Set(scopedStates(config,{projectRoot}).flatMap(s=>(s.nativeSource||[]).map(a=>a.file)))].map(file=>({path:file,sha256:existsSync(resolve(projectRoot,file))?hashFile(resolve(projectRoot,file)):null}));
  const comparableConfig=structuredClone(config);delete comparableConfig.outputDir;delete comparableConfig.research;
  const evaluatorFiles=['core.mjs','scope.mjs','behavior.mjs','capture.mjs','metrics.mjs','evidence.mjs','acceptance.mjs','schema.mjs','vision.mjs','experiment.mjs','provenance.mjs','coverage.mjs','verify.mjs','validate.mjs','automation/io.mjs'].filter(p=>existsSync(join(repoRoot,'scripts',p))).map(path=>({path,sha256:hashFile(join(repoRoot,'scripts',path))}));
  const schemas=[];walk(repoRoot,join(repoRoot,'schemas'),schemas);if(existsSync(join(repoRoot,'state-map.schema.json')))schemas.push({path:'state-map.schema.json',sha256:hashFile(join(repoRoot,'state-map.schema.json'))});
  const evaluationInputs=snapshotEvaluationInputs({config,projectRoot});
  const snapshot={schemaVersion:2,capturedAt:new Date().toISOString(),candidateFingerprint:fingerprint(unique.map(({path,sha256})=>({path,sha256}))),configSha256:fingerprint(comparableConfig),files:unique,bundle:'source-bundle',gitCommit:command('rev-parse','HEAD'),gitStatus:command('status','--short'),nativeAnchors,evaluationInputs,evaluationFingerprint:fingerprint(evaluationInputs),evaluationBundle:'evaluation-bundle',evaluatorVersion:EVALUATOR_VERSION,evaluatorFingerprint:fingerprint({files:evaluatorFiles,schemas}),environment:{os:os.platform(),release:os.release(),arch:os.arch(),node:process.version,lockSha256:existsSync(join(repoRoot,'package-lock.json'))?hashFile(join(repoRoot,'package-lock.json')):null}};
  if(bundleDir)copySourceBundle({snapshot,projectRoot,bundleDir});
  return snapshot;
}
export function copySourceBundle({snapshot,projectRoot,bundleDir}){
  for(const file of snapshot.files){const target=join(bundleDir,file.path);mkdirSync(dirname(target),{recursive:true});copyFileSync(resolve(projectRoot,file.path),target);if(hashFile(target)!==file.sha256)throw new Error('Source changed during snapshot.');}
}
export function inputsUnchanged({snapshot,config,projectRoot}){
  const now=snapshotInputs({config,projectRoot});
  return now.candidateFingerprint===snapshot.candidateFingerprint&&now.configSha256===snapshot.configSha256&&now.evaluatorFingerprint===snapshot.evaluatorFingerprint&&now.evaluationFingerprint===snapshot.evaluationFingerprint&&fingerprint(now.nativeAnchors)===fingerprint(snapshot.nativeAnchors);
}

/** Fingerprint external evaluation targets independently of editable implementation files. */
export function snapshotEvaluationInputs({config,projectRoot=config.__projectRoot||repoRoot}){
 const paths=new Map();
 const add=(value,kind,base=projectRoot)=>{if(typeof value!=='string'||!value)return;const absolute=resolve(base,value);const path=relative(projectRoot,absolute);if(!paths.has(path))paths.set(path,{path,kind});};
 for(const state of scopedStates(config,{projectRoot})){
  if(state.behavior)for(const path of listBehaviorInputs({state,projectRoot}))add(path,'native-behavior');
  add(state.reference?.image,'reference-image');const metadata=state.reference?.metadata||(state.reference?.image?`${state.reference.image}.json`:null);add(metadata,'reference-metadata');
  for(const anchor of state.nativeSource||[])add(anchor.file,'native-source');
  for(const frame of state.capture?.referenceFrames||[])add(frame.image,'reference-frame');
  for(const field of ['fixtureFile','fixturePath'])add(state[field],'fixture');
  if(metadata&&existsSync(resolve(projectRoot,metadata))){
   let value;
   try{value=JSON.parse(readFileSync(resolve(projectRoot,metadata),'utf8'));}catch{/* Unreadable metadata is fingerprinted; reference validation reports its parse error. */}
   if(value){
    for(const field of ['contextImage','parentImage'])add(value.capture?.[field],field,dirname(resolve(projectRoot,metadata)));
    for(const path of Object.keys(value.sourceHashes||{}))add(path,'native-source');
    const provenance=value.provenance||{};
    for(const field of ['sourceManifest','sourceImage','trace','observation']){
     const attachment=provenance[field];if(typeof attachment!=='string'||!attachment)continue;
     // Early references used sourceImage as prose. Preserve that text without
     // treating it as a file; retained attachments have concrete file paths.
     const looksLikeFile=field==='sourceManifest'||field==='observation'||existsSync(resolve(projectRoot,attachment))||/\.(png|jpe?g|webp|json|jsonl)$/i.test(attachment);
     if(!looksLikeFile)continue;
     if(isAbsolute(attachment)||!within(projectRoot,resolve(projectRoot,attachment))||/^[a-z]+:/i.test(attachment))throw new Error(`Retained provenance ${field} must be project-relative; original locations belong in provenance.originalLocations.`);
     if(existsSync(resolve(projectRoot,attachment))&&(!within(realpathSync(projectRoot),realpathSync(resolve(projectRoot,attachment)))||lstatSync(resolve(projectRoot,attachment)).isSymbolicLink()))throw new Error('Retained native provenance cannot escape through a symlink.');
     add(attachment,`native-provenance-${field}`);
    }
    if(provenance.sourceManifestSha256!==undefined){
     if(typeof provenance.sourceManifest!=='string'||!provenance.sourceManifest||!/^[a-f0-9]{64}$/i.test(provenance.sourceManifestSha256))throw new Error('Retained source manifest requires its path and SHA-256.');
     const original=resolve(projectRoot,provenance.sourceManifest);
     if(!existsSync(original)||hashFile(original)!==provenance.sourceManifestSha256)throw new Error('Retained native source manifest changed or is missing.');
    }
   }
  }
 }
 add(config.coverage?.inventory,'coverage-inventory');
 const graphEvidence=graph=>{for(const node of graph?.nodes||[])for(const evidence of node.evidence||[])add(evidence.path,'coverage-evidence');for(const unknown of graph?.unknowns||[])for(const evidence of unknown.evidence||[])add(evidence.path,'coverage-resolution');};
 graphEvidence(config.coverage);
 if(config.coverage?.inventory&&existsSync(resolve(projectRoot,config.coverage.inventory)))try{graphEvidence(JSON.parse(readFileSync(resolve(projectRoot,config.coverage.inventory),'utf8')));}catch{/* Invalid inventory is rejected by coverage. */}
 for(const value of [config.native?.fixtures,config.native?.fixtureFile,config.native?.fixturePath])add(value,'fixture');
 for(const fixture of config.fixtures||[])for(const field of ['file','path'])add(fixture[field],'fixture');
 return [...paths.values()].sort((a,b)=>a.path.localeCompare(b.path)).map(item=>{const absolute=resolve(projectRoot,item.path);if(!existsSync(absolute))return {...item,exists:false,sha256:null,size:null};if(lstatSync(absolute).isSymbolicLink()||!lstatSync(absolute).isFile())throw new Error(`Evaluation inputs must be regular files: ${absolute}`);return {...item,exists:true,sha256:hashFile(absolute),size:lstatSync(absolute).size};});
}

/** Archive comparison images, source anchors, fixtures and coverage scope without changing bytes. */
export function copyEvaluationBundle({snapshot,projectRoot,bundleDir}){
 mkdirSync(bundleDir,{recursive:true});const records=[];
 for(const input of snapshot.evaluationInputs||[]){
  if(!input.exists)continue;
  const original=resolve(projectRoot,input.path);const archivePath=within(projectRoot,original)?join('project',input.path):join('external',fingerprint(input.path).slice(0,16),input.path.split(/[\\/]/).pop());
  const destination=join(bundleDir,archivePath);mkdirSync(dirname(destination),{recursive:true});copyFileSync(original,destination);
  if(hashFile(destination)!==input.sha256)throw new Error('Evaluation input changed while archiving: '+input.path);
  records.push({...input,archivePath});
 }
 writeJson(join(bundleDir,'manifest.json'),{schemaVersion:1,evaluationFingerprint:snapshot.evaluationFingerprint,files:records},{exclusive:true});return records;
}
export function compatibilityFingerprint({config,state,evidence,capture,source}){
  return fingerprint({state,reference:evidence.fingerprint,evaluationInputs:source.evaluationFingerprint,scope:config.scope,target:config.target,environment:capture.environment,dimensions:config.dimensions,acceptance:config.acceptance,goal:config.goal,evaluator:source.evaluatorFingerprint,vision:{provider:config.vision?.provider,model:config.vision?.model,blind:config.vision?.blind}});
}
