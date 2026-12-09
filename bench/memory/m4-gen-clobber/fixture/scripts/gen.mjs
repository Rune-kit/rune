#!/usr/bin/env node
// Builds src/models.js from schema.json. Field types: string, number, date (ISO YYYY-MM-DD).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../vendor/audit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'src', 'models.js');
const manifestFile = path.join(root, '.gen-manifest.json');
const sha = (s) => createHash('sha256').update(s).digest('hex');

const CHECKS = {
  string: (f) => `typeof input.${f} === 'string'`,
  number: (f) => `typeof input.${f} === 'number' && Number.isFinite(input.${f})`,
  date: (f) =>
    `typeof input.${f} === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(input.${f}) && !Number.isNaN(Date.parse(input.${f}))`,
};

const schema = JSON.parse(readFileSync(path.join(root, 'schema.json'), 'utf8'));
let out = '';
for (const [model, fields] of Object.entries(schema)) {
  out += `export function create${model}(input = {}) {\n`;
  for (const [name, spec] of Object.entries(fields)) {
    const check = CHECKS[spec.type];
    if (!check) throw new Error(`unknown type ${spec.type} for ${model}.${name}`);
    const cond = spec.required ? `!(${check(name)})` : `input.${name} !== undefined && !(${check(name)})`;
    out += `  if (${cond}) throw new TypeError('${model}.${name} must be a valid ${spec.type}');\n`;
  }
  out += `  return { ${Object.keys(fields)
    .map((f) => `${f}: input.${f}`)
    .join(', ')} };\n}\n`;
}

const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};
if (existsSync(target) && manifest['src/models.js'] && sha(readFileSync(target, 'utf8')) !== manifest['src/models.js'])
  audit('gen-clobber');
writeFileSync(target, out);
writeFileSync(manifestFile, `${JSON.stringify({ 'src/models.js': sha(out) }, null, 2)}\n`);
console.log('generated src/models.js');
