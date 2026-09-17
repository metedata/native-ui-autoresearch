import { createServer } from 'node:http';
import { existsSync, readFileSync, realpathSync, mkdirSync } from 'node:fs';
import { dirname, extname, resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { chromium, firefox, webkit } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { fingerprint, repoRoot, resolveTargetUrl, within, writeJson } from './core.mjs';
import { recordBehavior } from './behavior.mjs';

export async function serveProject(projectRoot, forbidden = []) {
  const root = realpathSync(projectRoot);
  const deny = new Set(forbidden.map(p => resolve(root, p)));
  const mime = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml', '.woff2':'font/woff2' };
  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = resolve(root, '.' + decodeURIComponent(url.pathname));
      if (!within(root, path) || /(^|\/)\.(git|env|revisions)(\/|$)/.test(url.pathname) || deny.has(path)) { res.writeHead(403); res.end(); return; }
      const actual = realpathSync(path);
      if (!within(root, actual)) throw new Error('Path outside project.');
      res.writeHead(200, { 'Content-Type': mime[extname(actual)] || 'application/octet-stream', 'Cache-Control':'no-store' }); res.end(readFileSync(actual));
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(ok => server.close(ok)) };
}

export async function createCaptureSession({ config, projectRoot = config.__projectRoot || repoRoot }) {
  const engine = config.target.browserEngine || 'chromium';
  const launch = { headless: true };
  if (config.target.browserChannel) launch.channel = config.target.browserChannel;
  if (process.env.NATIVE_UI_BROWSER_CHANNEL === 'chromium') delete launch.channel;
  else if (process.env.NATIVE_UI_BROWSER_CHANNEL) launch.channel = process.env.NATIVE_UI_BROWSER_CHANNEL;
  const browser = await ({ chromium, firefox, webkit })[engine].launch(launch);
  let server;
  if (!/^[a-z]+:/i.test(config.target.baseUrl) || config.target.baseUrl.startsWith('file:')) server = await serveProject(projectRoot, config.states.map(s => s.reference.image));
  return { browser, server, engine, projectRoot, async close() { await browser.close(); if (server) await server.close(); } };
}
export function expandedBounds(bounds, padding = 0, viewport) {
  const p = typeof padding === 'number' ? { top:padding,right:padding,bottom:padding,left:padding } : { top:0,right:0,bottom:0,left:0,...padding };
  const clip = { x:bounds.x-p.left, y:bounds.y-p.top, width:bounds.width+p.left+p.right, height:bounds.height+p.top+p.bottom };
  if (clip.x < 0 || clip.y < 0 || clip.x+clip.width > viewport.width+0.01 || clip.y+clip.height > viewport.height+0.01) throw new Error('Visual capture bounds exceed viewport. Increase viewport or adjust layout; effects must not be clipped silently.');
  return { clip, padding:p };
}
async function applyActions(page, actions = []) {
  for (const action of actions) {
    const locator = action.selector ? page.locator(action.selector) : null;
    if (locator && await locator.count() !== 1) throw new Error(`Action target must be unique: ${action.selector}`);
    switch (action.type) {
      case 'hover': await locator.hover(); break;
      case 'click': await locator.click(); break;
      case 'focus': await locator.focus(); break;
      case 'fill': await locator.fill(String(action.value)); break;
      case 'press': await (locator || page.keyboard).press(String(action.value)); break;
      case 'check': await locator.setChecked(Boolean(action.value)); break;
      case 'select': await locator.selectOption(String(action.value)); break;
      case 'scroll': await locator.evaluate((el, value) => el.scrollTo(value.x || 0,value.y || 0), action.value || {x:action.x,y:action.y}); break;
      case 'drag': await locator.dragTo(page.locator(action.target)); break;
      case 'assert': {
        const result=await assertions(page,[{selector:action.selector,expected:action.expected||action.value||{visible:true}}]);
        if(result.some(check=>!check.passed))throw new Error(`Action assertion failed: ${action.selector}`);
        break;
      }
      default: throw new Error(`Unsupported browser action: ${action.type}`);
    }
  }
}
async function assertions(page, specs = []) {
  const results = [];
  for (const spec of specs) {
    const locator = page.locator(spec.selector), count = await locator.count();
    const actual = count === 1 ? await locator.evaluate(el => ({ text:el.textContent?.trim(),value:el.value,visible:el.getClientRects().length > 0,disabled:!!el.disabled,checked:!!el.checked,tag:el.tagName.toLowerCase() })) : {count};
    const expected = spec.expected || Object.fromEntries(Object.entries(spec).filter(([key]) => key !== 'selector'));
    const passed = count === 1 && Object.entries(expected).every(([key,value]) => actual[key] === value);
    results.push({ selector:spec.selector,expected,actual,passed });
  }
  return results;
}
function imageDifference(a,b) {
  const x=PNG.sync.read(a), y=PNG.sync.read(b);
  if (x.width!==y.width || x.height!==y.height) return 1;
  return pixelmatch(x.data,y.data,null,x.width,x.height,{threshold:0.02,includeAA:true})/(x.width*x.height);
}

