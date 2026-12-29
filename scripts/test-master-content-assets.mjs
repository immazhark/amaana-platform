import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

async function fixture({ stripTimestamps = false, initiativeCount = 2, unbatchAssets = false } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'amaana-import-assets-'));
  const suffix = randomUUID().replaceAll('-', '');
  const slugs = Array.from({ length: initiativeCount }, (_, index) => 'synthetic-' + index + '-' + suffix);
  const categorySlug = 'synthetic-category-' + suffix;
  const master = {
    version: suffix,
    categories: [{ slug: categorySlug, title: 'Synthetic', summary: 'Synthetic', description: 'Synthetic' }],
    initiatives: slugs.map(slug => ({ slug, causeSlug: categorySlug, title: 'Synthetic', summary: 'Synthetic', story: 'Synthetic' })),
  };
  try {
    await symlink(path.join(projectRoot, 'node_modules'), path.join(directory, 'node_modules'), 'junction');
    const sourceFile = path.join(projectRoot, 'prisma/apply-master-content.mjs');
    const importerFile = path.join(directory, 'apply-master-content.mjs');
    await copyFile(path.join(projectRoot, 'prisma/master-content-publication.mjs'), path.join(directory, 'master-content-publication.mjs'));
    if (stripTimestamps) {
      // Controlled counterexample in a temporary copy, never the repo/runtime.
      const source = await readFile(sourceFile, 'utf8');
      const assignment = ', "updatedAt" = (clock_timestamp() AT TIME ZONE \'UTC\')';
      assert.equal(source.split(assignment).length - 1, 4);
      await writeFile(importerFile, source.replaceAll(assignment, ''));
    } else if (unbatchAssets) {
      // Deliberate query-amplification counterexample, confined to the temp copy.
      const source = await readFile(sourceFile, 'utf8');
      const batch = `await tx.mediaAsset.findMany({
            where: {
              initiativeId: { in: initiativeIds },
              publicUrl: { in: assetUrls },
            },
            select: { initiativeId: true, publicUrl: true },
          })`;
      assert.equal(source.split(batch).length - 1, 1);
      const unbatched = `(await Promise.all(initiativeIds.map(initiativeId => tx.mediaAsset.findMany({
            where: { initiativeId, publicUrl: { in: assetUrls } },
            select: { initiativeId: true, publicUrl: true },
          })))).flat()`;
      await writeFile(importerFile, source.replace(batch, unbatched));
    } else {
      await copyFile(sourceFile, importerFile);
    }
    await writeFile(path.join(directory, 'master-programmes.json'), JSON.stringify(master));
    await writeFile(path.join(directory, 'canonical-factual-locks.json'), JSON.stringify({ version: 1, initiatives: [] }));
    const { applyMasterContent } = await import(pathToFileURL(path.join(directory, 'apply-master-content.mjs')).href);
    return {
      slugs, categorySlug, version: suffix, applyMasterContent,
      asset: (slug = slugs[0], alt = 'First entry') => ({ slug, url: '/synthetic-import.jpg', alt, caption: alt, source: 'synthetic', year: 2026 }),
      writeAssets: assets => writeFile(path.join(directory, 'integration-media.json'), JSON.stringify(assets)),
      dispose: () => rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

// Persistence is modeled here; actual importer JSON reads and Prisma SQL
// construction execute. The opt-in tests below verify real PostgreSQL behavior.
function model(slugs, preexisting = []) {
  const initiatives = slugs.map(slug => ({ id: 'id-' + slug, slug, financialSummary: {} }));
  const assets = preexisting.map(asset => ({ ...asset }));
  const tx = {
    $executeRaw: async () => 0,
    cause: { findUnique: async () => null, upsert: async () => ({ id: 'synthetic-cause' }), update: async () => ({}) },
    initiative: {
      findUnique: async ({ where }) => initiatives.find(record => record.slug === where.slug) ?? null,
      findMany: async ({ where }) => initiatives.filter(record => where.slug.in.includes(record.slug)),
      upsert: async ({ where }) => initiatives.find(record => record.slug === where.slug),
      updateMany: async () => ({ count: 0 }),
    },
    mediaAsset: {
      findFirst: async ({ where }) => assets.find(asset => asset.initiativeId === where.initiativeId && asset.publicUrl === where.publicUrl) ?? null,
      findMany: async ({ where }) => assets.filter(asset => where.initiativeId.in.includes(asset.initiativeId) && where.publicUrl.in.includes(asset.publicUrl)).map(asset => ({ ...asset })),
      create: async ({ data }) => { assets.push(data); return data; },
      createMany: async ({ data }) => { assets.push(...data); return { count: data.length }; },
      updateMany: async () => ({ count: 0 }),
    },
  };
  return { prisma: { $transaction: async operation => operation(tx) }, assets };
}

const scenarios = [
  ['unique input', f => [f.asset()], []],
  ['duplicate fresh input preserves first metadata and order', f => [f.asset(), f.asset(f.slugs[0], 'Later entry')], []],
  ['preexisting asset remains unchanged', f => [f.asset(), f.asset()], ['existing']],
  ['same URL on different initiatives remains distinct', f => [f.asset(), f.asset(f.slugs[1])], []],
  ['unknown initiative is skipped', f => [f.asset('unknown-synthetic-slug')], []],
  ['empty input creates no assets', () => [], []],
  ['repeated import remains idempotent', f => [f.asset(), f.asset()], [], true],
];

for (const [name, input, existing, repeat] of scenarios) {
  test(name, async () => {
    const f = await fixture();
    try {
      const preexisting = existing.length ? [{ initiativeId: 'id-' + f.slugs[0], publicUrl: '/synthetic-import.jpg', altText: 'Stored entry', sortOrder: 9 }] : [];
      const db = model(f.slugs, preexisting);
      await f.writeAssets(input(f));
      await f.applyMasterContent(db.prisma);
      if (repeat) await f.applyMasterContent(db.prisma);
      const expectedCount = name.startsWith('same URL') ? 2 : ['unknown initiative is skipped', 'empty input creates no assets'].includes(name) ? 0 : 1;
      assert.equal(db.assets.length, expectedCount);
      if (expectedCount) {
        assert.equal(db.assets[0].altText, preexisting.length ? 'Stored entry' : 'First entry');
        assert.equal(db.assets[0].sortOrder, preexisting.length ? 9 : -20);
      }
      if (expectedCount === 2) assert.notEqual(db.assets[0].initiativeId, db.assets[1].initiativeId);
    } finally { await f.dispose(); }
  });
}

for (const scoped of [false, true]) {
  test('PostgreSQL rollback-only import: ' + (scoped ? 'same URL in different initiatives' : 'duplicate fresh input'), {
    skip: process.env.AMAANA_DATABASE_TESTS !== 'true',
  }, async () => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) && database.pathname === '/amaana',
      'Importer DB tests require the isolated loopback amaana database');
    const { createPrismaClient } = await import('../prisma/client.mjs');
    const prisma = createPrismaClient();
    const f = await fixture();
    const rollback = new Error('synthetic importer test rollback');
    try {
      await f.writeAssets([f.asset(), f.asset(scoped ? f.slugs[1] : f.slugs[0], 'Later entry')]);
      await assert.rejects(f.applyMasterContent({
        $transaction: (operation, options) => prisma.$transaction(async tx => {
          await operation(tx);
          const assets = await tx.mediaAsset.findMany({
            where: { initiative: { slug: { in: f.slugs } } }, orderBy: { sortOrder: 'asc' },
          });
          assert.equal(assets.length, scoped ? 2 : 1);
          assert.equal(assets[0].altText, 'First entry');
          assert.equal(assets[0].sortOrder, -20);
          if (scoped) assert.notEqual(assets[0].initiativeId, assets[1].initiativeId);
          throw rollback;
        }, options),
      }), error => error === rollback);
      assert.equal(await prisma.initiative.count({ where: { slug: { in: f.slugs } } }), 0);
      assert.equal(await prisma.cause.count({ where: { slug: f.categorySlug } }), 0);
    } finally {
      await prisma.$disconnect();
      await f.dispose();
    }
  });
}

