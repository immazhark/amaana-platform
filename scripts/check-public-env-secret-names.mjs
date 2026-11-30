import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const credentialMarker = /(?:^|_)(?:SECRET|PASSWORD|PRIVATE_KEY|ACCESS_KEY|API_TOKEN|AUTH_TOKEN|PEPPER|CREDENTIALS?)(?:_|$)/;
// Database connection settings can contain credentials without a secret-name marker.
const databaseConnectionMarker = /(?:^|_)(?:DATABASE_URL|DATABASE_DSN|POSTGRES(?:QL)?_URL)(?:_|$)/;
// Reject common compact spellings too. The reserved NEXT_PUBLIC_RAZORPAY_KEY_ID
// is a public identifier; do not block all variables containing "KEY".
const compactCredentialMarker = /(?:^|_)(?:SECRETKEY|APIKEY|ACCESSTOKEN|AUTHTOKEN|PRIVATEKEY|ACCESSKEY)(?:_|$)/;
// Also reject suffix-concatenated credentials such as WEBHOOKSECRET and
// ADMINPASSWORD. Do not reject benign public KEY_ID identifiers.
const compactCredentialSuffix = /(?:SECRET|PASSWORD|PRIVATEKEY|ACCESSKEY|APIKEY|AUTHTOKEN|ACCESSTOKEN|APITOKEN)$/;
const storageMarker = /(?:^|_)(?:S3|R2|AWS|MEDIA|STORAGE)(?:_|$)/;
const keyMarker = /(?:^|_)(?:KEY|TOKEN)(?:_|$)/;

export function rejectPublicCredentialNames(env, declaredNames = []) {
  return [...new Set([...Object.keys(env), ...declaredNames])]
    .filter((name) => {
      if (!/^NEXT_PUBLIC_[A-Za-z0-9_]+$/.test(name)) return false;
      const suffix = name.slice("NEXT_PUBLIC_".length).toUpperCase();
      return credentialMarker.test(suffix) || databaseConnectionMarker.test(suffix) ||
        compactCredentialMarker.test(suffix) ||
        compactCredentialSuffix.test(suffix) ||
        (storageMarker.test(suffix) && keyMarker.test(suffix));
    })
    .sort()
    .map((name) => `${name} must not expose credential settings through NEXT_PUBLIC_.`);
}

async function declaredPublicNames(directory, mode) {
  const names = [];
  for (const name of [`.env.${mode}.local`, ".env.local", `.env.${mode}`, ".env"]) {
    let content;
    try {
      content = await readFile(path.join(directory, name), "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
    // Match assignment whitespace and colon syntax accepted by Next's dotenv loader.
    // Keep this a conservative name-only scan; never expand or log values.
    for (const match of content.matchAll(/^[^\S\r\n]*(?:export\s+)?(NEXT_PUBLIC_[A-Za-z0-9_]+)(?:\s*=|:\s+)/gm)) {
      names.push(match[1]);
    }
  }
  return names;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv.includes("--development") ? "development" : "production";
  const names = await declaredPublicNames(process.cwd(), mode);
  const problems = rejectPublicCredentialNames(process.env, names);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exitCode = 1;
  }
}
