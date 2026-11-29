import { readFile, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HUMAN_REVIEW_STATES = new Set([
  'PENDING_HUMAN_REVIEW',
  'REVIEWED_APPROVED',
  'REVIEWED_RESTRICTED',
  'BLOCKED',
]);
export const PROVENANCE_STATES = new Set(['DOCUMENTED', 'PARTIAL', 'UNKNOWN']);
export const CONSENT_STATES = new Set(['CONFIRMED', 'NOT_APPLICABLE', 'UNKNOWN', 'RESTRICTED']);

const forbiddenKeys = new Set([
  'driveId', 'beneficiaryName', 'patientName', 'documentUrl', 'privatePath',
  'consentDocument', 'identityNumber', 'bankAccount', 'medicalRecord',
]);

// Only these explicit diagnostics may reach the CLI. Native parser and I/O
// errors can contain unreviewed input values or paths.
class ReviewRegisterError extends Error {}

function assertState(value, allowed, label) {
  if (!allowed.has(value)) throw new ReviewRegisterError(`${label} has unsupported value.`);
}

function scanForbiddenKeys(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    if (forbiddenKeys.has(key)) {
      throw new ReviewRegisterError(`Review register contains forbidden sensitive-detail field ${key}`);
    }
    scanForbiddenKeys(nested);
  }
}

export async function listPublicMediaFiles(root) {
  let rootStat;
  try { rootStat = await lstat(root); }
  catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  if (rootStat.isSymbolicLink()) throw new ReviewRegisterError('Symlinked public media root is not reviewable');
  if (!rootStat.isDirectory()) throw new ReviewRegisterError('Public media root must be a directory');
  // lstat(root) follows an earlier symlinked path segment. Reject the
  // containing directory too, or an external "public" can pose as ours.
  if ((await lstat(path.dirname(root))).isSymbolicLink()) {
    throw new ReviewRegisterError('Symlinked public media parent is not reviewable');
  }

  const files = [];
  async function walk(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT' && directory === root) return;
      throw error;
    }

    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new ReviewRegisterError('Symlinked public media entry is not reviewable');
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) files.push(path.relative(root, absolute).split(path.sep).join('/'));
    }
  }
  await walk(root);
  return files.sort();
}

