import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig, writeJson, fingerprint } from './core.mjs';
import { collectRuns, collectHumanDecisions } from './report.mjs';
import { evaluateBatch } from './acceptance.mjs';
import { validateFreshBatch } from './verify.mjs';
import { scopeSummary } from './scope.mjs';

export function writeProjectStatus(configPath, { profile } = {}) {
  const { config, projectRoot } = loadConfig(configPath, { profile });
  const outputDir = resolve(projectRoot, config.outputDir || 'runs');
  const runs = collectRuns(outputDir), latest = runs.at(-1), scope = scopeSummary(config);
  const batchRuns = latest ? runs.filter(run => run.batchId === latest.batchId).map(run=>({...run,runPath:join(outputDir,run.reportKey||run.id,'run.json')})) : [];
  let freshnessReasons=[], currentDecision=null, verified=null;
  if(latest) {
    try { freshnessReasons=validateFreshBatch({config,projectRoot,runs:batchRuns,batchId:latest.batchId}); }
    catch(error) { freshnessReasons=[`Current inputs could not be validated: ${error.message}`]; }
    try { currentDecision=evaluateBatch({config,projectRoot,runs:batchRuns,batchId:latest.batchId,baselineRuns:config.acceptance?.baselineBatch?runs.filter(run=>run.batchId===config.acceptance.baselineBatch):[],humanDecisions:collectHumanDecisions(outputDir,runs)}); }
    catch(error) { currentDecision={accepted:false,acceptanceStatus:'unverified',reasons:[`Current evidence could not be inspected: ${error.message}`]}; }
    const batchFile=join(outputDir,'batches',latest.batchId,'verification.json');
    if(existsSync(batchFile))try { verified=JSON.parse(readFileSync(batchFile,'utf8')); } catch { freshnessReasons.push('Recorded batch verification is unreadable.'); }
  }
  const fresh=!!latest && freshnessReasons.length===0;
  const verifiedIdentity = !!latest && verified?.batchId === latest.batchId && verified?.candidateFingerprint === latest.candidateFingerprint && verified?.configFingerprint === fingerprint(config) && fingerprint([...(verified?.runIds || [])].sort()) === fingerprint(batchRuns.map(run => run.id).sort());
  const currentAccepted = fresh && verifiedIdentity && verified?.accepted === true && verified?.acceptanceStatus === 'accepted' && currentDecision?.accepted === true;
  const currentAcceptance=currentAccepted?'accepted':fresh&&currentDecision?.acceptanceStatus==='rejected'?'rejected':'unverified';
  const currentReasons=[...freshnessReasons,...(currentDecision?.reasons||[]),...(!verifiedIdentity||verified?.accepted!==true?['Final verification has not accepted this exact current batch.']:[])];
  const status = { schemaVersion: 1, generatedAt: new Date().toISOString(), project: config.name, configPath: resolve(configPath), profile: profile || null, scope,
    latestEvaluation: latest ? { batchId: latest.batchId, candidateFingerprint: latest.candidateFingerprint, runIds: runs.filter(run => run.batchId === latest.batchId).map(run => run.id), fresh,
      lastRecordedAcceptance: verified?.acceptanceStatus || 'unverified', currentAcceptance, reasons:currentReasons, report: join(outputDir, 'index.html') } : null,
    nextAction: scope.issues.length ? scope.issues[0] : !scope.selectedStateIds.length ? 'Record the first state in the agreed scope.' : !latest ? 'Compare the recorded states against the editable HTML.' : !fresh ? 'Inputs changed since the last evaluation; compare the current candidate.' : !currentAccepted ? 'Inspect the current findings, repair the asset, then run compare --final.' : 'Export the verified candidate and review it in its intended consumer.' };
  writeJson(join(projectRoot, profile ? `STATUS.${profile}.json` : 'STATUS.json'), status);
  const text = [`# ${config.name}: current reconstruction status`, '', 'Generated from the current config and evaluation records. Keep human decisions in CONTEXT.md.', '',
    `- Purpose: ${scope.purpose || 'legacy declared states'}`, `- Scope: ${scope.extent} — ${scope.description}`, `- Motion/interaction: ${scope.motion || 'as configured'}`,
    `- Selected states: ${scope.selectedStateIds.join(', ') || 'none recorded'}`, `- Supporting context: ${scope.supportingStateIds.join(', ') || 'none'}`, `- Deferred states: ${scope.deferredStateIds.join(', ') || 'none'}`, '',
    ...(latest ? [`- Latest batch: ${latest.batchId}`, `- Candidate fingerprint: ${latest.candidateFingerprint}`, `- Inputs still current: ${fresh}`, `- Current acceptance: ${status.latestEvaluation.currentAcceptance}`, ...(currentReasons.length?[`- Current blockers: ${currentReasons.join(' ')}`]:[]), `- Report: ${status.latestEvaluation.report}`] : ['No evaluation has run.']), '', `Next: ${status.nextAction}`, ''].join('\n');
  writeFileSync(join(projectRoot, profile ? `STATUS.${profile}.md` : 'STATUS.md'), text);
  return status;
}
