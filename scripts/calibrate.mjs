#!/usr/bin/env node
import {existsSync,readdirSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {parseArgs,writeJson,isMain,hashFile} from './core.mjs';
import {compareScreenshots} from './metrics.mjs';
export function calibrateNoise({images,outputDir}){
 if(images.length<2)throw new Error('At least two independent captures of the same controlled native state are required.');
 mkdirSync(outputDir,{recursive:true});const reference=images[0];const comparisons=images.slice(1).map((path,index)=>({image:path,sha256:hashFile(path),...compareScreenshots({nativePath:reference,htmlPath:path,diffPath:join(outputDir,`noise-${index}.png`)})}));
 const valid=comparisons.every(c=>c.contract.valid);
 return {schemaVersion:2,reference:{image:reference,sha256:hashFile(reference)},valid,comparisons,noiseFloor:{maxPixelMismatch:Math.max(...comparisons.map(c=>c.pixel?.mismatchRatio??1)),minStructuralScore:Math.min(...comparisons.map(c=>c.structural?.score??0)),minEdgeScore:Math.min(...comparisons.map(c=>c.edge?.score??0)),minAlphaScore:Math.min(...comparisons.map(c=>c.alpha?.score??0))},scope:'Repeated captures measure capture variation only. Thresholds are never changed automatically; inspect drift and fixture identity first.'};
}
if(isMain(import.meta.url))try{const args=parseArgs(process.argv.slice(2),['images','output']);if(!args.images||!args.output)throw new Error('Usage: --images capture-directory --output new-calibration-directory');const directory=resolve(args.images),outputDir=resolve(args.output);if(existsSync(outputDir))throw new Error('Calibration output already exists; preserve prior evidence.');const images=readdirSync(directory).filter(f=>f.endsWith('.png')).sort().map(f=>join(directory,f));const result=calibrateNoise({images,outputDir});writeJson(join(outputDir,'calibration.json'),result,{exclusive:true});console.log(JSON.stringify(result.noiseFloor,null,2));if(!result.valid)process.exitCode=1;}catch(e){console.error(e.message);process.exitCode=1;}
