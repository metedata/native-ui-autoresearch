import { buildCoverage, evaluateCoverage } from './coverage.mjs';
import { fingerprint } from './core.mjs';

export function evaluateState({config,state,metrics,vision,evidence,capture,executionStatus='complete',inputStable=true,humanDecision}){
  const reasons=[],unverified=[];
  if(executionStatus!=='complete')reasons.push('Capture/evaluation did not complete.');
  if(!inputStable)reasons.push('Inputs changed while the experiment ran.');
  if(!evidence?.valid)reasons.push(...(evidence?.reasons||['Invalid reference evidence.']));
  if(evidence?.kind!=='native')unverified.push(`Reference kind ${evidence?.kind||'unknown'} cannot establish native fidelity.`);
  if(!metrics?.contract?.valid)reasons.push(metrics?.contract?.reason||'Invalid comparison contract.');
  const thresholds={score:config.goal,alpha:0.999,...config.acceptance?.thresholds,...state.thresholds};
  for(const [dimension,threshold] of Object.entries(thresholds)){
    const actual=dimension==='score'?metrics?.score:metrics?.[dimension]?.score;
    if(!Number.isFinite(actual))reasons.push(`Required ${dimension} measurement is missing.`);
    else if(actual<threshold)reasons.push(`${dimension} ${actual.toFixed(5)} is below ${threshold}.`);
  }
  if(metrics?.geometry?.passed===false)reasons.push(`Position/size differs by ${metrics.geometry.maxDelta}px beyond ${metrics.geometry.tolerance}px tolerance.`);
  if(metrics?.semantic?.score===0)reasons.push('Content, icon identity, or interaction assertions differ.');
  for(const region of metrics?.regions||[])if(region.required)for(const [dimension,threshold] of Object.entries({score:config.goal,...region.thresholds})){
    const value=dimension==='score'?region.score:region[dimension]?.score;
    if(!Number.isFinite(value)||value<threshold)reasons.push(`Region ${region.id}: ${dimension} requirement failed.`);
  }
  if((state.masks||[]).length&&!config.acceptance?.allowMasks)unverified.push('Masked comparisons require an explicitly scoped acceptance policy.');
  if(config.acceptance?.requireContext&&(!metrics?.context?.contract?.valid||metrics.context.score<(thresholds.context??config.goal)))reasons.push('Required full-context comparison is missing, invalid, or below its threshold.');
  if(state.capture?.parentSelector&&(!metrics?.parent?.contract?.valid||metrics.parent.score<(thresholds.parent??config.goal)))reasons.push('Required parent comparison is missing, invalid, or below its threshold.');
  if((state.capture?.frames||[]).length&&(!metrics?.temporal?.valid||metrics.temporal.score<(thresholds.temporal??config.goal)))reasons.push('Paired temporal validation did not pass.');
  if(config.acceptance?.requireMotionGeometry){const motion=metrics?.temporal?.motionGeometry;if(!motion||motion.status==='unverified'||motion.score==null)unverified.push('Native motion geometry evidence is required.');else if(motion.status==='rejected'||motion.valid===false||motion.score<(thresholds.motionGeometry??config.goal))reasons.push('Native motion trajectories or continuity differ.');}
  const requireVision=config.acceptance?.requireVision??config.vision?.required??true;
  if(requireVision&&vision?.status!=='reviewed')unverified.push('Required vision review is missing.');
  if(vision?.status==='reviewed'){
    if(vision.pass!==true)reasons.push('Vision reviewer rejected fidelity.');
    if(!vision.model||vision.model==='account default')unverified.push('Resolved reviewer model was not recorded.');
    const severity={minor:0,major:1,critical:2}, allowed=severity[config.acceptance?.maxSeverity||'minor'];
    if((vision.findings||[]).some(f=>severity[f.severity]>allowed))reasons.push('Unresolved vision finding exceeds allowed severity.');
    if((vision.methodologyNotes||[]).length)unverified.push('Vision methodology concerns require resolution.');
  }
  if(humanDecision?.decision==='request-changes')reasons.push('Human reviewer requested changes for this exact candidate.');
  if(config.acceptance?.requireHuman&&humanDecision?.decision!=='approve')unverified.push('Human review is required separately for this exact candidate.');
  const acceptanceStatus=reasons.length?'rejected':unverified.length?'unverified':'accepted';
  return {status:acceptanceStatus,acceptanceStatus,accepted:acceptanceStatus==='accepted',reasons:[...reasons,...unverified],failures:reasons,unverified,thresholds};
}