for (const fastPath of [false, true]) {
  test('PostgreSQL legacy timestamp parity: ' + (fastPath ? 'version-marker fast path' : 'full import'), {
    skip: process.env.AMAANA_DATABASE_TESTS !== 'true',
  }, async () => {
    const database = new URL(process.env.DATABASE_URL ?? '');
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) && database.pathname === '/amaana',
      'Importer DB tests require the isolated loopback amaana database');
    const { createPrismaClient } = await import('../prisma/client.mjs');
    const prisma = createPrismaClient();
    const categorySlugs = ['education-support', 'amaana-taleem'];
    const markerSlug = 'auto-rickshaw-livelihood-support';
    const categorySnapshot = () => prisma.cause.findMany({ where: { slug: { in: categorySlugs } }, orderBy: { slug: 'asc' } });
    const markerSnapshot = () => prisma.initiative.findUnique({ where: { slug: markerSlug } });
    const oldDate = new Date('2000-01-01T00:00:00Z');
    try {
      const categoriesBefore = await categorySnapshot();
      const markerBefore = await markerSnapshot();
      for (const stripTimestamps of [true, false]) {
        const f = await fixture({ stripTimestamps });
        const rollback = new Error('synthetic timestamp test rollback');
        const suffix = f.version;
        const legacySlug = 'legacy-' + suffix;
        const unaffectedSlug = 'unaffected-' + suffix;
        try {
          await f.writeAssets([]);
          await assert.rejects(f.applyMasterContent({
            $transaction: (operation, options) => prisma.$transaction(async tx => {
              await tx.$executeRaw`SET LOCAL TIME ZONE 'Asia/Kolkata'`;
              const categoryData = { title: 'Synthetic', summary: 'Synthetic', description: 'Synthetic', status: 'PUBLISHED', updatedAt: oldDate };
              const legacy = await tx.cause.upsert({ where: { slug: categorySlugs[0] }, create: { slug: categorySlugs[0], ...categoryData }, update: categoryData });
              const target = await tx.cause.upsert({ where: { slug: categorySlugs[1] }, create: { slug: categorySlugs[1], ...categoryData }, update: categoryData });
              const user = await tx.user.create({ data: { name: 'Synthetic', email: suffix + '@example.test' } });
              const initiative = await tx.initiative.create({ data: { slug: legacySlug, title: 'Synthetic', summary: 'Synthetic', story: 'Synthetic', causeId: legacy.id, updatedAt: oldDate } });
              const story = await tx.story.create({ data: { slug: legacySlug, title: 'Synthetic', summary: 'Synthetic', body: 'Synthetic', causeId: legacy.id, initiativeId: initiative.id, updatedAt: oldDate } });
              const appeal = await tx.appeal.create({ data: { slug: legacySlug, title: 'Synthetic', summary: 'Synthetic', story: 'Synthetic', category: 'MEDICAL', beneficiaryName: 'Synthetic', goalAmount: 1000, createdById: user.id, causeId: legacy.id, initiativeId: initiative.id, updatedAt: oldDate } });
              const unaffected = await tx.initiative.create({ data: { slug: unaffectedSlug, title: 'Synthetic', summary: 'Synthetic', story: 'Synthetic', causeId: target.id, updatedAt: oldDate } });
              if (fastPath) await tx.initiative.upsert({
                where: { slug: markerSlug },
                create: { slug: markerSlug, title: 'Synthetic', summary: 'Synthetic', story: 'Synthetic', causeId: target.id, financialSummary: { contentVersion: f.version } },
                update: { financialSummary: { contentVersion: f.version } },
              });
              // adapter-pg relabels timestamptz text as +00:00, dropping the session offset; read UTC wall time like the importer writes.
              const [{ time: before }] = await tx.$queryRaw`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS time`;
              assert.equal(await operation(tx), fastPath ? 0 : 2);
              const [{ time: after }] = await tx.$queryRaw`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS time`;
              const records = [
                await tx.cause.findUniqueOrThrow({ where: { id: legacy.id } }),
                await tx.initiative.findUniqueOrThrow({ where: { id: initiative.id } }),
                await tx.story.findUniqueOrThrow({ where: { id: story.id } }),
                await tx.appeal.findUniqueOrThrow({ where: { id: appeal.id } }),
              ];
              assert.equal(records[0].status, 'ARCHIVED');
              for (const record of records.slice(1)) assert.equal(record.causeId, target.id);
              for (const record of records) {
                if (stripTimestamps) assert.equal(record.updatedAt.getTime(), oldDate.getTime());
                else {
                  assert.ok(record.updatedAt.getTime() > oldDate.getTime());
                  // TIMESTAMP(3) rounds sub-millisecond database clock values.
                  assert.ok(record.updatedAt.getTime() >= before.getTime() - 1 && record.updatedAt.getTime() <= after.getTime() + 1);
                }
              }
              const control = await tx.initiative.findUniqueOrThrow({ where: { id: unaffected.id } });
              assert.equal(control.causeId, target.id);
              assert.equal(control.updatedAt.getTime(), oldDate.getTime());
              throw rollback;
            }, options),
          }), error => error === rollback);
          assert.deepEqual(await categorySnapshot(), categoriesBefore);
          assert.deepEqual(await markerSnapshot(), markerBefore);
          assert.equal(await prisma.initiative.count({ where: { slug: { in: [...f.slugs, legacySlug, unaffectedSlug] } } }), 0);
          assert.equal(await prisma.story.count({ where: { slug: legacySlug } }), 0);
          assert.equal(await prisma.appeal.count({ where: { slug: legacySlug } }), 0);
          assert.equal(await prisma.user.count({ where: { email: suffix + '@example.test' } }), 0);
          assert.equal(await prisma.cause.count({ where: { slug: f.categorySlug } }), 0);
        } finally { await f.dispose(); }
      }
    } finally { await prisma.$disconnect(); }
  });
}

