#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand, validateProposal } from '../research.mjs';
import { args, isMain, readJson, writeJson } from './io.mjs';

const schemaPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../templates/research/codex-proposal.schema.json');

/** A real read-only coding-agent adapter. Invoked only by an explicit controller --provider run. */
export async function proposeWithCodex({ requestPath, responsePath, command = process.env.NATIVE_UI_CODEX_COMMAND || 'codex', model = process.env.NATIVE_UI_CODEX_MODEL, timeoutMs = 120000, signal } = {}) {
  if (!requestPath || !responsePath) throw new Error('A research request path and response path are required.');
  const request = readJson(requestPath);
  if (request.protocol !== 'native-ui-research-proposal-v1' || !request.candidateRoot) throw new Error('Unsupported research provider request.');
  const candidateConfig = readJson(join(request.candidateRoot, 'ui-research.config.json'));
  const implementationRoots = candidateConfig.research?.implementationRoots || ['web'];
  const prompt = [
    'Propose one small native-UI fidelity repair as structured JSON. Return complete UTF-8 contents for changed implementation files. Do not edit files or execute the proposed changes.',
    `Candidate root: ${request.candidateRoot}`,
    `Allowed implementation roots: ${JSON.stringify(implementationRoots)}`,
    `Research request and all previous native/browser measurements: ${resolve(requestPath)}`,
    'Read the ranked priorities, paired images, source tokens and exact relevant files. Preserve every declared state and parent guard. Choose one concrete, source-grounded visual hypothesis.',
    'Never change native references, fixtures, source owners, capture contracts, evaluation code, configuration, thresholds, inventory, or scope. Never flatten editable UI into a screenshot. Use editable HTML/CSS/JS/SVG and original declared assets.',
    'Return only the proposal matching the output schema. changedIds should contain relevant coverage/component/token/state IDs. Changes contain path relative to the candidate root and complete file content. Your job ends with the proposal; the controller evaluates and decides.',
  ].join('\n\n');
  const images = [];
  for (const item of (request.previous?.priorities?.queue || []).slice(0, 2)) {
    const run = (request.previous?.runs || []).find(run => run.id === item.runId);
    if (!run?.runPath) continue;
    for (const name of ['native.png', 'html.png', 'diff.png']) {
      const path = join(dirname(run.runPath), name); if (existsSync(path)) images.push(path);
    }
  }
  const cliArgs = ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--cd', request.candidateRoot, '--output-schema', schemaPath, '--output-last-message', resolve(responsePath), '--color', 'never', '--json', ...(model ? ['--model', model] : []), ...images.flatMap(path => ['--image', path]), '--', prompt];
  const invocation = { provider: 'codex-cli', requestedModel: model || null, sandbox: 'read-only', schema: schemaPath, requestPath: resolve(requestPath), images, startedAt: new Date().toISOString() };
  writeJson(join(dirname(responsePath), 'codex-provider-invocation.json'), invocation);
  const execution = await runCommand(command, cliArgs, { cwd: dirname(requestPath), timeoutMs, signal, maxOutputBytes: 4_000_000 });
  writeFileSync(join(dirname(responsePath), 'codex-provider-events.jsonl'), execution.stdout);
  writeJson(join(dirname(responsePath), 'codex-provider-execution.json'), { code: execution.code, signal: execution.signal, stderr: execution.stderr, finishedAt: new Date().toISOString() });
  if (execution.code !== 0) throw new Error(`Codex proposal failed with exit ${execution.code}. Inspect codex-provider-execution.json.`);
  if (!existsSync(responsePath)) throw new Error('Codex completed without a proposal response.');
  const proposal = JSON.parse(readFileSync(responsePath, 'utf8')); const errors = validateProposal(proposal, implementationRoots);
  if (errors.length) throw new Error(`Codex proposal violates the candidate contract: ${errors.join('; ')}`);
  return proposal;
}

if (isMain(import.meta.url)) {
  const cancellation = new AbortController(); const cancel = () => cancellation.abort(); process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const options = args(); const proposal = await proposeWithCodex({ requestPath: options.request || process.env.NATIVE_UI_RESEARCH_REQUEST, responsePath: options.response || process.env.NATIVE_UI_RESEARCH_RESPONSE, model: options.model || process.env.NATIVE_UI_CODEX_MODEL, timeoutMs: Number(options.timeout || 120000), signal: cancellation.signal });
    console.log(JSON.stringify({ hypothesis: proposal.hypothesis, files: proposal.changes.map(change => change.path) }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
}
