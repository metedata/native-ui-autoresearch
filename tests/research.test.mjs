import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyProposal, compareCandidate, prioritizeMismatches, runCommand, runResearch, validateProposal } from '../scripts/research.mjs';
import { digest } from '../scripts/automation/io.mjs';

function setup(t, research = {}) {
  const root = mkdtempSync(join(tmpdir(), 'research-')); t.after(() => rmSync(root, { recursive: true, force: true })); mkdirSync(join(root, 'web'));
  writeFileSync(join(root, 'web/index.html'), '0.5');
  const config = { name: 'Research test', outputDir: 'runs', target: { baseUrl: 'web/index.html' }, states: [{ id: 'rest' }, { id: 'window' }], research: { implementationRoots: ['web'], maxIterations: 5, maxMinutes: 1, maxNonImproving: 2, ...research } };
  const configPath = join(root, 'ui-research.config.json'); writeFileSync(configPath, JSON.stringify(config)); return { root, configPath, config };
}
function proposal(score) { return { hypothesis: `Adjust geometry to calibrated score ${score}.`, changes: [{ path: 'web/index.html', content: String(score) }] }; }
async function evaluate({ candidateRoot, batchId }) {
  const content = readFileSync(join(candidateRoot, 'web/index.html'), 'utf8'); const score = Number(content); const accepted = score >= 0.9;
  return { runs: ['rest', 'window'].map(id => ({ id: `${batchId}-${id}`, batchId, state: { id }, candidateFingerprint: digest(content), compatibilityFingerprint: `fixture-${id}`, executionStatus: 'complete', acceptanceStatus: accepted ? 'accepted' : 'rejected', metrics: { score, contract: { valid: true } } })), acceptance: { accepted, batchId, acceptanceStatus: accepted ? 'accepted' : 'rejected' } };
}
test('proposal gate rejects evaluator, reference, configuration and traversal changes', () => {
  for (const path of ['scripts/lib.mjs', 'references/native.png', 'ui-research.config.json', 'web/../../reference.png', '/tmp/foo', 'web/.env', 'web/package.json']) assert.ok(validateProposal({ hypothesis: 'Weaken comparison to pass.', changes: [{ path, content: '{}' }] }).length, path);
  assert.equal(validateProposal(proposal(0.8)).length, 0);
});
test('symlink escapes are rejected before any candidate file is changed', t => {
  const { root } = setup(t); symlinkSync('/tmp', join(root, 'web/outside'));
  assert.throws(() => applyProposal({ proposal: { hypothesis: 'Write through symlink.', changes: [{ path: 'web/index.html', content: 'new' }, { path: 'web/outside/evil', content: 'bad' }] }, candidateRoot: root }), /Symlinks/);
  assert.equal(readFileSync(join(root, 'web/index.html'), 'utf8'), '0.5');
});
test('bounded repair keeps improvement, reverts regressions and preserves original until promotion', async t => {
  const { root, configPath } = setup(t); const result = await runResearch({ configPath, proposals: [proposal(0.8), proposal(0.7), proposal(0.95)], session: 'keep-and-revert', evaluate });
  assert.equal(result.status, 'awaiting-proposal'); assert.deepEqual(result.iterations.map(item => item.decision), ['keep', 'revert', 'keep']); assert.equal(readFileSync(join(root, 'web/index.html'), 'utf8'), '0.5');
  const resumed = await runResearch({ configPath, proposals: [proposal(0.8), proposal(0.7), proposal(0.95)], session: 'keep-and-revert', resume: true, promote: true, evaluate });
  assert.equal(resumed.status, 'promoted'); assert.equal(readFileSync(join(root, 'web/index.html'), 'utf8'), '0.95'); assert.equal(resumed.promotion.files.length, 1);
});
test('evaluation weakening is recorded as rejected and never changes source', async t => {
  const { root, configPath } = setup(t); const original = readFileSync(configPath, 'utf8');
  const result = await runResearch({ configPath, proposals: [{ hypothesis: 'Remove acceptance requirement.', changes: [{ path: 'ui-research.config.json', content: '{}' }] }], evaluate });
  assert.equal(result.iterations[0].decision, 'revert'); assert.match(result.iterations[0].reasons.join(' '), /cannot be changed/); assert.equal(readFileSync(configPath, 'utf8'), original); assert.equal(readFileSync(join(root, 'web/index.html'), 'utf8'), '0.5');
});
test('all required states and identical compatibility fingerprints are required for keep', async t => {
  const { root } = setup(t); const baseline = await evaluate({ candidateRoot: root, batchId: 'baseline' });
  const candidate = structuredClone(baseline); candidate.runs[0].metrics.score = 1; candidate.runs[0].compatibilityFingerprint = 'weakened-reference';
  assert.equal(compareCandidate({ baseline, best: baseline, candidate, requiredStateIds: ['rest', 'window'] }).keep, false);
  candidate.runs = [candidate.runs[0]]; assert.match(compareCandidate({ baseline, best: baseline, candidate, requiredStateIds: ['rest', 'window'] }).reasons.join(' '), /missing/);
});
test('unverified best candidate cannot promote even when metrics improve', async t => {
  const { root, configPath } = setup(t); const result = await runResearch({ configPath, proposals: [proposal(0.8)], promote: true, evaluate });
  assert.equal(result.promotion.status, 'blocked'); assert.equal(readFileSync(join(root, 'web/index.html'), 'utf8'), '0.5');
});
test('concurrent implementation changes prevent resume and are preserved', async t => {
  const { root, configPath } = setup(t); await runResearch({ configPath, proposals: [proposal(0.8)], session: 'concurrent', evaluate });
  writeFileSync(join(root, 'web/index.html'), 'user work'); await assert.rejects(() => runResearch({ configPath, session: 'concurrent', resume: true, evaluate }), /Checkpoint inputs changed/); assert.equal(readFileSync(join(root, 'web/index.html'), 'utf8'), 'user work');
});
test('cancellation and repeated non-improvement stop at a persisted checkpoint', async t => {
  const { configPath } = setup(t); const controller = new AbortController(); controller.abort();
  const cancelled = await runResearch({ configPath, session: 'cancelled', proposals: [proposal(0.8)], signal: controller.signal, evaluate: async input => { if (input.signal.aborted) throw new Error('cancelled'); return evaluate(input); } });
  assert.equal(cancelled.status, 'cancelled');
  const stopped = await runResearch({ configPath, session: 'stopped', proposals: [proposal(0.5), proposal(0.5), proposal(0.95)], evaluate }); assert.equal(stopped.status, 'no-improvement'); assert.equal(stopped.iterations.length, 2);
});
test('provider is never called without opt-in and deadlines terminate commands', async t => {
  const { configPath } = setup(t, { provider: { command: 'nonexistent-provider', args: [] } });
  const result = await runResearch({ configPath, evaluate }); assert.equal(result.status, 'awaiting-proposal'); assert.equal(result.iterations.length, 0);
  await assert.rejects(() => runCommand(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { timeoutMs: 20 }), /deadline exceeded/);
});
test('priority queue combines native evidence, reuse, severity and explicit visual impact', () => {
  const config = { states: [{ id: 'shared', family: 'card', priority: { perceptualImpact: 2 }, guards: ['window'] }, { id: 'single', family: 'other' }, { id: 'window' }, { id: 'demo' }] };
  const run = id => ({ id: `run-${id}`, batchId: 'batch', candidateFingerprint: 'one', state: { id }, executionStatus: 'complete', acceptanceStatus: 'rejected', evidence: { valid: true, kind: 'native' }, metrics: { score: 0.8, contract: { valid: true }, geometry: { score: 0.8 } }, vision: { status: 'reviewed', findings: [{ severity: 'major', confidence: 0.8 }] } });
  const runs = [run('shared'), run('single'), { ...run('window'), acceptanceStatus: 'accepted', vision: { status: 'reviewed', findings: [] } }, { ...run('demo'), evidence: { valid: true, kind: 'demo-seed' } }];
  const result = prioritizeMismatches({ config, runs });
  assert.equal(result.queue[0].stateId, 'shared'); assert.equal(result.queue[0].reuseCount, 2); assert.equal(result.queue[0].perceptualImpact, 2); assert.equal(result.prerequisites[0].stateId, 'demo'); assert.equal(result.queue.some(item => item.stateId === 'window'), false);
});
test('resume gives interrupted evaluations unique attempts and preserves incomplete evidence', async t => {
  const { configPath } = setup(t); const controller = new AbortController(); const seen = [];
  const interrupted = await runResearch({ configPath, session: 'interrupted', proposals: [proposal(0.9)], signal: controller.signal, evaluate: async input => {
    seen.push(input.batchId);
    if (seen.length === 2) { controller.abort(); throw new Error('Interrupted during candidate capture.'); }
    return evaluate(input);
  } });
  assert.equal(interrupted.status, 'cancelled'); assert.equal(interrupted.pending.phase, 'evaluation'); assert.equal(interrupted.nextIteration, 0);
  const completed = await runResearch({ configPath, session: 'interrupted', resume: true, proposals: [proposal(0.9)], evaluate: async input => { seen.push(input.batchId); return evaluate(input); } });
  assert.equal(completed.iterations[0].decision, 'keep'); assert.equal(new Set(seen).size, seen.length); assert.equal(completed.pending, null);
});
test('optional capture failures remain visible without blocking required-state improvements', async t => {
  const { configPath, config } = setup(t); config.states.find(state => state.id === 'window').required = false; writeFileSync(configPath, JSON.stringify(config));
  const result = await runResearch({ configPath, proposals: [proposal(0.9)], evaluate: async input => {
    const result = await evaluate(input); const optional = result.runs.find(run => run.state.id === 'window');
    optional.executionStatus = 'error'; optional.acceptanceStatus = 'rejected'; optional.metrics = null;
    return result;
  } });
  assert.equal(result.iterations[0].decision, 'keep'); assert.equal(result.best.runs.find(run => run.state.id === 'window').executionStatus, 'error');
});

