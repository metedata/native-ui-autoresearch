import test from 'node:test';
import assert from 'node:assert/strict';
import {applyProfile} from '../scripts/core.mjs';
import {evaluateState,evaluateBatch} from '../scripts/acceptance.mjs';
const state={id:'a',family:'card',theme:'light',interaction:'rest',backdrop:'a',fixture:'f'};
const config={goal:.97,states:[state],vision:{required:true},acceptance:{requireVision:true}};
const metrics={contract:{valid:true},score:1,alpha:{score:1},geometry:{passed:true,score:1},semantic:{score:1}};
const vision={status:'reviewed',model:'synthetic-tests-only',pass:true,findings:[],methodologyNotes:[]};
const evidence={valid:true,kind:'native'};
const decision=(overrides={})=>evaluateState({config,state,metrics,vision,evidence,...overrides});
function run(s,id=s.id){return {id,batchId:'batch',state:s,candidateFingerprint:'candidate',compatibilityFingerprint:id,executionStatus:'complete',acceptanceStatus:'unverified',metrics,vision,evidence,score:1};}
test('acceptance rejects wrong text/icon/assertions even when every pixel metric passes',()=>{
 assert.equal(decision({metrics:{...metrics,semantic:{score:0}}}).status,'rejected');
 assert.equal(decision({metrics:{...metrics,geometry:{passed:false,maxDelta:12,tolerance:.5}}}).status,'rejected');
});
test('required context and parent must match, not merely have equal dimensions',()=>{
 assert.equal(decision({config:{...config,acceptance:{requireContext:true}},metrics:{...metrics,context:{contract:{valid:true},score:.3}}}).status,'rejected');
 assert.equal(decision({state:{...state,capture:{parentSelector:'#parent'}}}).status,'rejected');
});
test('missing vision, major findings, unknown models and masking do not silently pass',()=>{
 assert.equal(decision({vision:{status:'error'}}).status,'unverified');
 assert.equal(decision({vision:{...vision,findings:[{severity:'critical'}]}}).status,'rejected');
 assert.equal(decision({vision:{...vision,model:null}}).status,'unverified');
 assert.equal(decision({state:{...state,masks:[{reason:'date',approvedBy:'test'}]}}).status,'unverified');
});
test('an empty required denominator cannot claim app acceptance',()=>{
 assert.equal(evaluateBatch({config:{...config,states:[{...state,required:false}]},runs:[run(state)],batchId:'batch',projectRoot:process.cwd()}).accepted,false);
});
test('same-candidate human approvals satisfy recomputed parent guards',()=>{
 const parent={...state,id:'parent'},child={...state,guards:['parent']},runs=[run(child),run(parent)];
 const humanDecisions=runs.map(r=>({runId:r.id,candidateFingerprint:r.candidateFingerprint,compatibilityFingerprint:r.compatibilityFingerprint,decision:'approve',createdAt:'2026-01-01T00:00:00Z'}));
 const result=evaluateBatch({config:{...config,states:[child,parent],acceptance:{requireHuman:true}},runs,batchId:'batch',projectRoot:process.cwd(),humanDecisions});
 assert.equal(result.accepted,true,JSON.stringify(result.reasons));
 humanDecisions[0].candidateFingerprint='stale';
 assert.equal(evaluateBatch({config:{...config,states:[child,parent],acceptance:{requireHuman:true}},runs,batchId:'batch',projectRoot:process.cwd(),humanDecisions}).accepted,false);
});
test('material backgrounds must use the same interaction and include held-out evidence',()=>{
 const states=['a','b','c'].map((backdrop,i)=>({...state,id:backdrop,backdrop,interaction:i?'hover':'rest',material:{minBackdrops:3,heldOut:i===2}}));
 const result=evaluateBatch({config:{...config,states},runs:states.map(s=>run(s)),batchId:'batch',projectRoot:process.cwd()});
 assert.equal(result.accepted,false);
 assert.ok(result.reasons.some(r=>r.includes('accepted material backdrops')));
});
test('motion geometry needs native paired trajectories, not a good still',()=>{
 assert.equal(decision({config:{...config,acceptance:{requireMotionGeometry:true}}}).status,'unverified');
 assert.equal(decision({config:{...config,acceptance:{requireMotionGeometry:true}},metrics:{...metrics,temporal:{motionGeometry:{score:0,valid:false,status:'rejected'}}}}).status,'rejected');
});
test('profiles preserve policy, isolate runs, and reject silent scope changes',()=>{
 const source={...config,outputDir:'runs',target:{viewport:{width:900,height:700,deviceScaleFactor:2}},profiles:{video:{target:{viewport:{deviceScaleFactor:3}}}}};
 const profiled=applyProfile(source,'video');
 assert.equal(profiled.outputDir,'runs/profiles/video');assert.equal(profiled.target.viewport.width,900);assert.equal(profiled.target.viewport.deviceScaleFactor,3);assert.deepEqual(profiled.acceptance,source.acceptance);assert.equal(source.target.viewport.deviceScaleFactor,2);
 assert.throws(()=>applyProfile(source,'missing'),/Unknown/);
 source.profiles.video.stateOverrides={a:{thresholds:{score:0}}};assert.throws(()=>applyProfile(source,'video'),/cannot override/);
 source.profiles.video={stateIds:[]};assert.throws(()=>applyProfile(source,'video'),/at least one/);
});