// AF-R046: read amplification. The importer must batch lookups, so the number of read
// and bulk-write operations is independent of how many initiatives are imported;
// only the unavoidable per-row upserts scale with the input.
function recorder(target, prefix, log) {
  return new Proxy(target, {
    get(object, key) {
      const value = object[key];
      if (typeof value === 'function') return (...args) => { log.push(prefix + String(key)); return value.apply(object, args); };
      if (value && typeof value === 'object') return recorder(value, prefix + String(key) + '.', log);
      return value;
    },
  });
}

async function countOperations(initiativeCount) {
  const f = await fixture({ initiativeCount });
  try {
    const db = model(f.slugs);
    const log = [];
    await f.writeAssets(f.slugs.map(slug => f.asset(slug)));
    await f.applyMasterContent({ $transaction: operation => db.prisma.$transaction(tx => operation(recorder(tx, '', log))) });
    const count = name => log.filter(entry => entry === name).length;
    const reads = log.filter(entry => /\.(findUnique|findFirst|findMany|count)$/.test(entry));
    return { log, reads: reads.length, readNames: reads.sort(), initiativeUpserts: count('initiative.upsert'), causeUpserts: count('cause.upsert'), createMany: count('mediaAsset.createMany'), assets: db.assets.length };
  } finally { await f.dispose(); }
}

