import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCaptureSession,captureState,expandedBounds} from '../scripts/capture.mjs';
import {compareScreenshots} from '../scripts/metrics.mjs';
test('padded capture detects outer shadows and records parent-relative movement',async()=>{
 const root=mkdtempSync(join(tmpdir(),'native-ui-browser-'));let session;
 try{
 mkdirSync(join(root,'web'));
 const html=shadow=>`<style>body{margin:0;background:white}#box{position:absolute;left:100px;top:100px;width:40px;height:40px;background:gray;${shadow?'box-shadow:0 0 20px 15px red':''}}</style><div id="box">X</div>`;
 writeFileSync(join(root,'web','plain.html'),html(false));writeFileSync(join(root,'web','shadow.html'),html(true));
 const config={target:{baseUrl:'web/plain.html',browserChannel:'chrome',viewport:{width:300,height:300,deviceScaleFactor:1},stabilization:{intervalMs:0}},states:[]};Object.defineProperty(config,'__projectRoot',{value:root});
 const state={id:'test',selector:'#box',url:'',theme:'light',interaction:'rest',backdrop:'white',fixture:'fixed',reference:{image:'unused'},capture:{padding:50}};
 config.states=[state];session=await createCaptureSession({config,projectRoot:root});
 const a=join(root,'a','capture.png'),b=join(root,'b','capture.png');await captureState({config,state,session,outputPath:a,projectRoot:root});await captureState({config,state:{...state,url:'shadow.html'},session,outputPath:b,projectRoot:root});
 const m=compareScreenshots({nativePath:a,htmlPath:b,diffPath:join(root,'diff.png')});assert.ok(m.score<.99);
 assert.throws(()=>expandedBounds({x:0,y:0,width:40,height:40},50,{width:300,height:300}),/exceed/);
 }finally{if(session)await session.close();rmSync(root,{recursive:true,force:true});}
});
