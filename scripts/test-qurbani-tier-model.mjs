import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSyntheticQurbaniPlan } from './qurbani-tier-model.mjs';

const plan = (over = {}) => ({
  version: 'SYNTHETIC_QURBANI_TIER_PLAN_V1',
  capacity: 12,
  tiers: [{ code: 'SYNTHETIC_A', capacityUnits: 1, pricePaise: 100 }, { code: 'SYNTHETIC_B', capacityUnits: 3, pricePaise: 250 }],
  allocations: [{ ref: 'synthetic-1', tier: 'SYNTHETIC_B', quantity: 2, state: 'verified' }, { ref: 'synthetic-2', tier: 'SYNTHETIC_A', quantity: 2, state: 'pending' }],
  ...over,
});
const run = over => evaluateSyntheticQurbaniPlan(plan(over));

test('different synthetic tiers consume one shared capacity; pending is separate from verified', () => {
  assert.deepEqual(run(), { status: 'SYNTHETIC_NOT_PUBLIC', checkoutAllowed: false, capacity: 12, verifiedUnits: 6, pendingUnits: 2, remainingUnits: 4, verifiedPaise: 500, pendingPaise: 200 });
});
test('an empty plan is not a published campaign or available checkout', () => {
  assert.deepEqual(run({ allocations: [] }), { status: 'SYNTHETIC_NOT_PUBLIC', checkoutAllowed: false, capacity: 12, verifiedUnits: 0, pendingUnits: 0, remainingUnits: 12, verifiedPaise: 0, pendingPaise: 0 });
});
test('released allocations do not count as verified or pending', () => {
  const input = plan(); input.allocations.push({ ref: 'synthetic-3', tier: 'SYNTHETIC_B', quantity: 4, state: 'released' });
  assert.deepEqual(evaluateSyntheticQurbaniPlan(input), run());
});
test('shared capacity cannot be exceeded even by distinct tiers', () => {
  assert.throws(() => run({ capacity: 7 }), /capacity/i);
});
test('duplicates, unknown tiers and unreviewed states are rejected', () => {
  for (const allocations of [[...plan().allocations, plan().allocations[0]], [{ ...plan().allocations[0], tier: 'SYNTHETIC_C' }], [{ ...plan().allocations[0], state: 'paid' }]]) assert.throws(() => run({ allocations }));
  assert.throws(() => run({ tiers: [plan().tiers[0], plan().tiers[0]] }));
});
test('invalid, unsafe and fractional input cannot become a counter or price total', () => {
  for (const capacity of [-1, -0, 0, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '12']) assert.throws(() => run({ capacity }));
  for (const pricePaise of [0, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER]) assert.throws(() => run({ tiers: [{ ...plan().tiers[0], pricePaise }, plan().tiers[1]], allocations: [{ ...plan().allocations[1], quantity: 2 }] }));
  for (const quantity of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER]) assert.throws(() => run({ allocations: [{ ...plan().allocations[0], quantity }] }));
});
test('real campaign identifiers, personal information and publication flags are refused', () => {
  for (const input of [plan({ version: 'LIVE' }), plan({ published: true }), plan({ donorEmail: 'synthetic@example.invalid' }), plan({ allocations: [{ ...plan().allocations[0], ref: 'real-receipt-123' }] }), plan({ tiers: [{ ...plan().tiers[0], code: 'goat' }] })]) assert.throws(() => evaluateSyntheticQurbaniPlan(input));
});
test('accessors, hidden fields, sparse arrays and custom prototypes fail closed', () => {
  let reads = 0;
  const evil = Object.defineProperty(plan(), 'capacity', { enumerable: true, get() { reads++; return 12; } });
  assert.throws(() => evaluateSyntheticQurbaniPlan(evil));
  const hidden = Object.defineProperty(plan(), 'private', { value: 'hidden' });
  assert.throws(() => evaluateSyntheticQurbaniPlan(hidden));
  const sparse = Array(2); sparse[1] = plan().tiers[0];
  assert.throws(() => run({ tiers: sparse }));
  assert.throws(() => evaluateSyntheticQurbaniPlan(Object.assign(Object.create(null), plan())));
  assert.equal(reads, 0);
});
test('frozen inputs are not changed and order does not change the summary', () => {
  const input = plan(); input.tiers.forEach(Object.freeze); input.allocations.forEach(Object.freeze); Object.freeze(input.tiers); Object.freeze(input.allocations); Object.freeze(input);
  const before = JSON.stringify(input);
  assert.deepEqual(evaluateSyntheticQurbaniPlan(input), run({ tiers: [...input.tiers].reverse(), allocations: [...input.allocations].reverse() }));
  assert.equal(JSON.stringify(input), before);
});
test('aggregate paise overflow is rejected even when each allocation is safe', () => {
  assert.throws(() => run({ tiers: [{ code: 'SYNTHETIC_A', capacityUnits: 1, pricePaise: Number.MAX_SAFE_INTEGER }], allocations: [{ ref: 'synthetic-1', tier: 'SYNTHETIC_A', quantity: 1, state: 'verified' }, { ref: 'synthetic-2', tier: 'SYNTHETIC_A', quantity: 1, state: 'verified' }] }), /unsafe/i);
});
test('maximum shared capacity is safe without summing two potentially unsafe counts', () => {
  const tier = { code: 'SYNTHETIC_A', capacityUnits: 1, pricePaise: 1 };
  const allocation = { ref: 'synthetic-1', tier: tier.code, quantity: Number.MAX_SAFE_INTEGER, state: 'verified' };
  const input = { capacity: Number.MAX_SAFE_INTEGER, tiers: [tier], allocations: [allocation] };
  assert.equal(run(input).remainingUnits, 0);
  assert.throws(() => run({ ...input, allocations: [allocation, { ...allocation, ref: 'synthetic-2', quantity: 1, state: 'pending' }] }), /capacity/i);
});