export function validatePublicMediaReviewRegister(register, assetPaths) {
  if (register?.version !== 1) throw new ReviewRegisterError('Public media review register must use version 1.');
  if (!Array.isArray(register.groups) || register.groups.length === 0) throw new ReviewRegisterError('Review register requires at least one coverage group.');
  if (!Array.isArray(register.overrides)) throw new ReviewRegisterError('Review register overrides must be an array.');
  scanForbiddenKeys(register);

  const groupIds = new Set();
  const groups = register.groups.map((group, index) => {
    if (!group.id || groupIds.has(group.id)) throw new ReviewRegisterError(`Coverage group ${index + 1} needs a unique id.`);
    groupIds.add(group.id);
    let matcher;
    try { matcher = new RegExp(group.pattern); } catch { throw new ReviewRegisterError(`Coverage group ${index + 1} has an invalid pattern.`); }
    assertState(group.humanReview, HUMAN_REVIEW_STATES, `Coverage group ${index + 1} humanReview`);
    assertState(group.provenance, PROVENANCE_STATES, `Coverage group ${index + 1} provenance`);
    assertState(group.consent, CONSENT_STATES, `Coverage group ${index + 1} consent`);
    return { ...group, matcher };
  });

  const assets = new Set(assetPaths);
  const overrideByPath = new Map();
  for (const [index, override] of register.overrides.entries()) {
    if (!override.path || overrideByPath.has(override.path)) throw new ReviewRegisterError(`Override ${index + 1} has a duplicate or empty path.`);
    if (!assets.has(override.path)) throw new ReviewRegisterError(`Override ${index + 1} points to missing public media path.`);
    assertState(override.humanReview, HUMAN_REVIEW_STATES, `Override ${index + 1} humanReview`);
    assertState(override.provenance, PROVENANCE_STATES, `Override ${index + 1} provenance`);
    assertState(override.consent, CONSENT_STATES, `Override ${index + 1} consent`);
    if (override.sensitiveContext !== undefined && typeof override.sensitiveContext !== 'boolean') {
      throw new ReviewRegisterError(`Override ${index + 1} sensitiveContext must be boolean when provided.`);
    }
    overrideByPath.set(override.path, override);
  }

  const resolved = [];
  for (const [index, assetPath] of assetPaths.entries()) {
    const matchingGroups = groups.filter(group => group.matcher.test(assetPath));
    if (matchingGroups.length !== 1) {
      throw new ReviewRegisterError(`Public media entry ${index + 1} must match exactly one review coverage group; matched ${matchingGroups.length || 'none'}.`);
    }
    const group = matchingGroups[0];
    const override = overrideByPath.get(assetPath);
    const decision = {
      path: assetPath,
      groupId: group.id,
      sensitiveContext: override?.sensitiveContext ?? Boolean(group.sensitiveContext),
      humanReview: override?.humanReview ?? group.humanReview,
      provenance: override?.provenance ?? group.provenance,
      consent: override?.consent ?? group.consent,
      reviewedAt: override?.reviewedAt ?? group.reviewedAt ?? null,
      reviewedBy: override?.reviewedBy ?? group.reviewedBy ?? null,
      provenanceReference: override?.provenanceReference ?? group.provenanceReference ?? null,
    };

    if (decision.humanReview === 'REVIEWED_APPROVED') {
      if (!decision.reviewedAt || !decision.reviewedBy) throw new ReviewRegisterError(`Public media entry ${index + 1} claims REVIEWED_APPROVED without reviewer and review date.`);
      if (decision.provenance !== 'DOCUMENTED') throw new ReviewRegisterError(`Public media entry ${index + 1} cannot be REVIEWED_APPROVED without documented provenance.`);
      if (!['CONFIRMED', 'NOT_APPLICABLE'].includes(decision.consent)) throw new ReviewRegisterError(`Public media entry ${index + 1} cannot be REVIEWED_APPROVED with consent=${decision.consent}.`);
      if (decision.sensitiveContext && decision.consent !== 'CONFIRMED') throw new ReviewRegisterError(`Public media entry ${index + 1} is sensitive-context media and requires confirmed consent for REVIEWED_APPROVED status.`);
    }
    resolved.push(decision);
  }

  return resolved;
}

export function publicMediaReviewSummary(resolved) {
  const count = value => resolved.filter(item => item.humanReview === value).length;
  return {
    total: resolved.length,
    approved: count('REVIEWED_APPROVED'),
    restricted: count('REVIEWED_RESTRICTED'),
    pending: count('PENDING_HUMAN_REVIEW'),
    blocked: count('BLOCKED'),
    documentedProvenance: resolved.filter(item => item.provenance === 'DOCUMENTED').length,
    unknownConsent: resolved.filter(item => item.consent === 'UNKNOWN').length,
    sensitiveContext: resolved.filter(item => item.sensitiveContext).length,
  };
}

export async function loadAndValidatePublicMediaReviewRegister({ root = 'public/media', registerPath = 'docs/public-media-review-register.json' } = {}) {
  const [raw, assetPaths] = await Promise.all([
    readFile(registerPath, 'utf8'),
    listPublicMediaFiles(root),
  ]);
  const register = JSON.parse(raw);
  return validatePublicMediaReviewRegister(register, assetPaths);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const readiness = process.argv.includes('--readiness');
  loadAndValidatePublicMediaReviewRegister().then(resolved => {
    const summary = publicMediaReviewSummary(resolved);
    console.log(`Public media review coverage: ${summary.total} assets represented exactly once.`);
    console.log(`Human review: ${summary.approved} approved, ${summary.restricted} restricted, ${summary.pending} pending, ${summary.blocked} blocked.`);
    console.log(`Governance metadata: ${summary.documentedProvenance} with documented provenance; ${summary.unknownConsent} with consent still unknown; ${summary.sensitiveContext} default to sensitive-context review.`);
    console.log('Automated register coverage is not human privacy/consent approval.');
    if (readiness && (summary.pending || summary.blocked || summary.restricted)) {
      throw new ReviewRegisterError(`Launch media review is not complete: ${summary.pending} pending, ${summary.restricted} restricted, ${summary.blocked} blocked.`);
    }
  }).catch(error => {
    console.error(error instanceof ReviewRegisterError ? error.message : 'Unable to read or validate public media review register.');
    process.exitCode = 1;
  });
}
