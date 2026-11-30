import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const baseline = JSON.parse(readFileSync(new URL('./railway-iac-observed-2026-11-26.json', import.meta.url), 'utf8'));
const identity = { deploymentId: '00000000-0000-4000-8000-000000000001', commitSha: 'a'.repeat(40), runtimeCommitSha: 'a'.repeat(40), status: 'SUCCESS', environment: 'production', branch: 'main' };
const evidence = { deploymentId: identity.deploymentId, commitSha: identity.commitSha, builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile', healthcheckPath: '/api/health/ready', healthcheckTimeout: 300, restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 3 };
const target = structuredClone(baseline);
Object.assign(target.website, { builder: evidence.builder, dockerfilePath: evidence.dockerfilePath, healthcheckTimeout: evidence.healthcheckTimeout, restartPolicyType: evidence.restartPolicyType, preDeployTimeoutSeconds: 300 });
const cases = [
  ['railway-iac-parity.mjs', [baseline]],
  ['railway-iac-deployment-parity.mjs', [evidence, target, identity]],
];
for (const [script, documents] of cases) {
  const run = args => spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], { encoding: 'utf8', timeout: 2500 });
  const withInputs = callback => {
    const directory = mkdtempSync(join(tmpdir(), 'railway-cli-inputs-'));
    try {
      const paths = documents.map((value, index) => {
        const path = join(directory, `${index}.json`);
        writeFileSync(path, JSON.stringify(value));
        return path;
      });
      callback(directory, paths);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  };
  for (const index of documents.keys()) {
    test(`${script} rejects a named pipe at argument ${index + 1}`, { skip: process.platform === 'win32' }, () => withInputs((directory, paths) => {
      const pipe = join(directory, 'private-synthetic-pipe');
      const created = spawnSync('mkfifo', [pipe], { encoding: 'utf8' });
      assert.equal(created.status, 0, created.stderr);
      paths[index] = pipe;
      const result = run(paths);
      assert.ifError(result.error);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /^Unable to read or validate sanitized/);
      assert.doesNotMatch(result.stderr, /private-synthetic/);
      assert.equal(result.stdout, '');
    }));
  }
  test(`${script} preserves regular JSON success, mismatch and malformed-input outcomes`, () => withInputs((directory, paths) => {
    const matching = run(paths);
    assert.ifError(matching.error);
    assert.equal(matching.status, 0, matching.stderr);
    assert.match(matching.stdout, /Offline .*parity OK/i);
    const index = documents.length === 1 ? 0 : 1;
    const changed = structuredClone(documents[index]);
    changed.bucketCount--;
    writeFileSync(paths[index], JSON.stringify(changed));
    const mismatch = run(paths);
    assert.equal(mismatch.status, 1, mismatch.stderr);
    assert.match(mismatch.stderr, /bucket-inventory/);
    writeFileSync(paths[index], '{private-synthetic-invalid');
    for (const invalid of [paths[index], directory]) {
      const args = [...paths];
      args[index] = invalid;
      const result = run(args);
      assert.ifError(result.error);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /^Unable to read or validate sanitized/);
      assert.doesNotMatch(result.stderr, /private-synthetic/);
      assert.equal(result.stdout, '');
    }
  }));
}
