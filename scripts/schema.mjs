import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoRoot } from './core.mjs';
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validators = new Map();
export function schemaErrors(name, data) {
  if (!validators.has(name)) validators.set(name, ajv.compile(JSON.parse(readFileSync(resolve(repoRoot, name), 'utf8'))));
  const validate = validators.get(name);
  return validate(data) ? [] : validate.errors.map(e => `${e.instancePath || '/'} ${e.message}${e.params.additionalProperty ? ': ' + e.params.additionalProperty : ''}`);
}
export function assertSchema(name, data) {
  const errors = schemaErrors(name, data);
  if (errors.length) throw new Error(`Invalid ${name}:\n${errors.join('\n')}`);
}
