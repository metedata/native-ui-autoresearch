import { mountComposition } from "./composition.js";
document.body.classList.toggle("capture",new URLSearchParams(location.search).get("capture")==="1");
const composition = await mountComposition(document.getElementById("asset"));
const scrubber=document.getElementById("scrubber"),time=document.getElementById("time"),play=document.getElementById("play");
let playing=false,lastTime=0,started=null,startPosition=0,raf=0;

function render(seconds){
 // Validate and render before committing the UI; a rejected external seek changes nothing.
 const frame=composition.seek(seconds);
 lastTime=seconds;scrubber.value=seconds;time.value=seconds.toFixed(2)+" / "+composition.duration.toFixed(2)+"s";
 return frame;
}
function stop(){playing=false;cancelAnimationFrame(raf);started=null;play.textContent="Play";}
function seek(seconds){const frame=render(seconds);stop();return frame;}
function tick(now){
 if(!playing)return;
 // RAF timestamps can precede performance.now() in the click handler. Start in one clock domain.
 if(started===null)started=now;
 const elapsed=Math.max(0,now-started)/1000;
 const seconds=Math.min(composition.duration,Math.max(0,lastTime,startPosition+elapsed));
 render(seconds);
 if(seconds>=composition.duration)stop();else raf=requestAnimationFrame(tick);
}
play.onclick=()=>{
 if(playing){stop();return;}
 if(lastTime>=composition.duration)render(0);
 startPosition=lastTime;started=null;playing=true;play.textContent="Pause";raf=requestAnimationFrame(tick);
};
scrubber.oninput=()=>seek(Number(scrubber.value));
document.getElementById("reset").onclick=()=>seek(0);
document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
window.composition={...composition,seek,reset:()=>seek(0)};
window.surface=composition.surface;window.captureReady=true;