test('neutral methodology observations do not block, but concrete blockers and ambiguous legacy notes do',()=>{
 assert.equal(decision({vision:{...vision,methodologyNotes:['The crop bounds match and both fixtures are visible.'],methodologyConcerns:[]}}).status,'accepted');
 for(const category of ['crop','reference','state','fixture','backdrop','metric']) {
  const result=decision({vision:{...vision,methodologyNotes:[],methodologyConcerns:[{category,blocking:true,description:'Reference cannot be compared reliably.',evidence:'Visible context differs.',resolution:'Capture matching context.'}]}});
  assert.equal(result.status,'unverified'); assert.match(result.reasons.join(),new RegExp(category));
 }
 assert.equal(decision({vision:{...vision,methodologyNotes:['Fixture may differ.']}}).status,'unverified');
});
test('opaque alpha stays diagnostic while explicit alpha policy remains binding',()=>{
 const opaque={...metrics,alpha:{score:.9,applicable:false}};
 assert.equal(decision({metrics:opaque}).status,'accepted');
 assert.equal(decision({metrics:opaque,state:{...state,thresholds:{alpha:.999}}}).status,'rejected');
 assert.equal(decision({metrics:{...opaque,alpha:{score:.9,applicable:true}}}).status,'rejected');
});

function withScope(extra={}) { return { ...config, scope: { status:'confirmed', purpose:'video', extent:'selected', description:'Selected launch-video views', confirmedBy:'test', stateIds:['a'], motion:'still', ...extra } }; }
function scopedBatch(value,runs=[run(state)]) { return evaluateBatch({config:value,runs,batchId:'batch',projectRoot:process.cwd()}); }
test('selected still scope accepts its requested asset without demanding transition evidence',()=>{
 assert.equal(scopedBatch(withScope()).accepted,true);
});
test('transition scope cannot accept stills or a hand-written accepted transition label',()=>{
 const value=withScope({motion:'transitions'});
 const result=scopedBatch(value);assert.equal(result.status,'unverified');assert.match(result.reasons.join(),/Transition scope/);
 value.states=[{...state,transitionId:'open'}];value.coverage={nodes:[{id:'open',type:'transition',status:'verified',transitionEvidence:{valid:true,verificationKind:'sampled-visual-transition'}}]};
 const forged=scopedBatch(value,[run(value.states[0])]);assert.equal(forged.accepted,false);assert.equal(forged.coverage.nodes.find(node=>node.id==='open').status,'inferred');
});
test('interactive scope requires selected journeys and cannot accept visual proof as behavior',()=>{
 let result=scopedBatch(withScope({purpose:'website',motion:'interactive'}));assert.equal(result.status,'unverified');assert.match(result.reasons.join(),/explicitly name|journey/i);
 const value=withScope({purpose:'website',motion:'interactive',journeyIds:['open-editor']});value.states=[{...state,journeyId:'open-editor'}];
 result=scopedBatch(value,[run(value.states[0])]);assert.equal(result.status,'unverified');assert.match(result.reasons.join(),/action\/outcome verification/);
});
test('full-app scope needs discovery beyond the configured still-state list',()=>{
 for(const coverage of [undefined,{}, {nodes:[{id:'a',type:'state'}]}]) {
  const result=scopedBatch({...withScope({extent:'full-app'}),coverage});assert.equal(result.status,'unverified');assert.match(result.reasons.join(),/discovered inventory|discovery graph|structural coverage graph/i);
 }
 const result=scopedBatch({...withScope({extent:'full-app'}),coverage:{nodes:[{id:'single-window',type:'surface'}],edges:[{from:'single-window',to:'a',relation:'contains'}],unknowns:[]}});
 assert.equal(result.accepted,true,result.reasons.join());
});
test('explicitly selected journey states join the batch denominator',()=>{
 const journeyState={...state,id:'editor',journeyId:'open-editor'};
 const value={...withScope({journeyIds:['open-editor']}),states:[state,journeyState]};
 const result=scopedBatch(value);assert.equal(result.accepted,false);assert.ok(result.states.some(item=>item.stateId==='editor'&&item.status==='missing'));
});

test('full-app completeness cannot waive unresolved discovery unknowns',()=>{
 const coverage={nodes:[{id:'single-window',type:'surface'}],edges:[{from:'single-window',to:'a',relation:'contains'}],unknowns:[{id:'menu',description:'Unobserved menu states',stateId:'a'}],acceptance:{allowUnknowns:true}};
 const full=scopedBatch({...withScope({extent:'full-app'}),coverage});assert.equal(full.status,'unverified');assert.match(full.reasons.join(),/allowUnknowns.*full-app completeness/);
 const selected=scopedBatch({...withScope(),coverage});assert.equal(selected.accepted,true,selected.reasons.join());assert.equal(selected.coverage.unknowns.length,1);
});
