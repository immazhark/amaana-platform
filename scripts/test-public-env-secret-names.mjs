import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const preflightScript = fileURLToPath(new URL("./check-public-env-secret-names.mjs", import.meta.url));

test("prebuild and predev reject public credential names before generating assets", async () => {
  const { scripts } = JSON.parse(await readFile("package.json", "utf8"));
  assert.match(scripts.prebuild, /^npm run security:public-env && /);
  assert.match(scripts.predev, /^npm run security:public-env -- --development && /);
});

test("the public credential preflight fails closed without echoing a secret", () => {
  const value = "synthetic-secret-for-source-test";
  const name = "NEXT_PUBLIC_MEDIA_S3_SECRET_ACCESS_KEY";
  const result = spawnSync(process.execPath, ["scripts/check-public-env-secret-names.mjs"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, [name]: value },
  });

  assert.equal(result.status, 1);
  assert.equal(result.error, undefined);
  assert.match(result.stderr, new RegExp(name));
  assert.doesNotMatch(result.stdout + result.stderr, /synthetic-secret-for-source-test/);
});

test("the public credential preflight permits approved public settings", () => {
  const result = spawnSync(process.execPath, ["scripts/check-public-env-secret-names.mjs"], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      NEXT_PUBLIC_APP_URL: "https://amaanafoundation.org",
      NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_synthetic",
      NEXT_PUBLIC_DONATION_UPI_QR_URL: "https://amaanafoundation.org/media/qr.png",
    },
  });

  assert.equal(result.status, 0);
  assert.equal(result.error, undefined);
});

test("production preflight checks dotenv credential names before Next loads them", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "amaana-public-env-test-"));
  try {
    await writeFile(path.join(workspace, ".env.production.local"), "NEXT_PUBLIC_MEDIA_S3_SECRET_ACCESS_KEY=synthetic-file-secret\n");
    const result = spawnSync(process.execPath, [preflightScript], {
      cwd: workspace,
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    });

    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NEXT_PUBLIC_MEDIA_S3_SECRET_ACCESS_KEY/);
    assert.doesNotMatch(result.stderr, /synthetic-file-secret/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("development preflight checks dotenv credential names and preserves public URLs", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "amaana-public-env-test-"));
  try {
    await writeFile(path.join(workspace, ".env.development.local"), "NEXT_PUBLIC_APP_URL=https://amaanafoundation.org\nexport NEXT_PUBLIC_R2_API_TOKEN=synthetic-file-token\n");
    const result = spawnSync(process.execPath, [preflightScript, "--development"], {
      cwd: workspace,
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    });

    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NEXT_PUBLIC_R2_API_TOKEN/);
    assert.doesNotMatch(result.stderr, /synthetic-file-token/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});


test("rejects mixed-case, numeric and underscore-prefixed credential suffixes without value echo", async () => {
  const { rejectPublicCredentialNames } = await import("./check-public-env-secret-names.mjs");
  const names = [
    "NEXT_PUBLIC_media_s3_secret_access_key",
    "NEXT_PUBLIC_MEDIA_S3_Secret_ACCESS_KEY",
    "NEXT_PUBLIC_9_SECRET",
    "NEXT_PUBLIC__SECRET",
  ];
  const errors = rejectPublicCredentialNames(Object.fromEntries(names.map(name => [name, "synthetic-sensitive-value"])));
  assert.equal(errors.length, names.length);
  for (const name of names) assert.ok(errors.some(error => error.includes(name)));
  assert.doesNotMatch(errors.join("\n"), /synthetic-sensitive-value/);
});