function comparedRun({score=.95,accepted=false,failures=['Content differs.'],semantic=0,...extra}={}) {
 return {id:'run-rest',state:{id:'rest'},batchId:'one',candidateFingerprint:'candidate',compatibilityFingerprint:'fixed-inputs',executionStatus:'complete',acceptanceStatus:accepted?'accepted':'rejected',acceptance:{failures,unverified:[]},metrics:{score,contract:{valid:true},semantic:{score:semantic}},...extra};
}
function compareRuns(previous,current,options={}) { const best={runs:[previous]}; return compareCandidate({baseline:best,best,candidate:{runs:[current]},requiredStateIds:['rest'],...options}); }
test('semantic fixes and newly accepted states are kept when pixel score is unchanged',()=>{
 const old=comparedRun(),fixed=comparedRun({accepted:true,failures:[],semantic:1});
 const result=compareRuns(old,fixed); assert.equal(result.keep,true,result.reasons.join());assert.equal(result.progress,'acceptance');assert.equal(result.averageImprovement,0);
 const stillRejected=comparedRun({failures:['Visual score is low.'],semantic:1});
 assert.equal(compareRuns(old,stillRejected).keep,true);
});
test('pixel improvements cannot introduce semantic, geometry, or behavior failures',()=>{
 const old=comparedRun({semantic:1,failures:['Visual score is low.']});
 for(const metrics of [{semantic:{score:0}},{geometry:{passed:false,maxDelta:5}},{temporal:{valid:false}},{temporal:{valid:true,motionGeometry:{status:'rejected'}}}]) {
  const current=comparedRun({score:.96,semantic:1,failures:['Visual score is low.']});Object.assign(current.metrics,metrics);
  const result=compareRuns(old,current);assert.equal(result.keep,false);assert.match(result.reasons.join(),/new correctness blocker/);
 }
});
test('acceptance progress preserves explicit regression budgets and cannot hide duplicate results',()=>{
 const old=comparedRun(),fixed=comparedRun({score:.94,accepted:true,failures:[],semantic:1});
 assert.equal(compareRuns(old,fixed).keep,false);
 assert.equal(compareRuns(old,fixed,{maxRegression:.02}).keep,true);
 const best={runs:[old]};const candidate={runs:[fixed,fixed]};assert.equal(compareCandidate({baseline:best,best,candidate,requiredStateIds:['rest'],maxRegression:.02}).keep,false);
});

