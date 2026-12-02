import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { applyMediaAltText, validateInventory } from './apply-media-alt-text.mjs';

const inventory = JSON.parse(await readFile(new URL('../docs/qa/photo-alt-text-inventory.json', import.meta.url), 'utf8'));
const record = inventory.records.find(item => item.status === 'corrected');
const key = record.path.replace(/^\/media\//, '');
const appliable = inventory.records.filter(item => ['corrected', 'blocked'].includes(item.status)).length;
function fakeDb(rows) {
  const writes = [];
  return { writes, mediaAsset: {
    findMany: async ({ where }) => rows.filter(row => row.storageKey === where.storageKey),
    updateMany: async ({ where, data }) => { writes.push({ where, data }); return { count: where.id.in.length }; },
  } };
}

test('the reviewed inventory is valid and covers every managed asset exactly once', () => {
  validateInventory(inventory);
  assert.equal(inventory.records.filter(item => item.path.startsWith('/media/2026/')).length, 154);
  assert.equal(inventory.records.filter(item => item.status === 'blocked').length, 1);
  assert(!inventory.records.some(item => item.status === 'corrected' && item.after === item.before));
});

test('dry run writes nothing and counts what would change', async () => {
  const db = fakeDb([{ id: 'a', storageKey: key, altText: record.before }]);
  assert.deepEqual(await applyMediaAltText(db, inventory), { applied: 0, wouldApply: 1, skippedChanged: 0, missing: appliable - 1 });
  assert.equal(db.writes.length, 0);
});

test('apply updates only rows whose alt text still equals the reviewed value', async () => {
  const db = fakeDb([
    { id: 'a', storageKey: key, altText: record.before },
    { id: 'b', storageKey: key, altText: 'Edited by a person since review' },
  ]);
  const result = await applyMediaAltText(db, inventory, { apply: true });
  assert.equal(result.applied, 1);
  assert.equal(result.skippedChanged, 1);
  assert.deepEqual(db.writes[0].where.id.in, ['a']);
  assert.equal(db.writes[0].data.altText, record.after);
});

test('retained, ambiguous and reviewed records are never written', async () => {
  const other = inventory.records.find(item => item.status === 'ambiguous');
  const db = fakeDb([{ id: 'x', storageKey: other.path.replace(/^\/media\//, ''), altText: other.before }]);
  await applyMediaAltText(db, inventory, { apply: true });
  assert.equal(db.writes.length, 0);
});

test('a contact detail or leftover template in alt text is rejected', () => {
  const bad = structuredClone(inventory);
  bad.records.find(item => item.status === 'corrected').after = 'Call 99999 99999 for kits';
  assert.throws(() => validateInventory(bad), /Contact detail/);
});
