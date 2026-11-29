import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSyntheticBatchStatus } from './donor-batch-status-model.mjs';

const request = { token: 'synthetic-token-a', receipt: 'synthetic-receipt-a' };
const grant = { ...request, batch: 'synthetic-batch-a', revision: 2, issuedAt: 1000, expiresAt: 2000, state: 'active' };
const batch = { id: grant.batch, revision: 2, approval: 'reviewed', approvedAt: 1100, stage: 'allocated' };
const input = { request, grant, batch, now: 1500 };
const deny = { outcome: 'unavailable' };
const run = (over = {}) => evaluateSyntheticBatchStatus({ ...input, ...over });

test('only a reviewed current snapshot returns a coarse synthetic status', () => {
  for (const stage of ['allocated', 'distribution-reviewed', 'closed']) {
    assert.deepEqual(run({ batch: { ...batch, stage } }), { outcome: 'synthetic-status', stage, publicLookupAllowed: false });
  }
  assert.equal(run().stage, 'allocated');
});
test('token, receipt, batch and revision must all match', () => {
  for (const over of [
    { request: { ...request, token: 'synthetic-token-b' } },
    { request: { ...request, receipt: 'synthetic-receipt-b' } },
    { batch: { ...batch, id: 'synthetic-batch-b' } },
    { batch: { ...batch, revision: 3 } },
    { batch: { ...batch, revision: 1 } },
  ]) assert.deepEqual(run(over), deny);
});
test('revoked, expired, not-yet-valid and overlong grants are denied', () => {
  for (const over of [
    { grant: { ...grant, state: 'revoked' } }, { now: 2000 }, { now: 999 },
    { grant: { ...grant, expiresAt: 1000 } }, { grant: { ...grant, expiresAt: 86_401_001 } },
  ]) assert.deepEqual(run(over), deny);
  assert.equal(run({ now: 1999 }).outcome, 'synthetic-status');
});
test('draft, withdrawn, future or missing review never exposes stage', () => {
  for (const over of [
    { batch: { ...batch, approval: 'draft' } }, { batch: { ...batch, approval: 'withdrawn' } },
    { batch: { ...batch, approvedAt: 1501 } }, { batch: { ...batch, approvedAt: null } },
    { batch: { ...batch, stage: 'delivered' } }, { batch: null }, { grant: null },
  ]) assert.deepEqual(run(over), deny);
  assert.equal(run({ now: 1100 }).outcome, 'synthetic-status');
});
test('real-looking identifiers and extra private fields fail closed without reflection', () => {
  for (const over of [
    { request: { ...request, token: 'live-token' } },
    { grant: { ...grant, receipt: 'receipt-actual' } },
    { batch: { ...batch, id: 'batch-actual' } },
    { batch: { ...batch, beneficiaryName: 'PRIVATE_SENTINEL' } },
    { grant: { ...grant, donorEmail: 'PRIVATE_SENTINEL' } },
    { request: { ...request, donorId: 'PRIVATE_SENTINEL' } }, { extra: true },
  ]) assert.deepEqual(run(over), deny);
});
test('malformed values, accessor properties, hidden fields and custom prototypes are refused', () => {
  let read = 0;
  const accessor = Object.defineProperty({ ...grant }, 'token', { enumerable: true, get() { read++; return request.token; } });
  const hidden = Object.defineProperty({ ...batch }, 'private', { value: 'PRIVATE_SENTINEL' });
  const symbol = { ...batch, [Symbol('private')]: 'PRIVATE_SENTINEL' };
  for (const over of [{ grant: accessor }, { batch: hidden }, { batch: symbol }, { request: Object.assign(Object.create(null), request) }, { now: NaN }, { now: -1 }, { now: 1500.5 }, { batch: { ...batch, revision: Number.MAX_SAFE_INTEGER + 1 } }]) assert.deepEqual(run(over), deny);
  assert.equal(read, 0);
  assert.deepEqual(evaluateSyntheticBatchStatus(null), deny);
});
test('all denials are identical; outputs are immutable and contain no receipt, token, batch or timestamps', () => {
  const frozen = Object.freeze({ request: Object.freeze({ ...request }), grant: Object.freeze({ ...grant }), batch: Object.freeze({ ...batch }), now: 1500 });
  const before = JSON.stringify(frozen);
  const result = evaluateSyntheticBatchStatus(frozen);
  assert.deepEqual(Object.keys(result).sort(), ['outcome', 'publicLookupAllowed', 'stage']);
  assert.equal(result.publicLookupAllowed, false);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(run({ grant: null })), true);
  assert.equal(JSON.stringify(frozen), before);
});