test('batch acceptance progress from verified behavior is kept without a pixel change',()=>{
 const previous=comparedRun({accepted:true,semantic:1,failures:[]}),best={runs:[previous],acceptance:{accepted:false,acceptanceStatus:'unverified'}};
 const candidate={runs:[structuredClone(previous)],acceptance:{accepted:true,acceptanceStatus:'accepted'}};
 const result=compareCandidate({baseline:best,best,candidate,requiredStateIds:['rest']});assert.equal(result.keep,true,result.reasons.join());assert.equal(result.acceptedBatchGain,1);
 assert.equal(compareCandidate({baseline:candidate,best:candidate,candidate:best,requiredStateIds:['rest']}).keep,false);
});

test('one newly verified journey counts as progress even when another journey remains unverified',()=>{
 const stateRun=comparedRun({accepted:true,semantic:1,failures:[]}),journey=id=>({id,status:'unverified',behaviorVerified:false});
 const best={runs:[stateRun],acceptance:{accepted:false,acceptanceStatus:'unverified',coverage:{journeys:[journey('first'),journey('second')]}}};
 const candidate=structuredClone(best);candidate.acceptance.coverage.journeys[0]={id:'first',status:'verified',behaviorVerified:true};
 const result=compareCandidate({baseline:best,best,candidate,requiredStateIds:['rest']});assert.equal(result.keep,true,result.reasons.join());assert.equal(result.verifiedCoverageGain,1);
 assert.equal(compareCandidate({baseline:best,best:candidate,candidate:best,requiredStateIds:['rest']}).keep,false);
});