test('AF-R046 import read and bulk-write operations do not grow with the number of initiatives', async () => {
  const small = await countOperations(2);
  const large = await countOperations(40);
  assert.deepEqual(large.readNames, small.readNames);
  assert.ok(small.reads <= 8, 'read operations stay a small constant: ' + small.readNames.join(', '));
  assert.equal(large.createMany, small.createMany);
  assert.equal(large.createMany, 1);
  // Only per-row writes scale, and they scale 1:1 with input (no hidden extra queries).
  assert.equal(small.initiativeUpserts, 2);
  assert.equal(large.initiativeUpserts, 40);
  assert.equal(large.causeUpserts, small.causeUpserts);
  assert.equal(large.assets, 40);
});

/** Capture only statement counts, never SQL parameters or database row contents.
 * Prisma operation mocks cannot prove native database query amplification.
 * Native upsert implementation can legitimately vary by Prisma version; keep
 * separate counters for direct media reads, inserts and total statements.
 */
function recordImporterQuery(counts, query) {
  counts.statements++;
  if (/^\s*SELECT\b[\s\S]*?\bFROM\s+(?:"[^"]+"\.)?"MediaAsset"(?:\s|$)/i.test(query)) counts.mediaReads++;
  if (/^\s*INSERT\s+INTO\s+(?:"[^"]+"\.)?"MediaAsset"(?:\s|\()/i.test(query)) counts.mediaInserts++;
}

test('SQL statement counter counts physical media reads/inserts without retaining queries', () => {
  const counts = { statements: 0, mediaReads: 0, mediaInserts: 0 };
  for (const query of [
    'SELECT "public"."MediaAsset"."initiativeId" FROM "public"."MediaAsset" WHERE 1=1',
    'INSERT INTO "public"."MediaAsset" ("id") VALUES ($1)',
    'UPDATE "public"."MediaAsset" SET "initiativeId" = $1',
    'SELECT "public"."Initiative"."id" FROM "public"."Initiative"',
    'SELECT pg_advisory_xact_lock(2026091501)',
    'SELECT "MediaAsset"."id" FROM "MediaAsset" WHERE 1=1',
  ]) recordImporterQuery(counts, query);
  assert.deepEqual(counts, { statements: 6, mediaReads: 2, mediaInserts: 1 });
});

async function measurePhysicalImport(initiativeCount, unbatchAssets = false) {
  const database = new URL(process.env.DATABASE_URL ?? '');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) && database.pathname === '/amaana',
    'Importer SQL measurement requires the isolated loopback amaana database');
  const { createPrismaClient } = await import('../prisma/client.mjs');
  const prisma = createPrismaClient({ log: [{ emit: 'event', level: 'query' }] });
  const f = await fixture({ initiativeCount, unbatchAssets });
  const counts = { statements: 0, mediaReads: 0, mediaInserts: 0 };
  let recording = false;
  prisma.$on('query', event => {
    if (recording) recordImporterQuery(counts, event.query);
  });
  const rollback = new Error('synthetic query measurement rollback');
  try {
    // Two entries per initiative, deliberately deduplicated by the importer.
    await f.writeAssets(f.slugs.flatMap(slug => [f.asset(slug), f.asset(slug, 'Duplicate')]));
    await assert.rejects(f.applyMasterContent({
      $transaction: (operation, options) => prisma.$transaction(async tx => {
        recording = true;
        try { assert.equal(await operation(tx), initiativeCount); }
        finally { recording = false; }
        const persisted = await tx.mediaAsset.findMany({
          where: { initiative: { slug: { in: f.slugs } } },
          select: { initiativeId: true, altText: true },
        });
        assert.equal(persisted.length, initiativeCount);
        assert.equal(new Set(persisted.map(row => row.initiativeId)).size, initiativeCount);
        assert.ok(persisted.every(row => row.altText === 'First entry'));
        throw rollback;
      }, options),
    }), error => error === rollback);
    assert.equal(await prisma.initiative.count({ where: { slug: { in: f.slugs } } }), 0);
    assert.equal(await prisma.cause.count({ where: { slug: f.categorySlug } }), 0);
    return counts;
  } finally {
    recording = false;
    await prisma.$disconnect();
    await f.dispose();
  }
}