export function evaluateBatch({config,runs,projectRoot,batchId,baselineRuns=[],humanDecisions=[]}){
  const selected=runs.filter(r=>r.batchId===batchId),reasons=[],unknown=[];
  const candidates=[...new Set(selected.map(r=>r.candidateFingerprint).filter(Boolean))];
  if(!selected.length)reasons.push('No runs found for the selected batch.');
  if(candidates.length!==1||selected.some(r=>!r.candidateFingerprint))reasons.push('Batch must describe one identified implementation revision.');
  const candidateFingerprint=candidates.length===1?candidates[0]:null;
  const states=[];
  if(!config.states.some(s=>s.required!==false&&!s.exclusion))reasons.push('At least one required native state must be declared.');
  for(const state of config.states.filter(s=>s.required!==false&&!s.exclusion)){
    const found=selected.filter(r=>r.state.id===state.id);
    if(found.length!==1){reasons.push(`${state.id}: expected exactly one run in this batch.`);states.push({stateId:state.id,status:'missing',reasons:['Missing or duplicate run']});continue;}
    const run=found[0];
    const humanDecision=humanDecisions.filter(d=>d.runId===run.id&&d.candidateFingerprint===run.candidateFingerprint&&d.compatibilityFingerprint===run.compatibilityFingerprint).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    const result=evaluateState({config,state,metrics:run.metrics,vision:run.vision,evidence:run.evidence,capture:run.capture,executionStatus:run.executionStatus||run.status,inputStable:run.inputStable!==false,humanDecision});
    states.push({stateId:state.id,status:result.status,reasons:result.reasons,runId:run.id});
    if(result.status==='rejected')reasons.push(`${state.id}: ${result.reasons.join(' ')}`);
    if(result.status==='unverified')unknown.push(`${state.id}: ${result.reasons.join(' ')}`);
    const baseline=baselineRuns.find(r=>r.state.id===state.id&&r.compatibilityFingerprint===run.compatibilityFingerprint&&r.acceptanceStatus==='accepted');
    if(baseline&&run.score<(baseline.score-(config.acceptance?.maxRegression??0.002)))reasons.push(`${state.id}: regression exceeds budget against ${baseline.id}.`);
    if(config.acceptance?.baselineBatch&&!baseline)reasons.push(`${state.id}: compatible accepted baseline is missing.`);
  }
  // Recompute coverage from current decisions, never mix historical successful candidates.
  const recomputed=selected.map(run=>({...run,acceptanceStatus:states.find(s=>s.runId===run.id)?.status||run.acceptanceStatus}));
  for(const state of config.states.filter(s=>s.required!==false&&!s.exclusion))for(const guard of state.guards||[])if(!recomputed.some(r=>r.state.id===guard&&r.acceptanceStatus==='accepted'))reasons.push(`${state.id}: required guard ${guard} has not passed in this batch.`);
  const coverage=buildCoverage({config,runs:recomputed,projectRoot,batchId,candidateFingerprint});
  const coverageDecision=evaluateCoverage(coverage);
  if(config.coverage||config.acceptance?.requireCoverage){if(!coverageDecision.accepted)unknown.push(...coverageDecision.reasons.map(r=>`Coverage: ${r}`));}
  for(const state of config.states.filter(s=>s.material&&s.required!==false&&!s.exclusion)){
    const familyPeers=recomputed.filter(r=>r.state.family===state.family&&r.state.theme===state.theme&&r.state.fixture===state.fixture&&r.acceptanceStatus==='accepted');
    const interactions=[...new Set([state.interaction,...(state.material.requiredInteractions||[])])];
    for(const interaction of interactions){
      const peers=familyPeers.filter(r=>r.state.interaction===interaction),min=state.material.minBackdrops||3;
      if(new Set(peers.map(r=>r.state.backdrop)).size<min)unknown.push(`${state.family}/${state.theme}/${interaction}: requires ${min} accepted material backdrops with one fixture.`);
      if(!peers.some(r=>r.state.material?.heldOut))unknown.push(`${state.family}/${interaction}: no accepted held-out material background.`);
    }
  }
  const status=reasons.length?'rejected':unknown.length?'unverified':'accepted';
  return {schemaVersion:2,batchId,candidateFingerprint,status,acceptanceStatus:status,accepted:status==='accepted',reasons:[...new Set([...reasons,...unknown])],states,coverage,runIds:selected.map(r=>r.id),configFingerprint:fingerprint(config),createdAt:new Date().toISOString()};
}