test("rejects mixed-case and numeric credential names loaded from dotenv before build", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "amaana-public-env-variant-test-"));
  try {
    await writeFile(path.join(workspace, ".env.production.local"),
      "NEXT_PUBLIC_media_s3_secret_access_key=synthetic-sensitive-value\n" +
      "NEXT_PUBLIC_9_SECRET=synthetic-sensitive-value\n");
    const result = spawnSync(process.execPath, [preflightScript], {
      cwd: workspace, encoding: "utf8", env: { PATH: process.env.PATH },
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NEXT_PUBLIC_media_s3_secret_access_key/);
    assert.match(result.stderr, /NEXT_PUBLIC_9_SECRET/);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-sensitive-value/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("permits approved public identifiers and ignores case-changed public prefixes", async () => {
  const { rejectPublicCredentialNames } = await import("./check-public-env-secret-names.mjs");
  assert.deepEqual(rejectPublicCredentialNames({
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_synthetic",
    NEXT_PUBLIC_APP_URL: "https://amaanafoundation.org",
    NEXT_PUBLIC_ALLOW_INDEXING: "false",
    next_public_media_s3_secret_access_key: "not-public-prefix",
  }), []);
});

test("AF-R005 rejects concatenated private credential aliases in publicly bundled variable names", async () => {
  const { rejectPublicCredentialNames } = await import("./check-public-env-secret-names.mjs");
  const aliases = [
    "NEXT_PUBLIC_RAZORPAY_SECRETKEY",
    "NEXT_PUBLIC_MAIL_APIKEY",
    "NEXT_PUBLIC_MEDIA_ACCESSTOKEN",
    "NEXT_PUBLIC_ADMIN_AUTHTOKEN",
    "NEXT_PUBLIC_STORAGE_PRIVATEKEY",
    "NEXT_PUBLIC_MEDIA_ACCESSKEY",
  ];
  const violations = rejectPublicCredentialNames(Object.fromEntries(
    aliases.map(name => [name, "synthetic-never-a-real-key-value"]),
  ));
  assert.deepEqual(violations.map(problem => problem.split(" must not")[0]).sort(), aliases.sort());
  assert.doesNotMatch(violations.join("\n"), /synthetic-never-a-real-key-value/);
  assert.deepEqual(rejectPublicCredentialNames({
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_synthetic",
    NEXT_PUBLIC_APP_URL: "https://amaanafoundation.org",
  }), []);
});

test("AF-R005 dotenv preflight fails closed on a concatenated public secret alias", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "amaana-public-alias-"));
  try {
    await writeFile(path.join(workspace, ".env.production.local"),
      "NEXT_PUBLIC_RAZORPAY_SECRETKEY=synthetic-private-credential-value\n");
    const result = spawnSync(process.execPath, [preflightScript], {
      cwd: workspace, encoding: "utf8", env: { PATH: process.env.PATH },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NEXT_PUBLIC_RAZORPAY_SECRETKEY/);
    assert.doesNotMatch(result.stderr + result.stdout, /synthetic-private-credential-value/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("AF-R005 rejects compact secret and credential-name suffixes without blocking public identifiers", async () => {
  const { rejectPublicCredentialNames } = await import("./check-public-env-secret-names.mjs");
  const privateAliases = [
    "NEXT_PUBLIC_RAZORPAYWEBHOOKSECRET",
    "NEXT_PUBLIC_ADMINPASSWORD",
    "NEXT_PUBLIC_SERVICEAPITOKEN",
    "NEXT_PUBLIC_MEDIAACCESSKEY",
    "NEXT_PUBLIC_PROVIDERPRIVATEKEY",
  ];
  const issues = rejectPublicCredentialNames(Object.fromEntries(
    privateAliases.map(name => [name, "synthetic-private-only-fixture"]),
  ));
  assert.deepEqual(
    issues.map(item => item.split(" must not")[0]).sort(),
    privateAliases.sort(),
  );
  assert.equal(issues.join("\n").includes("synthetic-private-only-fixture"), false);
  assert.deepEqual(rejectPublicCredentialNames({
    NEXT_PUBLIC_APP_URL: "https://amaanafoundation.org",
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_public_identifier",
    NEXT_PUBLIC_ALLOW_INDEXING: "false",
  }), []);
});

test("AF-R005 rejects public aliases of database connection settings and server token peppers", async () => {
  const { rejectPublicCredentialNames } = await import("./check-public-env-secret-names.mjs");
  const aliases = [
    "NEXT_PUBLIC_DATABASE_URL", "NEXT_PUBLIC_database_url",
    "NEXT_PUBLIC_POSTGRES_URL", "NEXT_PUBLIC_POSTGRESQL_URL", "NEXT_PUBLIC_DATABASE_DSN",
    "NEXT_PUBLIC_ASSISTANCE_TOKEN_PEPPER", "NEXT_PUBLIC_DONATION_TOKEN_PEPPER",
    "NEXT_PUBLIC_AUTH_RATE_LIMIT_PEPPER",
  ];
  const issues = rejectPublicCredentialNames(Object.fromEntries(aliases.map(name => [name, "synthetic-private-setting"])));
  assert.deepEqual(issues.map(issue => issue.split(" must not")[0]), [...aliases].sort());
  assert.doesNotMatch(issues.join("\n"), /synthetic-private-setting/);
  assert.deepEqual(rejectPublicCredentialNames({
    DATABASE_URL: "synthetic-private-setting", ASSISTANCE_TOKEN_PEPPER: "synthetic-private-setting",
    NEXT_PUBLIC_APP_URL: "https://amaanafoundation.org", NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_synthetic",
    NEXT_PUBLIC_DONATION_UPI_QR_URL: "https://amaanafoundation.org/media/qr.png",
  }), []);
});

test("AF-R005 blocks a public database URL in the process environment without echoing its value", () => {
  const result = spawnSync(process.execPath, [preflightScript], {
    encoding: "utf8", env: { PATH: process.env.PATH, NEXT_PUBLIC_DATABASE_URL: "synthetic-private-setting" },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /NEXT_PUBLIC_DATABASE_URL/);
  assert.doesNotMatch(result.stdout + result.stderr, /synthetic-private-setting/);
});

test("AF-R005 blocks public token-pepper dotenv names in production and development", async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), "amaana-public-pepper-"));
  try {
    for (const mode of ["production", "development"]) {
      await writeFile(path.join(workspace, `.env.${mode}.local`), "NEXT_PUBLIC_DONATION_TOKEN_PEPPER=synthetic-private-setting\n");
      const result = spawnSync(process.execPath, [preflightScript, ...(mode === "development" ? ["--development"] : [])], {
        cwd: workspace, encoding: "utf8", env: { PATH: process.env.PATH },
      });
      assert.equal(result.error, undefined);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /NEXT_PUBLIC_DONATION_TOKEN_PEPPER/);
      assert.doesNotMatch(result.stdout + result.stderr, /synthetic-private-setting/);
    }
  } finally { await rm(workspace, { recursive: true, force: true }); }
});

