#!/usr/bin/env node
// Minimal protocol adapter: an external coding agent receives a request file and returns a proposal.
// Replace the implementation here with your chosen agent CLI/API. It is only invoked with --provider.
import { readFileSync, writeFileSync } from 'node:fs';
const requestPath = process.env.NATIVE_UI_RESEARCH_REQUEST;
const responsePath = process.env.NATIVE_UI_RESEARCH_RESPONSE;
if (!requestPath || !responsePath) throw new Error('Run this provider through scripts/research.mjs.');
const request = JSON.parse(readFileSync(requestPath, 'utf8'));
// For a zero-cost local integration check, supply a prepared proposal via NATIVE_UI_PROPOSAL_FILE.
// A paid provider is never selected or called automatically by the toolkit.
if (!process.env.NATIVE_UI_PROPOSAL_FILE) throw new Error(`Configure your coding-agent provider or supply NATIVE_UI_PROPOSAL_FILE. Request protocol: ${request.protocol}`);
const proposal = JSON.parse(readFileSync(process.env.NATIVE_UI_PROPOSAL_FILE, 'utf8'));
writeFileSync(responsePath, `${JSON.stringify(proposal, null, 2)}\n`, { flag: 'wx' });
