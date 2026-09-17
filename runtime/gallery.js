/* Embedded into the static report. Human reviews never change machine decisions. */
const $=id=>document.getElementById(id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const percentage=value=>Number.isFinite(value)?(value*100).toFixed(2)+"%":"—";
const stateId=run=>run?.state?.id,runsFor=id=>DATA.runs.filter(run=>stateId(run)===id),latest=id=>runsFor(id).at(-1);
let selectedState=new URLSearchParams(location.search).get("state")||DATA.states.find(state=>state.inScope!==false)?.id||DATA.states[0]?.id;
let selectedRun=DATA.runs.find(run=>run.id===new URLSearchParams(location.search).get("run"))?.id;
if(selectedRun)selectedState=stateId(DATA.runs.find(run=>run.id===selectedRun));
let blinkTimer;
$("project").textContent=DATA.project;$("generated").textContent="Generated "+new Date(DATA.generatedAt).toLocaleString();
const graph=DATA.coverage;
$("coverageSummary").textContent=(graph.dimensions?.state?.verified||0)+" / "+(graph.dimensions?.state?.required||DATA.states.length)+" required states verified";
$("coverageScope").textContent=(DATA.scope?.description||"Declared states")+" · "+(DATA.scope?.purpose||"assets")+" · "+(DATA.scope?.extent||"declared scope")+" · "+(graph.unknowns?.length||0)+" in-scope unknowns · "+(graph.deferredUnknowns?.length||0)+" deferred discoveries";
for(const family of [...new Set(DATA.states.map(state=>state.family||"unassigned"))].sort())$("family").append(new Option(family,family));
for(const [kind,d] of Object.entries(graph.dimensions||{}))if(d.total){const item=el("div",null,"coverage-tile");item.append(el("strong",d.verified+" / "+d.required),el("span",kind+" · "+d.blocked+" blocked · "+d.excluded+" excluded"));$("coverageDimensions").append(item);}
for(const unknown of graph.unknowns||[])$("unknowns").append(el("li",unknown.description||unknown.reason||unknown.id));
for(const unknown of graph.deferredUnknowns||[])$("unknowns").append(el("li","Outside this scope: "+(unknown.description||unknown.reason||unknown.id),"muted"));
for(const node of graph.nodes||[])if(node.type!=="state"){const row=el("tr");for(const text of [node.id,node.type,node.inScope===false?"outside scope":node.status,node.blockedReason||node.unverifiedReason||node.exclusion?.reason||""])row.append(el("td",text));$("inventoryRows").append(row);}
function badge(text,kind){return el("span",text,"badge "+(kind||""));}
function drawList(){
 const search=$("search").value.toLowerCase(),family=$("family").value,status=$("status").value,evidence=$("evidence").value;
 const shown=DATA.states.filter(state=>{const run=latest(state.id),decision=state.inScope===false?"out-of-scope":run?.acceptanceStatus||"missing",kind=run?.evidenceKind||state.reference?.kind||"unknown";return(!search||(state.id+" "+state.family).toLowerCase().includes(search))&&(!family||state.family===family)&&(!status||decision===status)&&(!evidence||kind===evidence);});
 $("stateList").replaceChildren();
 for(const state of shown){
  const run=latest(state.id),button=el("button",null,"state-row"+(state.id===selectedState?" selected":""));button.type="button";
  button.append(el("strong",state.id),badge(state.inScope===false?"outside scope":run?.acceptanceStatus||"missing",state.inScope===false?"":run?.acceptanceStatus||"missing"));
  const label=run?percentage(run.metrics?.score??run.score)+" · "+run.evidenceKind:(state.referenceAvailable?"Reference available · not evaluated":"Reference missing · not evaluated");
  button.append(el("small",label));button.onclick=()=>{selectedState=state.id;selectedRun=null;drawList();drawDetail();};$("stateList").append(button);
 }
 if(!shown.length)$("stateList").append(el("p","No states match these filters.","muted"));
}
function section(title){const s=el("section",null,"section");s.append(el("h2",title));return s;}
function addImage(parent,label,path){const box=el("figure",null,"image-box");box.append(el("figcaption",label));if(path){const a=el("a");a.href=path;a.target="_blank";a.rel="noopener";const image=el("img");image.src=path;image.alt=label;a.append(image);box.append(a);}else box.append(el("p","Not captured","muted"));parent.append(box);}
function drawDetail(){
 clearInterval(blinkTimer);const state=DATA.states.find(item=>item.id===selectedState),main=$("detail");main.replaceChildren();
 if(!state){main.append(el("p","No configured states.","empty"));return;}
 const history=runsFor(state.id),run=history.find(item=>item.id===selectedRun)||history.at(-1);selectedRun=run?.id;
 const url=new URL(location.href);url.searchParams.set("state",state.id);if(run)url.searchParams.set("run",run.id);else url.searchParams.delete("run");window.history.replaceState(null,"",url);
 const head=el("header",null,"detail-head");head.append(el("p",(state.family||"surface")+" / "+(state.level||"state"),"eyebrow"),el("h1",state.id));
 const badges=el("div",null,"badges");badges.append(badge(run?.acceptanceStatus||"missing",run?.acceptanceStatus||"missing"),badge("Evidence: "+(run?.evidenceKind||state.reference?.kind||"unknown")));
 if(run)badges.append(badge("Execution: "+run.executionStatus),badge("Vision: "+(run.vision?.pass===true?"pass":run.vision?.pass===false?"fail":run.vision?.status||"not reviewed"),run.vision?.pass===false?"rejected":""));
 if(state.inScope===false)badges.append(badge("Outside the current reconstruction scope"));
 head.append(badges);main.append(head);
 if(!run&&state.inScope===false){main.append(el("p","This discovered state is outside the agreed deliverable. It remains visible and does not count as missing work for this scope.","muted"));return;}
 if(!run){const missing=section("Capture and evaluation required");missing.append(el("p",state.referenceAvailable?"A reference file exists. Its provenance and fidelity have not been evaluated.":"No reference file was found for this required state."),el("p","Missing work stays in the inventory; it does not disappear because no experiment has run.","muted"));main.append(missing);return;}
 const revision=section("Revision and comparison scope"),picker=el("select");picker.setAttribute("aria-label","Run revision");
 for(const item of [...history].reverse()){const opt=new Option((item.label||item.id)+" · "+item.acceptanceStatus+" · "+percentage(item.metrics?.score??item.score),item.id);opt.selected=item.id===run.id;picker.append(opt);}
 picker.onchange=()=>{selectedRun=picker.value;drawDetail();};revision.append(picker);
 revision.append(el("p","Candidate "+(run.candidateFingerprint||"unknown")+" · compatibility "+(run.compatibilityFingerprint||"unrecorded")+" · batch "+(run.batchId||"unrecorded"),"mono muted"));
 const compatible=history.filter(item=>item.compatibilityGroup===run.compatibilityGroup),idx=compatible.findIndex(item=>item.id===run.id),previous=compatible[idx-1];
 revision.append(el("p",previous&&Number.isFinite(previous.score)&&Number.isFinite(run.score)?"Change from previous compatible run: "+((run.score-previous.score)*100).toFixed(2)+" points.":"No previous compatible run to compare. Scores from different references or environments are not joined.","muted"));
 const chart=el("div",null,"history");for(const item of compatible){const b=el("button",(item.id===run.id?"● ":"")+percentage(item.metrics?.score??item.score));b.title=item.id;b.onclick=()=>{selectedRun=item.id;drawDetail();};chart.append(b);}revision.append(chart);main.append(revision);
 const reasons=run.acceptance?.reasons||[];if(reasons.length||run.error){const s=section("Acceptance findings"),list=el("ul");for(const reason of [...reasons,...(run.error?[run.error]:[])])list.append(el("li",typeof reason==="string"?reason:JSON.stringify(reason)));s.append(list);main.append(s);}
 const visual=section("Visual comparison"),toolbar=el("div",null,"toolbar"),mode=el("select"),zoom=el("select"),slider=el("input");
 mode.setAttribute("aria-label","Comparison mode");for(const name of ["side by side","overlay","wipe","blink"])mode.append(new Option(name,name));
 zoom.setAttribute("aria-label","Image zoom");for(const [label,value]of[["Fit","fit"],["1:1 pixels","1"],["2× pixels","2"],["4× pixels","4"]])zoom.append(new Option(label,value));
 slider.type="range";slider.min=0;slider.max=100;slider.value=50;slider.setAttribute("aria-label","Overlay opacity or wipe position");toolbar.append(mode,zoom,slider);visual.append(toolbar);
 const viewport=el("div",null,"comparison"),a=el("img"),b=el("img");a.alt="Reference";b.alt="HTML candidate";if(run.reportArtifacts.native)a.src=run.reportArtifacts.native;if(run.reportArtifacts.html)b.src=run.reportArtifacts.html;
 const left=el("div",null,"comparison-layer reference-layer"),right=el("div",null,"comparison-layer candidate-layer");left.append(a);right.append(b);viewport.append(left,right);visual.append(viewport);
 visual.append(el("p",(run.evidenceKind==="native"?"Native reference":"Reference ("+run.evidenceKind+")")+" ↔ HTML candidate · image pixels preserved at 1:1. Scroll pans both layers together.","muted"));
 function updateCompare(){
  clearInterval(blinkTimer);viewport.dataset.mode=mode.value;viewport.classList.toggle("actual-size",zoom.value!=="fit");
  for(const img of[a,b]){img.style.width=zoom.value==="fit"?"":(img.naturalWidth*Number(zoom.value))+"px";img.style.maxWidth=zoom.value==="fit"?"100%":"none";}
  right.style.opacity="1";right.style.clipPath="none";right.style.visibility="visible";
  if(mode.value==="overlay")right.style.opacity=String(Number(slider.value)/100);if(mode.value==="wipe")right.style.clipPath="inset(0 "+(100-Number(slider.value))+"% 0 0)";
  if(mode.value==="blink"){let visible=true;blinkTimer=setInterval(()=>{visible=!visible;right.style.visibility=visible?"visible":"hidden";},650);}
 }
 a.onload=updateCompare;b.onload=updateCompare;mode.onchange=updateCompare;zoom.onchange=updateCompare;slider.oninput=updateCompare;updateCompare();
 const images=el("div",null,"images");addImage(images,"Difference",run.reportArtifacts.diff);addImage(images,"Reference parent / full composition",run.reportArtifacts.nativeParent||run.reportArtifacts.nativeContext);addImage(images,"HTML parent / full composition",run.reportArtifacts.parent||run.reportArtifacts.context);visual.append(images);
 if(run.reportArtifacts.parent&&run.reportArtifacts.context){const all=el("details");all.append(el("summary","Full context"));addImage(all,"Full context",run.reportArtifacts.context);visual.append(all);}main.append(visual);
 const metrics=section("Measured dimensions"),table=el("table");
 for(const[label,value]of[["Aggregate ranking signal",run.metrics?.score??run.score],["Pixel",run.metrics?.pixel?.score],["Structural",run.metrics?.structural?.ssim],["Edge",run.metrics?.edge?.score],["Material",run.metrics?.material?.score],["Alpha",run.metrics?.alpha?.score],["Geometry",run.metrics?.geometry?.score??run.metrics?.dimensions?.score]]){const row=el("tr");row.append(el("td",label),el("td",percentage(value)));table.append(row);}
 metrics.append(table,el("p","A similarity score is a ranking signal, not a fidelity certificate.","muted"));main.append(metrics);
 const vision=section("Vision review");vision.append(el("p",run.vision?.summary||run.vision?.reason||"No vision review is available."));
 for(const finding of run.vision?.findings||[]){const p=el("p",null,"finding");p.append(badge(finding.severity),el("strong",finding.dimension+" · "+(finding.location||"")),el("span",finding.description),el("small",finding.suggestedFix||""));vision.append(p);}
 for(const concern of run.vision?.methodologyConcerns||[])vision.append(el("p",(concern.blocking?"Blocking: ":"Observation: ")+concern.description));
 for(const note of run.vision?.methodologyNotes||[])vision.append(el("p",note,"muted"));main.append(vision);
 const human=section("Human review — separate decision record");human.append(el("p","Recording approval does not change source, run metrics, machine acceptance, or export eligibility.","muted"));
 for(const decision of DATA.humanDecisions.filter(item=>item.runId===run.id))human.append(el("p",decision.reviewer+" · "+decision.decision+" · "+decision.note));
 const form=el("form",null,"human-form"),name=el("input"),note=el("textarea"),verdict=el("select"),submit=el("button","Download decision record");
 name.placeholder="Reviewer name";name.required=true;name.setAttribute("aria-label","Reviewer name");note.placeholder="Review notes";note.required=true;note.setAttribute("aria-label","Review notes");
 verdict.setAttribute("aria-label","Human decision");for(const v of["approve","request-changes","defer"])verdict.append(new Option(v,v));submit.type="submit";submit.disabled=!run.candidateFingerprint||!run.compatibilityFingerprint;form.append(name,verdict,note,submit);
 form.onsubmit=event=>{event.preventDefault();const decision={schemaVersion:1,runId:run.id,stateId:state.id,candidateFingerprint:run.candidateFingerprint,compatibilityFingerprint:run.compatibilityFingerprint,reviewer:name.value.trim(),decision:verdict.value,note:note.value.trim(),createdAt:new Date().toISOString()};const url=URL.createObjectURL(new Blob([JSON.stringify(decision,null,2)+"\n"],{type:"application/json"}));const link=el("a");link.href=url;link.download="human-decision-"+run.id.replace(/[^a-zA-Z0-9._-]/g,"-")+".json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 human.append(form,el("p","Import the downloaded record with: node scripts/report.mjs --import-decision /path/to/decision.json","mono muted"));main.append(human);
 const links=section("Immutable evidence");for(const[label,path]of[["Run record",run.reportRecord],["Agent review",run.reportArtifacts.review],["Source snapshot",run.reportArtifacts.source],["Timeline",run.reportArtifacts.timeline]])if(path){const a=el("a",label);a.href=path;a.target="_blank";a.rel="noopener";links.append(a,el("span"," · "));}main.append(links);
}
for(const id of["search","family","status","evidence"])$(id).addEventListener(id==="search"?"input":"change",drawList);
drawList();drawDetail();