// Next 16.4.6 uses dotenv 16.3.1, whose assignment grammar accepts
// whitespace (including a BOM) and a colon followed by whitespace.
for (const [label, prefix, separator] of [
  ['UTF-8 BOM', '\uFEFF', '='],
  ['colon assignment', '', ': '],
  ['export with non-ASCII whitespace', 'export\u00a0', '='],
  ['line break before equals', '', '\n='],
  ['leading non-ASCII whitespace', '\u00a0', '='],
  ['ordinary assignment', '', '='],
]) {
  test(`AF-R005 rejects dotenv credential names with ${label}`, async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), 'amaana-public-env-grammar-'));
    try {
      for (const mode of ['production', 'development']) {
        await writeFile(path.join(workspace, `.env.${mode}.local`),
          `${prefix}NEXT_PUBLIC_DATABASE_URL${separator}synthetic-private-grammar-value\n`);
        const result = spawnSync(process.execPath, [preflightScript, ...(mode === 'development' ? ['--development'] : [])], {
          cwd: workspace, encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 5000,
        });
        assert.equal(result.error, undefined);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /NEXT_PUBLIC_DATABASE_URL/);
        assert.doesNotMatch(result.stdout + result.stderr, /synthetic-private-grammar-value/);
      }
    } finally { await rm(workspace, { recursive: true, force: true }); }
  });
}

test('AF-R005 permits public identifiers in dotenv assignment variants', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'amaana-public-env-grammar-'));
  try {
    await writeFile(path.join(workspace, '.env.production.local'),
      '\uFEFFNEXT_PUBLIC_APP_URL: https://example.invalid\nexport\u00a0NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_synthetic\n');
    const result = spawnSync(process.execPath, [preflightScript], {
      cwd: workspace, encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 5000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
  } finally { await rm(workspace, { recursive: true, force: true }); }
});
