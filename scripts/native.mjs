#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ComputerUseBridge, CommandOperator, writeJSON } from './native/protocol.mjs';
import { MacOSOperator, buildMacHelper } from './native/macos.mjs';
import { SimulatorCaptureOperator, replayXCTest } from './native/ios.mjs';
import { replayJourney, journeyFromTrace } from './native/replay.mjs';
import { discoverSource, reconcileDiscovery } from './native/discovery.mjs';

function args(argv) {
  const result = { command: argv.shift() ?? 'help' };
  const allowed = new Set(['operator', 'journey', 'output', 'source', 'observations', 'inventory', 'trace', 'environment', 'id', 'platform', 'project', 'scheme', 'device', 'derived-data']);
  while (argv.length) {
    const flag = argv.shift(); if (!flag.startsWith('--') || !allowed.has(flag.slice(2))) throw new Error(`Unknown native flag ${flag}`);
    if (!argv.length || argv[0].startsWith('--')) throw new Error(`Missing value for ${flag}`);
    result[flag.slice(2)] = argv.shift();
  }
  return result;
}
const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'));
export async function loadOperator(configFile) {
  const file = path.resolve(configFile), directory = path.dirname(file), config = await readJSON(file);
  for (const key of ['helper', 'appPath', 'directory']) if (config[key]) config[key] = path.resolve(directory, config[key]);
  if (config.type === 'macos') return new MacOSOperator(config);
  if (config.type === 'simulator-capture') return new SimulatorCaptureOperator(config);
  if (config.type === 'computer-use') return new ComputerUseBridge(config.directory, config);
  if (config.type === 'command') return new CommandOperator(config);
  throw new Error(`Unknown operator type ${config.type}`);
}
export async function main(argv = process.argv.slice(2)) {
  const options = args([...argv]);
  switch (options.command) {
    case 'build-helper': return { helper: await buildMacHelper(options.output && path.resolve(options.output)) };
    case 'preflight': return (await loadOperator(options.operator)).capabilities();
    case 'observe': {
      const observation = await (await loadOperator(options.operator)).observe();
      if (options.output) { await writeJSON(options.output, observation); return { output: options.output, observationId: observation.id }; } return observation;
    }
    case 'capture': {
      const capture = await (await loadOperator(options.operator)).capture({ output: path.resolve(options.output) });
      await writeJSON(`${path.resolve(options.output)}.capture.json`, capture); return capture;
    }
    case 'replay': {
      const result = await replayJourney(await loadOperator(options.operator), await readJSON(options.journey), path.resolve(options.output));
      return { executionStatus: result.executionStatus, acceptanceStatus: result.acceptanceStatus, journey: result.journey, captures: result.captures.length, output: path.resolve(options.output) };
    }
    case 'ios-replay': return replayXCTest({ project: options.project, scheme: options.scheme, device: options.device, journey: await readJSON(options.journey), outputDir: path.resolve(options.output), derivedData: options['derived-data'] });
    case 'discover': {
      const source = await discoverSource(options.source);
      const observations = options.observations ? await readJSON(options.observations) : [];
      const result = { source, reconciliation: reconcileDiscovery(source, observations, options.inventory ? await readJSON(options.inventory) : []) };
      await writeJSON(options.output, result); return { output: options.output, declarations: source.declarations.length, ...result.reconciliation.counts };
    }
    case 'record-import': {
      const raw = await fs.readFile(options.trace, 'utf8');
      const records = raw.trim().startsWith('[') ? JSON.parse(raw) : raw.trim().split('\n').map(line => JSON.parse(line));
      const journey = await journeyFromTrace(records, { id: options.id, platform: options.platform, environment: await readJSON(options.environment) });
      await writeJSON(options.output, journey); return { output: options.output, steps: journey.steps.length };
    }
    case 'help': return { commands: ['build-helper --output <binary>', 'preflight --operator <json>', 'observe --operator <json> --output <json>', 'capture --operator <json> --output <png>', 'discover --source <directory> --output <json> [--observations <json-array>] [--inventory <json>]', 'replay --operator <json> --journey <json> --output <new-directory>', 'ios-replay --project <xcodeproj> --scheme <scheme> --device <UDID> --journey <json> --output <new-directory>', 'record-import --trace <jsonl> --environment <json> --id <id> --platform <macos|ios> --output <journey.json>'] };
    default: throw new Error(`Unknown native command ${options.command}`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