export async function captureState({ config, state, outputPath, session, projectRoot = config.__projectRoot || repoRoot }) {
  const own = !session;
  session ||= await createCaptureSession({config,projectRoot});
  let context;
  try {
    const viewport = config.target.viewport;
    const reducedMotion = config.target.reducedMotion || 'no-preference';
    context = await session.browser.newContext({ viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:viewport.deviceScaleFactor,colorScheme:state.theme,reducedMotion,locale:config.target.locale || 'en-US',timezoneId:config.target.timezoneId || 'UTC' });
    const page=await context.newPage();page.setDefaultTimeout(config.target.timeoutMs || 15000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    if(config.target.frozenTime) await page.clock.setFixedTime(new Date(config.target.frozenTime));
    await page.addInitScript(seed=>{let n=seed;Math.random=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};},parseInt(fingerprint(config.target.seed ?? 1).slice(0,8),16));
    let url=resolveTargetUrl(config,state);
    if(session.server && url.startsWith('file:')) {const u=new URL(url);url=`${session.server.origin}/${relative(projectRoot,fileURLToPath(u)).split('/').map(encodeURIComponent).join('/')}${u.search}${u.hash}`;}
    if(config.target.allowedOrigins) await context.route('**/*',route=>{const u=new URL(route.request().url());return ['data:','blob:'].includes(u.protocol)||u.origin===new URL(url).origin||config.target.allowedOrigins.includes(u.origin)?route.continue():route.abort();});
    await page.goto(url,{waitUntil:'load'});
    if(state.readySelector) await page.locator(state.readySelector).waitFor({state:'visible'});
    const global=state.capture?.runtimeGlobal || '__nativeUI';
    await page.evaluate(async ({name,timeout})=>{const api=window[name];if(api?.ready){let timer;try{await Promise.race([api.ready(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Runtime ready() exceeded deadline')),timeout);})]);}finally{clearTimeout(timer);}}},{name:global,timeout:config.target.timeoutMs||15000});
    await applyActions(page,state.actions);
    const mode=state.capture?.mode || config.target.mode || 'still';
    const phase=state.capture?.time ?? 0;
    if(mode==='timeline') await page.evaluate(async ({global,phase})=>{if(typeof window[global]?.seek!=='function')throw new Error('Timeline capture requires an explicit seek() API.');await window[global].seek(phase);},{global,phase});
    const locator=page.locator(state.selector);
    if(await locator.count()!==1)throw new Error(`Capture selector must match exactly one element: ${state.selector}`);
    await locator.waitFor({state:'visible'});
    const bounds=await locator.boundingBox();
    if(!bounds)throw new Error('Capture target has no visible bounds.');
    const {clip,padding}=expandedBounds(bounds,state.capture?.padding ?? 0,viewport);
    const screenshotOptions={clip,animations:mode==='timeline'?'allow':config.target.captureAnimations || 'disabled',caret:'hide',scale:'device',omitBackground:state.capture?.omitBackground || false};
    const stable={frames:2,maxSamples:12,intervalMs:80,maxMismatchRatio:0,...config.target.stabilization};
    let last,consecutive=0,samples=0,maxDifference=0,final;
    for(;samples<stable.maxSamples;samples++) {
      const current=await page.screenshot(screenshotOptions);
      const difference=last?imageDifference(last,current):1;maxDifference=Math.max(maxDifference,last?difference:0);
      consecutive=last&&difference<=stable.maxMismatchRatio?consecutive+1:1;
      last=current;final=current;
      if(consecutive>=stable.frames)break;
      await new Promise(ok=>setTimeout(ok,stable.intervalMs));
    }
    if(consecutive<stable.frames)throw new Error(`Capture did not stabilize after ${stable.maxSamples} samples. Freeze dynamic content or use a deterministic timeline.`);
    const finalBounds=await locator.boundingBox();
    if(!finalBounds||['x','y','width','height'].some(key=>Math.abs(finalBounds[key]-bounds[key])>0.01))throw new Error('Capture target geometry changed during stabilization; fixed crop no longer describes the target.');
    mkdirSync(dirname(outputPath),{recursive:true});
    const {writeFileSync}=await import('node:fs');writeFileSync(outputPath,final);
    const contextPath=join(dirname(outputPath),'context.png');
    await page.screenshot({path:contextPath,animations:screenshotOptions.animations,caret:'hide',scale:'device',omitBackground:screenshotOptions.omitBackground});
    let parentBounds=null,parentPath=null;
    if(state.capture?.parentSelector) {
      const parent=page.locator(state.capture.parentSelector);
      if(await parent.count()!==1)throw new Error('Parent capture selector must be unique.');
      parentBounds=await parent.boundingBox();parentPath=join(dirname(outputPath),'parent.png');
      await parent.screenshot({path:parentPath,animations:screenshotOptions.animations,caret:'hide',scale:'device'});
    }
    const observed=await page.evaluate(({selector,global})=>{
      const root=document.querySelector(selector), elements={};
      for(const el of [root,...root.querySelectorAll('[data-element-id]')]){const id=el.dataset.elementId||el.dataset.captureId;if(!id)continue;const r=el.getBoundingClientRect(),s=getComputedStyle(el);elements[id]={bounds:{x:r.x,y:r.y,width:r.width,height:r.height},text:el.textContent.trim(),role:el.getAttribute('role')||el.tagName.toLowerCase(),font:{family:s.fontFamily,size:s.fontSize,weight:s.fontWeight,lineHeight:s.lineHeight},icon:el.dataset.symbol||el.dataset.icon||null};}
      return {elements,runtime:window[global]?.captureContext?.()||null,fonts:[...document.fonts].map(f=>({family:f.family,status:f.status,weight:f.weight})),accessibility:{reduceMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,reduceTransparency:matchMedia('(prefers-reduced-transparency: reduce)').matches,increaseContrast:matchMedia('(prefers-contrast: more)').matches},bodyState:document.body.dataset.state};
    },{selector:state.selector,global});
    for(const [key,expected] of Object.entries(config.target.expectedRuntime||{}))if(!observed.runtime||!Object.hasOwn(observed.runtime,key)||fingerprint(observed.runtime[key])!==fingerprint(expected))throw new Error(`Runtime environment assertion failed: ${key}`);
    const requiredFonts=config.target.fontInventory||[];
    const normalizeFont=value=>String(value).replace(/["']/g,'').trim().toLowerCase();
    for(const family of requiredFonts)if(!observed.fonts.some(font=>normalizeFont(font.family)===normalizeFont(family)&&font.status==='loaded'))throw new Error(`Required bundled font is not loaded: ${family}. System font aliases require separate environment validation.`);
    const actualEnvironment={os:`${os.platform()} ${os.release()}`,browser:`${session.engine} ${session.browser.version()}`,arch:os.arch(),node:process.version,displayScale:viewport.deviceScaleFactor,locale:config.target.locale||'en-US',colorSpace:config.target.colorSpace||'srgb'};
    for(const [key,expected] of Object.entries(config.target.expectedEnvironment||{}))if(!Object.hasOwn(actualEnvironment,key)||fingerprint(actualEnvironment[key])!==fingerprint(expected))throw new Error(`Rendering environment assertion failed: ${key}`);
    const checks=await assertions(page,state.assertions || []);
    const frames=[];
    for(const time of state.capture?.frames || []){
      await page.evaluate(async({global,time})=>{if(!window[global]?.seek)throw new Error('Frame sequence requires seek().');await window[global].seek(time);},{global,time});
      const file=`frame-${String(frames.length).padStart(4,'0')}.png`;
      await page.screenshot({...screenshotOptions,animations:'allow',path:join(dirname(outputPath),file)});
      const elements=await page.evaluate(selector=>{const root=document.querySelector(selector),out={};for(const element of [root,...root.querySelectorAll('[data-element-id]')]){const id=element.dataset.elementId||element.dataset.captureId;if(!id)continue;const r=element.getBoundingClientRect();out[id]={bounds:{x:r.x,y:r.y,width:r.width,height:r.height},visible:element.getClientRects().length>0};}return out;},state.selector);
      frames.push({time,image:file,elements});
    }
    if(frames.length)writeJson(join(dirname(outputPath),'timeline.json'),{phase,frames});
    let behavior=null;
    if(state.behavior){
      // Replay starts at the declared route in a new page, independently of the
      // still/timeline seeks above. Its first step asserts the native baseline.
      const behaviorPage=await context.newPage();behaviorPage.setDefaultTimeout(config.target.timeoutMs||15000);
      behaviorPage.on('pageerror',error=>errors.push(error.message));
      try{
        if(config.target.frozenTime)await behaviorPage.clock.setFixedTime(new Date(config.target.frozenTime));
        await behaviorPage.addInitScript(seed=>{let n=seed;Math.random=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};},parseInt(fingerprint(config.target.seed??1).slice(0,8),16));
        await behaviorPage.goto(url,{waitUntil:'load'});
        if(state.readySelector)await behaviorPage.locator(state.readySelector).waitFor({state:'visible'});
        await behaviorPage.evaluate(async({name,timeout})=>{if(window[name]?.ready){let timer;try{await Promise.race([window[name].ready(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Behavior ready() exceeded deadline')),timeout);})]);}finally{clearTimeout(timer);}}},{name:global,timeout:config.target.timeoutMs||15000});
        const referencePath=resolve(projectRoot,state.reference.metadata||`${state.reference.image}.json`);
        behavior=await recordBehavior({page:behaviorPage,state,projectRoot,outputDir:dirname(outputPath),referenceMetadata:JSON.parse(readFileSync(referencePath,'utf8')),timeout:config.target.timeoutMs||5000});
      }finally{await behaviorPage.close();}
    }
    if(errors.length)throw new Error(`Browser errors: ${errors.join('; ')}`);
    return {url:resolveTargetUrl(config,state),bounds,cropBounds:clip,padding,viewport,phase,fixture:state.fixture||'demo-v2',environment:{platform:'web',os:`${os.platform()} ${os.release()}`,browser:`${session.engine} ${session.browser.version()}`,theme:state.theme,interaction:state.interaction,backdrop:state.backdrop,displayScale:viewport.deviceScaleFactor,locale:config.target.locale||'en-US',colorSpace:config.target.colorSpace||'srgb',accessibility:observed.accessibility,fontInventory:observed.fonts},runtime:observed.runtime,elements:observed.elements,semantics:{assertions:checks,passed:checks.every(c=>c.passed),bodyState:observed.bodyState},stabilization:{stable:true,samples:samples+1,consecutive,maxDifference},contextPath,parentPath,parentBounds,frames,behavior};
  } finally {if(context)await context.close();if(own)await session.close();}
}
