#!/usr/bin/env node
import { mkdirSync, existsSync, writeFileSync, readFileSync, realpathSync } from "node:fs";
import { resolve, dirname, join, sep, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { serveDirectory } from "../../runtime/server.mjs";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
export async function renderFrames({bundleRoot,outputDir,times,fps=30,duration=8,viewport={width:1280,height:720},deviceScaleFactor=1,browserChannel="chrome",draft=false}){
 if(!Number.isFinite(fps)||fps<=0||fps>120||!Number.isFinite(duration)||duration<0)throw new Error("Invalid frame rate or duration");
 if(![viewport.width,viewport.height].every(value=>Number.isInteger(value)&&value>0&&value<=16384)||!Number.isFinite(deviceScaleFactor)||deviceScaleFactor<.25||deviceScaleFactor>4)throw new Error("Invalid render dimensions or scale");
 if(!times)times=Array.from({length:Math.ceil(duration*fps)},(_,i)=>i/fps);
 if(!Array.isArray(times)||!times.length||times.length>100000||times.some(time=>!Number.isFinite(time)||time<0))throw new Error("Invalid frame sample times");
 if(existsSync(outputDir))throw new Error("Frame output already exists");
 const manifestPath=join(bundleRoot,"export-manifest.json");
 if(!existsSync(manifestPath)&&!draft)throw new Error("Render an identified export, or explicitly pass --draft");
 const exported=existsSync(manifestPath)?JSON.parse(readFileSync(manifestPath,"utf8")):null;
 if(exported?.releaseStatus!=="accepted"&&!draft)throw new Error("This export is a draft; pass --draft for smoke frames");
 for(const file of exported?.files||[]){
  if(typeof file.path!=="string"||isAbsolute(file.path)||file.path.split(/[\\/]/).includes(".."))throw new Error("Invalid export file path");
  const root=realpathSync(bundleRoot),path=realpathSync(resolve(bundleRoot,file.path));
  if(!path.startsWith(root+sep))throw new Error("Export file escapes bundle");
  if(hash(readFileSync(path))!==file.sha256)throw new Error("Export file changed: "+file.path);
 }
 const server=await serveDirectory(bundleRoot);let browser;
 try{
  browser=await chromium.launch({headless:true,...(browserChannel?{channel:browserChannel}:{})});
  const page=await browser.newPage({viewport,deviceScaleFactor});
  await page.goto(server.url+"/examples/video/index.html?capture=1");await page.waitForFunction(()=>window.captureReady===true);
  mkdirSync(outputDir,{recursive:true});const frames=[];
  for(let index=0;index<times.length;index++){
   const time=times[index],frame=await page.evaluate(time=>window.composition.seek(time),time);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const filename=String(index).padStart(6,"0")+".png",bytes=await page.locator("#scene").screenshot({path:join(outputDir,filename),animations:"allow"});
   frames.push({index,time,file:filename,sha256:hash(bytes),frame});
  }
  const manifest={schemaVersion:1,kind:"derived-video-frames",releaseStatus:exported?.releaseStatus||"draft",nativeMotionValidation:"unverified",sourceExport:exported?.id||null,candidateFingerprint:exported?.candidateFingerprint||null,fps,duration,viewport,deviceScaleFactor,browser:browser.version(),times,frames};
  writeFileSync(join(outputDir,"frames.json"),JSON.stringify(manifest,null,2)+"\n");return manifest;
 }finally{await browser?.close();await server.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const options={};for(let i=2;i<process.argv.length;i++){const name=process.argv[i];if(!["--root","--output","--times","--fps","--duration","--width","--height","--scale","--browser","--draft"].includes(name))throw new Error("Unknown flag "+name);options[name.slice(2)]=name==="--draft"?true:process.argv[++i];}
 const bundleRoot=resolve(options.root||join(dirname(fileURLToPath(import.meta.url)),"../.."));
 const manifest=await renderFrames({bundleRoot,outputDir:resolve(options.output||"frames"),times:options.times?.split(",").map(Number),fps:Number(options.fps||30),duration:Number(options.duration||8),viewport:{width:Number(options.width||1280),height:Number(options.height||720)},deviceScaleFactor:Number(options.scale||1),browserChannel:options.browser||"chrome",draft:!!options.draft});
 console.log("Rendered "+manifest.frames.length+" frames to "+resolve(options.output||"frames"));
}
