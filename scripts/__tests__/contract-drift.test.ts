import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DECIMAL_ID_PATTERN } from '../../packages/spellkave-world-model/src/index.ts';
import { readBindingsSnapshot } from '../../packages/spellkave-world-client/scripts/generate-kernel-contract.ts';
import { verifyHostPin, checkContractDrift, compareFields, exceptionFailures, fields, resolvesSource, type Schema } from '../check-contract-drift.ts';

const source = 'server:r_move.edge_id';
function pair(left: Schema, right: Schema, optional = false) {
  const object = (schema: Schema, required: string[]) => ({ type: 'object', required, properties: { edge_id: { 'x-source': source, ...schema } } });
  return compareFields(fields(object(left, optional ? [] : ['edge_id']), 'sdk'), fields(object(right, ['edge_id']), 'host'));
}
test('current exported source marks and pinned host schema agree', () => {
  const counts = { compared: 0, skippedDerived: 0 };
  assert.deepEqual(checkContractDrift(counts), []);
  assert.ok(counts.compared > 0);
  console.log(`Contract pairs compared=${counts.compared}, skipped as derived=${counts.skippedDerived}`);
});
test('resolves table columns, views and nested optional reducer products, rejects missing segments', () => {
  const snapshot = readBindingsSnapshot();
  for (const mark of ['server:trace.kind', 'server:r_move.edge_id', 'server:actor_control_transition.id', 'server:r_manipulate.args.semantic_context.occurrence_id'])
    assert.equal(resolvesSource(mark, snapshot), true, mark);
  for (const mark of ['server:no_table.column', 'server:trace.no_column', 'server:r_move.no_arg', 'server:r_manipulate.args.no_member', 'server:r_manipulate.args.semantic_context.no_member', 'server:r_move.edge_id.fake'])
    assert.equal(resolvesSource(mark, snapshot), false, mark);
});
test('optional SDK absence normalizes only the matching nullable host type', () => {
  assert.deepEqual(pair({ type: 'string' }, { type: ['string', 'null'] }, true), []);
  assert.deepEqual(pair({ type: 'string' }, { anyOf: [{ type: 'string' }, { type: 'null' }] }, true), []);
  assert.equal(pair({ type: 'string' }, { type: ['string', 'null'] })[0]?.keyword, 'type');
  assert.equal(pair({ type: 'string' }, { type: ['string', 'null', 'integer'] }, true)[0]?.keyword, 'type');
  assert.equal(pair({ type: ['string', 'null'] }, { type: 'string' }, true)[0]?.keyword, 'type');
});
test('compares canonical ID patterns, enums and bounds even on optional fields', () => {
  for (const [left, right, keyword] of [
    [{ type: 'string', pattern: DECIMAL_ID_PATTERN }, { type: 'string', pattern: '^[0-9]+$' }, 'pattern'],
    [{ type: 'string', enum: ['a', 'b'] }, { type: 'string', enum: ['a'] }, 'enum'],
    [{ type: 'string', maxLength: 10 }, { type: 'string', maxLength: 11 }, 'maxLength'],
  ] as const) assert.equal(pair(left, right, true)[0]?.keyword, keyword);
  assert.deepEqual(pair({ type: 'string', enum: ['b', 'a'] }, { type: 'string', enum: ['a', 'b'] }), []);
});
test('resolves references in nullable unions and compares only identical names and sources', () => {
  const host = { $defs: { Code: { type: 'string', enum: ['host'] } }, properties: {
    edge_id: { 'x-source': source, anyOf: [{ $ref: '#/$defs/Code' }, { type: 'null' }] },
  } };
  const sdk = fields({ properties: { edge_id: { 'x-source': source, type: 'string', enum: ['sdk'] } } }, 'sdk');
  assert.equal(compareFields(sdk, fields(host, 'host'))[0]?.keyword, 'enum');
  assert.deepEqual(compareFields(sdk, fields({ properties: { edge_id: { 'x-source': 'server:trace.trace_id', type: 'integer' } } }, 'host')), []);
});
test('every explicit exception pins both fields and values, requires a reason and fails when stale', () => {
  const differences = pair({ type: 'string' }, { type: 'integer' });
  const difference = differences[0]!;
  const exception = { ...difference, host: [difference.host], reason: 'Different runtime policy' };
  assert.deepEqual(exceptionFailures(differences, [exception]), []);
  assert.match(exceptionFailures([], [exception])[0]!, /Stale exception/);
  assert.match(exceptionFailures(differences, [ { ...exception, sdkValue: ['number'] } ])[0]!, /Unapproved drift/);
  assert.match(exceptionFailures(differences, [ { ...exception, reason: '' } ])[0]!, /Missing exception reason/);
  assert.match(exceptionFailures(differences, [exception, exception]).join('\n'), /Duplicate exception/);
});

test('host pin detects byte tampering and missing provenance without a host checkout or network', () => {
  const bytes = Buffer.from('{}');
  const pin = { repository: 'https://github.com/b4mad-technologies/sk-npc-host', commit: 'a'.repeat(40),
    path: 'crates/spellkave-npc-host/contract/brain-v2.schema.json', sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.deepEqual(verifyHostPin(bytes, pin), []);
  assert.match(verifyHostPin(Buffer.from('{ }'), pin)[0]!, /checksum/);
  assert.match(verifyHostPin(bytes, { ...pin, commit: 'main' })[0]!, /provenance/);
});

test('derived identities require reasoned explicit pairs, union outcomes compare as one vocabulary', () => {
  const field = (path: string, value: string) => ({ path, name: 'outcome', source: ['derived'], optional: false, schema: { const: value } });
  const sdk = [field('a', 'accepted'), field('b', 'rejected')];
  const host = [{ ...field('host', 'accepted'), schema: { enum: ['accepted', 'rejected'] } }];
  const counts = { compared: 0, skippedDerived: 0 };
  assert.deepEqual(compareFields(sdk, host, [], counts), []);
  assert.equal(counts.skippedDerived, 2);
  const pairs = [{ sdk: ['a', 'b'], host: 'host', reason: 'Shared outcome union' }];
  assert.deepEqual(compareFields(sdk, host, pairs), []);
  assert.throws(() => compareFields(sdk.slice(1), host, pairs), /Stale/);
});
