// Stable public imports for the command-line tools and project adapters.
export * from './core.mjs';
export { captureState, createCaptureSession, serveProject, expandedBounds } from './capture.mjs';
export { compareScreenshots, compareSequence } from './metrics.mjs';
export { runVisionReview, safeCommand, visionSchema } from './vision.mjs';
export { snapshotInputs as sourceSnapshot } from './provenance.mjs';
import { copyFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoRoot } from './core.mjs';
export function copyReference(referencePath,destinationPath,projectRoot=repoRoot) { const source=resolve(projectRoot,referencePath);copyFileSync(source,destinationPath);return source; }
export function writeReview({path,state,metrics,vision,label,acceptance}) {
 const lines=[`# ${state.id}`,``,`Experiment: ${label||'unlabelled'}`,`Execution and fidelity are separate.`,``,`Fidelity: **${acceptance?.status||'unverified'}**`,`Evidence contract: ${metrics?.contract?.valid?'valid':'invalid'}`,`Ranking score: ${metrics?.scorePercent?.toFixed(2)??'n/a'}%`,`Vision verdict: ${vision?.status==='reviewed'?vision.pass?'pass':'reject':vision?.status||'not run'}`,``];
 for(const reason of acceptance?.reasons||[])lines.push(`- ${reason}`);
 for(const finding of vision?.findings||[])lines.push(`- ${finding.severity} / ${finding.dimension} / ${finding.location}: ${finding.description} Suggested fix: ${finding.suggestedFix}`);
 lines.push('','Next experiment: state one scoped hypothesis and rerun every dependent state and parent guard.');
 writeFileSync(path,lines.join('\n')+'\n');
}
