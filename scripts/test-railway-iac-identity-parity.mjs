import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareIdentityParity } from './railway-iac-identity-parity.mjs';

const inventory = () => ({
  projectId: 'synthetic-project', environmentId: 'synthetic-production',
  staged: false,
  services: [{ id: 'synthetic-website', variableNames: ['DB_URL', 'MEDIA_KEY'] }, { id: 'synthetic-worker', variableNames: ['WORKER_KEY'] }],
  buckets: ['synthetic-bucket-a', 'synthetic-bucket-b'], volumes: [], sharedVariableNames: ['SHARED_KEY'],
});
const codes = (a,b) => compareIdentityParity(a,b).map(x=>x.code);
test('identical identities and variable names pass independently of order', () => {
  const a=inventory(), b=inventory(); b.services.reverse(); b.buckets.reverse(); b.services[1].variableNames.reverse();
  assert.deepEqual(compareIdentityParity(a,b), []);
});
test('same resource counts cannot conceal replacement of a service, bucket or volume', () => {
  const a=inventory(); a.volumes=['synthetic-volume-a'];
  for (const [field,mutate] of [['services',b=>b.services[0].id='replacement'],['buckets',b=>b.buckets[0]='replacement'],['volumes',b=>b.volumes[0]='replacement']]) {
    const b=structuredClone(a); mutate(b); assert.ok(codes(a,b).includes(field+'-identity'));
  }
});
test('same variable counts cannot conceal missing, renamed or relocated variables', () => {
  const a=inventory(); const b=inventory(); [b.services[0].variableNames[0],b.services[1].variableNames[0]]=[b.services[1].variableNames[0],b.services[0].variableNames[0]];
  assert.ok(codes(a,b).includes('service-variable-names'));
  const c=inventory(); c.sharedVariableNames=['REPLACED']; assert.ok(codes(a,c).includes('shared-variable-names'));
});
test('wrong environment, staged changes, duplicates and malformed inventories fail closed', () => {
  for (const mutate of [b=>b.projectId='wrong',b=>b.environmentId='wrong',b=>b.staged=true,b=>b.buckets.push(b.buckets[0]),b=>b.services.push(structuredClone(b.services[0])),b=>b.services[0].variableNames.push('DB_URL'),b=>delete b.sharedVariableNames,b=>b.volumes=[null],b=>b.buckets=[]]) {
    const a=inventory(),b=inventory();mutate(b);assert.ok(compareIdentityParity(a,b).length>0);
  }
  assert.ok(compareIdentityParity({},{}).length>0);
});
test('unknown fields including values fail without echoing private names, IDs or values', () => {
  const a=inventory(),b=inventory(); b.services[0]['synthetic-private-field']='synthetic-private-value';
  const result=compareIdentityParity(a,b);assert.ok(result.length>0);assert.doesNotMatch(JSON.stringify(result),/synthetic-private|synthetic-website|DB_URL/);
  const c=inventory();c.buckets[0]='synthetic-private-bucket';assert.doesNotMatch(JSON.stringify(compareIdentityParity(a,c)),/synthetic-private|synthetic-bucket/);
});

const cli = fileURLToPath(new URL('./railway-iac-identity-parity.mjs', import.meta.url));
const runCli = (reference, candidate) => spawnSync(process.execPath, [cli, reference, candidate], { encoding: 'utf8', timeout: 5000 });

for (const inputIndex of [0, 1]) {
  test(`rejects a named pipe in inventory input ${inputIndex + 1} without waiting for a writer`, { skip: process.platform === 'win32' }, () => {
    const directory = mkdtempSync(join(tmpdir(), 'railway-identity-'));
    try {
      const regular = join(directory, 'inventory.json');
      const pipe = join(directory, 'synthetic-private-pipe');
      writeFileSync(regular, JSON.stringify(inventory()));
      const created = spawnSync('mkfifo', [pipe], { encoding: 'utf8' });
      assert.equal(created.status, 0, created.stderr);
      const inputs = [regular, regular];
      inputs[inputIndex] = pipe;
      const result = runCli(...inputs);
      assert.ifError(result.error);
      assert.equal(result.status, 2);
      assert.equal(result.stderr.trim(), 'Unable to read or validate private inventories.');
      assert.equal(result.stdout, '');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}

test('CLI preserves regular-file parity, mismatch, and generic malformed-input outcomes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'railway-identity-'));
  try {
    const reference = join(directory, 'reference.json');
    const candidate = join(directory, 'candidate.json');
    writeFileSync(reference, JSON.stringify(inventory()));
    writeFileSync(candidate, JSON.stringify(inventory()));
    const matching = runCli(reference, candidate);
    assert.equal(matching.status, 0);
    assert.match(matching.stdout, /Offline identity and variable-name parity OK/);
    const changed = inventory();
    changed.buckets[0] = 'synthetic-private-replacement';
    writeFileSync(candidate, JSON.stringify(changed));
    const mismatch = runCli(reference, candidate);
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /buckets-identity/);
    assert.doesNotMatch(mismatch.stderr, /synthetic-private/);
    writeFileSync(candidate, '{synthetic-private-invalid');
    for (const invalid of [candidate, directory]) {
      const result = runCli(reference, invalid);
      assert.equal(result.status, 2);
      assert.equal(result.stderr.trim(), 'Unable to read or validate private inventories.');
      assert.equal(result.stdout, '');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
