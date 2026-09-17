import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { resolveFrame } from "../runtime/surface.js";
import { choreographyAt, timeline } from "../examples/video/composition.js";
import { serveDirectory } from "../runtime/server.mjs";
import { registerSurface, mountSurface } from "../runtime/core.js";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const hash=value=>createHash("sha256").update(value).digest("hex");
const channel=process.env.PLAYWRIGHT_CHANNEL||"chrome";

test("generic registry accepts an app-owned explicit-frame renderer without legacy methods",()=>{
 let frame,destroyed=false;
 const unregister=registerSurface("inspector-panel",()=>({ready:async()=>{},render:input=>{frame=structuredClone(input);},destroy:()=>{destroyed=true;}}));
 const surface=mountSurface({ownerDocument:{}},{surface:"inspector-panel"});
 surface.render({state:"expanded",props:{title:"An independent app"},time:.25});
 assert.deepEqual(frame,{state:"expanded",props:{title:"An independent app"},time:.25});
 assert.equal(surface.setState,undefined);assert.equal(surface.captureContext,undefined);
 surface.destroy();assert.equal(destroyed,true);unregister();
 assert.throws(()=>mountSurface({ownerDocument:{}},{surface:"inspector-panel"}),/Unsupported surface/);
 const remove=registerSurface("incomplete",()=>({ready:async()=>{},destroy:()=>{}}));
 assert.throws(()=>mountSurface({ownerDocument:{}},{surface:"incomplete"}),/missing render/);remove();
});

test("timeline resolves boundaries and backward seeks without history",()=>{
 const model={state:"rest",timeline};
 assert.equal(resolveFrame(model,0).state,"rest");
 assert.equal(resolveFrame(model,3).state,"editing");
 assert.equal(resolveFrame(model,5.1).state,"error");
 const first=resolveFrame(model,3.1);resolveFrame(model,7);assert.deepEqual(resolveFrame(model,3.1),first);
 assert.equal(resolveFrame(model,6.8).progress,1);
 assert.throws(()=>resolveFrame(model,-1),/nonnegative/);
 assert.throws(()=>resolveFrame({timeline:[{at:1,state:"invented"}]},1),/Invalid/);
 assert.throws(()=>choreographyAt(NaN),/Invalid/);
});

test("browser consumers share editable runtime and deterministic random seek pixels",async()=>{
 const server=await serveDirectory(root);let browser;
 try{
  browser=await chromium.launch({headless:true,...(channel==="bundled"?{}:{channel})});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto(server.url+"/examples/video/index.html?capture=1");await page.waitForFunction(()=>window.captureReady);
  async function seek(time){await page.evaluate(async t=>{window.composition.seek(t);await window.surface.ready();},time);return hash(await page.locator("#scene").screenshot({animations:"allow"}));}
  const expected=await seek(3.125);
  for(const time of[7.9,0,5.22,1.77,6.5,3.125])await seek(time);
  assert.equal(await seek(3.125),expected,"random and backward seeks produce the same pixels");
  assert.equal(await page.locator('[data-element-id="notice-input"]').isVisible(),true);
  const body=await page.evaluate(()=>{
   const surface=window.surface,element=surface.element("title");
   surface.setProps({slots:{title:"<b>Editable, not flattened</b>"}});
   surface.setState("rest");
   return {same:element===surface.element("title"),text:element.textContent,images:surface.element("notice-card").querySelectorAll("img,canvas").length};
  });
  assert.deepEqual(body,{same:true,text:"<b>Editable, not flattened</b>",images:0});
  await page.goto(server.url+"/examples/website/index.html");await page.waitForFunction(()=>window.captureReady);
  await page.getByRole("button",{name:"Edit review",exact:true}).click();
  await page.getByRole("textbox",{name:"Review message"}).fill("A real editable review.");
  await page.getByRole("button",{name:"Save",exact:true}).click();
  assert.equal(await page.locator('[data-element-id="notice-message"]').textContent(),"A real editable review.");
  assert.equal(await page.locator('[data-element-id="edit-notice"]').textContent(),"Changes saved.");
  await page.getByRole("button",{name:"Reset card",exact:true}).click();
  assert.match(await page.locator('[data-element-id="notice-message"]').textContent(),/Compare the same component/);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server.close();}
});

test("player uses a monotonic RAF clock, reaches the end, replays and pauses when hidden",async()=>{
 const server=await serveDirectory(root);let browser;
 try{
  browser=await chromium.launch({headless:true,...(channel==="bundled"?{}:{channel})});
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto(server.url+"/examples/video/index.html");await page.waitForFunction(()=>window.captureReady);
  await page.getByRole("button",{name:"Play",exact:true}).click();
  await page.waitForFunction(()=>Number(document.getElementById("scrubber").value)>.1);
  await page.getByRole("button",{name:"Pause",exact:true}).click();
  const result=await page.evaluate(()=>{
   window.composition.seek(1.2);
   const callbacks=new Map();let id=0;
   window.requestAnimationFrame=callback=>{callbacks.set(++id,callback);return id;};
   window.cancelAnimationFrame=key=>callbacks.delete(key);
   const advance=timestamp=>{const pending=[...callbacks.values()];callbacks.clear();for(const callback of pending)callback(timestamp);};
   const play=document.getElementById("play"),value=()=>({time:Number(document.getElementById("scrubber").value),label:document.getElementById("time").value,button:play.textContent});
   play.click();const earlier=performance.now()-16;advance(earlier);const first=value();
   advance(earlier+40);const progressed=value();advance(earlier+20);const regressedClock=value();
   advance(earlier+9000);const ended=value();
   play.click();advance(earlier+8990);const replay=value();advance(earlier+9040);
   const beforeHidden=value();Object.defineProperty(document,"hidden",{value:true,configurable:true});document.dispatchEvent(new Event("visibilitychange"));delete document.hidden;
   advance(earlier+20000);const hidden=value();
   let rejected=false;try{window.composition.seek(-.01);}catch{rejected=true;}
   return{first,progressed,regressedClock,ended,replay,beforeHidden,hidden,rejected,afterInvalid:value(),pending:callbacks.size};
  });
  assert.equal(result.first.time,1.2);assert.equal(result.first.button,"Pause");assert.ok(!result.first.label.startsWith("-"));
  assert.equal(result.progressed.time,1.24);assert.equal(result.regressedClock.time,1.24);
  assert.equal(result.ended.time,8);assert.equal(result.ended.button,"Play");
  assert.equal(result.replay.time,0);assert.equal(result.replay.button,"Pause");
  assert.equal(result.hidden.time,result.beforeHidden.time);assert.equal(result.hidden.button,"Play");assert.equal(result.pending,0);
  assert.equal(result.rejected,true);assert.deepEqual(result.afterInvalid,result.hidden);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server.close();}
});
