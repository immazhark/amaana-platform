import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Applies the reviewed alt text in docs/qa/photo-alt-text-inventory.json.
 * Dry run unless `apply` is true. An update only runs while the stored alt text
 * still equals the reviewed `before` value, so a later human edit is never overwritten.
 */
export const APPLY_STATUSES = new Set(['corrected', 'blocked']);

export function validateInventory(inventory) {
  assert.equal(inventory.version, 1);
  const keys = new Set();
  for (const record of inventory.records) {
    assert(!keys.has(record.assetKey), `Duplicate asset ${record.assetKey}`);
    keys.add(record.assetKey);
    if (!APPLY_STATUSES.has(record.status)) continue;
    assert(/^\/media\/\d{4}\/[0-9a-f-]{36}\.(jpg|png)$/.test(record.path), `Unexpected managed path ${record.path}`);
    assert(record.after.trim() && record.after.length <= 125, `Alt text length: ${record.assetKey}`);
    assert(!/^(image|photo|picture) of/i.test(record.after), `Redundant prefix: ${record.assetKey}`);
    assert(!/selected programme photograph/.test(record.after), `Template left in: ${record.assetKey}`);
    assert(!/\d{5}[ -]?\d{5}|@/.test(record.after), `Contact detail in alt text: ${record.assetKey}`);
  }
}

export async function applyMediaAltText(db, inventory, { apply = false } = {}) {
  validateInventory(inventory);
  const result = { applied: 0, wouldApply: 0, skippedChanged: 0, missing: 0 };
  for (const record of inventory.records.filter(item => APPLY_STATUSES.has(item.status))) {
    const where = { storageKey: record.path.replace(/^\/media\//, '') };
    const rows = await db.mediaAsset.findMany({ where, select: { id: true, altText: true } });
    if (rows.length === 0) { result.missing += 1; continue; }
    const current = rows.filter(row => row.altText === record.before);
    result.skippedChanged += rows.length - current.length;
    if (current.length === 0) continue;
    if (!apply) { result.wouldApply += current.length; continue; }
    const updated = await db.mediaAsset.updateMany({
      where: { id: { in: current.map(row => row.id) }, altText: record.before },
      data: { altText: record.after },
    });
    result.applied += updated.count;
  }
  return result;
}

if (path.basename(process.argv[1] ?? '') === 'apply-media-alt-text.mjs') {
  const { createPrismaClient } = await import('../prisma/client.mjs');
  const inventory = JSON.parse(await readFile(path.resolve(import.meta.dirname, '../docs/qa/photo-alt-text-inventory.json'), 'utf8'));
  const prisma = createPrismaClient();
  try {
    const apply = process.argv.includes('--apply');
    console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', ...(await applyMediaAltText(prisma, inventory, { apply })) }));
  } finally { await prisma.$disconnect(); }
}