// Total statements are diagnostic: unrelated native upserts and query events can vary.
// The fixed media budgets and exact 40-read mutation are the acceptance invariants.
function assertPhysicalMediaBudget(small, large, control) {
  for (const counts of [small, large, control]) {
    assert.ok(Number.isSafeInteger(counts.statements) && counts.statements >= counts.mediaReads + counts.mediaInserts, 'physical media counts must fit within all recorded SQL');
  }
  assert.equal(small.mediaReads, 1);
  assert.equal(large.mediaReads, 1);
  assert.equal(small.mediaInserts, 1);
  assert.equal(large.mediaInserts, 1);
  assert.equal(control.mediaReads, 40);
  assert.equal(control.mediaInserts, 1);
}

test('physical media budget accepts observed counts despite unrelated total-statement variation', () => {
  const small = { statements: 16, mediaReads: 1, mediaInserts: 1 };
  const large = { statements: 55, mediaReads: 1, mediaInserts: 1 };
  const control = { statements: 93, mediaReads: 40, mediaInserts: 1 };
  assertPhysicalMediaBudget(small, large, control);
  assertPhysicalMediaBudget(small, { ...large, statements: 54 }, control);
});

test('physical media budget rejects amplification, insensitive control and inconsistent counters', () => {
  const small = { statements: 16, mediaReads: 1, mediaInserts: 1 };
  const large = { statements: 55, mediaReads: 1, mediaInserts: 1 };
  const control = { statements: 93, mediaReads: 40, mediaInserts: 1 };
  for (const changed of [{ ...large, mediaReads: 2 }, { ...large, mediaInserts: 2 }, { ...large, statements: 1 }]) {
    assert.throws(() => assertPhysicalMediaBudget(small, changed, control));
  }
  assert.throws(() => assertPhysicalMediaBudget(small, large, { ...control, mediaReads: 1 }));
  assert.throws(() => assertPhysicalMediaBudget(small, large, { ...control, mediaInserts: 2 }));
});

test('AF-R046 PostgreSQL physical media reads and bulk inserts stay constant across input sizes', {
  skip: process.env.AMAANA_DATABASE_TESTS !== 'true',
}, async () => {
  const small = await measurePhysicalImport(2);
  const large = await measurePhysicalImport(40);
  const control = await measurePhysicalImport(40, true);
  console.log('AF-R046 isolated importer SQL counts:', JSON.stringify({ small, large, unbatchedControl: control }));
  assertPhysicalMediaBudget(small, large, control);
});
