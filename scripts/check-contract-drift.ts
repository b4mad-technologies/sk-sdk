import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DECIMAL_ID_PATTERN } from '../packages/spellkave-world-model/src/index.ts';
import { readBindingsSnapshot } from '../packages/spellkave-world-client/scripts/generate-kernel-contract.ts';
import type { SchemaSnapshot } from '../packages/spellkave-world-client/src/core/world-contract/index.ts';
import { generatedFiles } from './generate-contract-schemas.ts';

// Schema dictionaries include arbitrary JSON Schema keywords.
export type Schema = Record<string, any>;
export interface Field { path: string; name: string; source: string[]; schema: Schema; optional: boolean }
export interface Difference { sdk: string; host: string; keyword: string; sdkValue: unknown; hostValue: unknown }
export interface Exception extends Omit<Difference, "host"> { host: string[]; reason: string }
const hostDirectory = new URL('../packages/spellkave-tool-contracts/contracts/', import.meta.url);
export const readJson = (url: URL) => JSON.parse(readFileSync(url, 'utf8'));

function dereference(node: Schema, root: Schema): Schema {
  if (!node.$ref) return node;
  if (!node.$ref.startsWith('#/')) throw new Error(`Non-local schema reference: ${node.$ref}`);
  const target = node.$ref.slice(2).split('/').reduce((value: Schema, key: string) => value[key.replaceAll('~1', '/').replaceAll('~0', '~')], root);
  if (!target) throw new Error(`Missing reference: ${node.$ref}`);
  return { ...dereference(target, root), ...Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$ref')) };
}
export function fields(root: Schema, label: string): Field[] {
  const result: Field[] = [];
  function visit(raw: Schema, path: string, name: string, ancestors: Set<Schema>, optional = false) {
    if (ancestors.has(raw)) throw new Error(`Recursive schema at ${path}`);
    const seen = new Set(ancestors).add(raw);
    const node = dereference(raw, root);
    const source = node['x-source'];
    if (source) result.push({ path, name, optional, source: (Array.isArray(source) ? [...source] : [source]).sort(), schema: constraintReferences(node, root) });
    for (const [key, property] of Object.entries(node.properties ?? {})) visit(property as Schema, `${path}.${key}`, key, seen, !(node.required ?? []).includes(key));
    if (node.items && typeof node.items === 'object') visit(node.items, `${path}[]`, `${name}[]`, seen);
    for (const keyword of ['oneOf', 'anyOf', 'allOf']) (node[keyword] ?? []).forEach((variant: Schema, i: number) => visit(variant, `${path}.${keyword}[${i}]`, '', seen));
    for (const [key, value] of Object.entries(node.patternProperties ?? {})) visit(value as Schema, `${path}{${key}}`, `${name}{*}`, seen);
    if (typeof node.additionalProperties === 'object') visit(node.additionalProperties, `${path}{*}`, `${name}{*}`, seen);
  }
  visit(root, label, '', new Set());
  return result;
}
function constraintReferences(node: Schema, root: Schema): Schema {
  const resolved = dereference(node, root);
  return { ...resolved, ...Object.fromEntries(['anyOf', 'oneOf', 'allOf'].filter(key => resolved[key]).map(key =>
    [key, resolved[key].map((variant: Schema) => constraintReferences(variant, root))])) };
}
function memberType(members: readonly string[], name: string): string | undefined {
  const entry = members.find(member => member.split(':')[0]?.trim() === name);
  return entry?.slice(entry.indexOf(':') + 1).split(' = ')[0]?.trim();
}
/** Resolve every segment, including reducer argument product/Option members. */
export function resolvesSource(mark: string, snapshot: SchemaSnapshot): boolean {
  if (!mark.startsWith('server:')) return true;
  if (mark === 'server:contract/refusal-codes.json') return true; // Validated catalogue export in the existing refusal-contract test.
  const [owner, ...segments] = mark.slice(7).split('.');
  if (!owner || !segments.length) return false;
  let members: readonly string[] = snapshot.tables[owner]?.columns ?? snapshot.views[owner]?.columns ?? snapshot.reducers[owner]?.params ?? [];
  for (let i = 0; i < segments.length; i++) {
    let type = memberType(members, segments[i]!);
    if (!type) return false;
    if (i === segments.length - 1) return true;
    while (type.startsWith('Option<') && type.endsWith('>')) type = type.slice(7, -1);
    const definition = snapshot.types[type] as { product?: string[] } | undefined;
    if (!definition?.product) return false;
    members = definition.product;
  }
  return false;
}
function canonical(value: unknown): string { return JSON.stringify(value); }
function constraints(schema: Schema): Schema {
  const types = new Set<string>();
  const enums: unknown[] = [];
  let open = false;
  function collect(node: Schema) {
    if (node.type) for (const type of Array.isArray(node.type) ? node.type : [node.type]) types.add(type);
    if ('const' in node) { enums.push(node.const); types.add(node.const === null ? 'null' : typeof node.const); }
    else if (node.enum) { enums.push(...node.enum); for (const value of node.enum) types.add(value === null ? 'null' : typeof value); }
    else if (node.type && node.type !== 'null') open = true;
    for (const variant of [...node.anyOf ?? [], ...node.oneOf ?? []]) collect(variant);
  }
  collect(schema);
  return { type: [...types].sort(), pattern: schema.pattern, enum: !open && enums.length ? [...new Set(enums)].sort() : undefined, maxLength: schema.maxLength };
}
export interface Pair { sdk: string[]; host: string; reason: string }
export interface Counts { compared: number; skippedDerived: number }
export function compareFields(sdk: Field[], host: Field[], pairs: Pair[] = [], counts: Counts = { compared: 0, skippedDerived: 0 }): Difference[] {
  const differences: Difference[] = [];
  function compare(a: Field, b: Field) {
    counts.compared++;
    const left = constraints(a.schema), right = constraints(b.schema);
    // Strip null only for optional SDK fields with exactly the same non-null type set.
    if (a.optional && !left.type.includes('null') && right.type.includes('null') &&
      canonical(right.type.filter((type: string) => type !== 'null')) === canonical(left.type)) right.type = left.type;
    for (const keyword of ['type', 'pattern', 'enum', 'maxLength']) if (canonical(left[keyword]) !== canonical(right[keyword]))
      differences.push({ sdk: a.path, host: b.path, keyword, sdkValue: left[keyword] ?? null, hostValue: right[keyword] ?? null });
  }
  for (const a of sdk) for (const b of host) {
    if (!a.name || a.name !== b.name || canonical(a.source) !== canonical(b.source)) continue;
    if (a.source.some(source => source.startsWith('server:'))) compare(a, b);
    else if (!pairs.some(pair => pair.sdk.includes(a.path) && pair.host === b.path)) counts.skippedDerived++;
  }
  for (const pair of pairs) {
    const left = pair.sdk.map(path => sdk.find(field => field.path === path));
    const right = host.find(field => field.path === pair.host);
    if (!left.length || left.some(field => !field || canonical(field.source) !== '["derived"]') || !right ||
      canonical(right.source) !== '["derived"]' || !pair.reason.trim()) throw new Error(`Stale or unreasoned derived pair: ${JSON.stringify(pair)}`);
    const first = left[0]!;
    compare({ ...first, schema: left.length === 1 ? first.schema : { anyOf: left.map(field => field!.schema) },
      optional: left.every(field => field!.optional) }, right);
  }
  return differences;
}
export function exceptionFailures(differences: Difference[], exceptions: Exception[]): string[] {
  const errors: string[] = [];
  for (const exception of exceptions) if (!exception.host.length) errors.push(`Stale exception with no host fields: ${exception.sdk}`);
  const expected = exceptions.flatMap(exception => exception.host.map(host => ({
    difference: { sdk: exception.sdk, host, keyword: exception.keyword, sdkValue: exception.sdkValue, hostValue: exception.hostValue }, reason: exception.reason,
  })));
  const key = (difference: Difference) => canonical([difference.sdk, difference.host, difference.keyword, difference.sdkValue, difference.hostValue]);
  const used = new Set<number>();
  for (const difference of differences) {
    const index = expected.findIndex(entry => key(entry.difference) === key(difference));
    if (index < 0) errors.push(`Unapproved drift: ${JSON.stringify(difference)}`);
    else { used.add(index); if (!expected[index]!.reason.trim()) errors.push(`Missing exception reason: ${index}`); }
  }
  expected.forEach((entry, index) => {
    if (!used.has(index)) errors.push(`Stale exception: ${JSON.stringify(entry)}`);
    if (expected.findIndex(other => key(other.difference) === key(entry.difference)) !== index) errors.push(`Duplicate exception: ${index}`);
  });
  return errors;
}
export function verifyHostPin(bytes: Buffer, pin: Schema): string[] {
  const errors: string[] = [];
  if (!/^[0-9a-f]{40}$/.test(pin.commit) ||
    pin.repository !== 'https://github.com/b4mad-technologies/sk-npc-host' ||
    pin.path !== 'crates/spellkave-npc-host/contract/brain-v2.schema.json') errors.push('Invalid host schema provenance');
  if (createHash('sha256').update(bytes).digest('hex') !== pin.sha256) errors.push('Host schema checksum differs from pin');
  return errors;
}
export function checkContractDrift(counts: Counts = { compared: 0, skippedDerived: 0 }): string[] {
  const errors: string[] = [];
  const bytes = readFileSync(new URL('brain-v2.schema.json', hostDirectory));
  const pin = readJson(new URL('brain-v2.pin.json', hostDirectory));
  errors.push(...verifyHostPin(bytes, pin));
  const host = fields(JSON.parse(bytes.toString()), 'host');
  const sdk = [...generatedFiles()].filter(([file]) => file.endsWith('.json')).flatMap(([file, text]) => fields(JSON.parse(text), file.split('/').at(-1)!));
  const snapshot = readBindingsSnapshot();
  for (const field of sdk) for (const source of field.source) if (!resolvesSource(source, snapshot)) errors.push(`Unresolved ${source} at ${field.path}`);
  // Every decimal pattern compared here must use the shared lexical contract.
  for (const field of [...sdk, ...host]) if (field.schema.pattern?.includes('[0-9]') && field.schema.pattern !== DECIMAL_ID_PATTERN)
    errors.push(`Noncanonical decimal pattern at ${field.path}: ${field.schema.pattern}`);
  const differences = compareFields(sdk, host, readJson(new URL('./contract-drift-pairs.json', import.meta.url)), counts);
  if (!counts.compared) errors.push('No shared contract pairs compared');
  errors.push(...exceptionFailures(differences, readJson(new URL('./contract-drift-exceptions.json', import.meta.url))));
  return errors;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const counts = { compared: 0, skippedDerived: 0 };
  const errors = checkContractDrift(counts);
  console.log(`Contract pairs compared=${counts.compared}, skipped as derived=${counts.skippedDerived}`);
  errors.forEach(error => console.error(error));
  if (errors.length) process.exitCode = 1;
  else console.log('Server source marks and pinned host contract agree (with current reasoned exceptions).');
}
