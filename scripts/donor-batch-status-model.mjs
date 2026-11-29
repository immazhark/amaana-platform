// AF-BATCH-TRACK: offline synthetic state model. Not authentication, a real
// token issuer, a public endpoint or evidence of delivery to a beneficiary.
const UNAVAILABLE = Object.freeze({ outcome: 'unavailable' });
const MAX_SYNTHETIC_LIFETIME_MS = 86_400_000; // Test bound, not approved policy.
const STAGES = new Set(['allocated', 'distribution-reviewed', 'closed']);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const token = value => typeof value === 'string' && /^synthetic-token-[a-z0-9]{1,32}$/.test(value);
const receipt = value => typeof value === 'string' && /^synthetic-receipt-[a-z0-9]{1,32}$/.test(value);
const batchId = value => typeof value === 'string' && /^synthetic-batch-[a-z0-9]{1,32}$/.test(value);

function exact(value, keys) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value');
    });
}

export function evaluateSyntheticBatchStatus(input) {
  if (!exact(input, ['request', 'grant', 'batch', 'now'])) return UNAVAILABLE;
  const { request, grant, batch, now } = input;
  if (!integer(now) || !exact(request, ['token', 'receipt']) || !token(request.token) || !receipt(request.receipt) ||
      !exact(grant, ['token', 'receipt', 'batch', 'revision', 'issuedAt', 'expiresAt', 'state']) ||
      !token(grant.token) || !receipt(grant.receipt) || !batchId(grant.batch) || !integer(grant.revision) ||
      !integer(grant.issuedAt) || !integer(grant.expiresAt) || grant.state !== 'active' ||
      grant.expiresAt <= grant.issuedAt || grant.expiresAt - grant.issuedAt > MAX_SYNTHETIC_LIFETIME_MS ||
      now < grant.issuedAt || now >= grant.expiresAt ||
      request.token !== grant.token || request.receipt !== grant.receipt ||
      !exact(batch, ['id', 'revision', 'approval', 'approvedAt', 'stage']) || !batchId(batch.id) ||
      !integer(batch.revision) || batch.id !== grant.batch || batch.revision !== grant.revision ||
      batch.approval !== 'reviewed' || !integer(batch.approvedAt) || batch.approvedAt > now ||
      !STAGES.has(batch.stage)) return UNAVAILABLE;
  return Object.freeze({ outcome: 'synthetic-status', stage: batch.stage, publicLookupAllowed: false });
}
