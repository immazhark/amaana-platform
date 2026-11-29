// AF-R090: offline synthetic planning only. No real Qurbani unit, price,
// religious ruling, capacity reservation, publication or checkout authority.
const VERSION = 'SYNTHETIC_QURBANI_TIER_PLAN_V1';
const STATES = new Set(['verified', 'pending', 'released']);
const MAX_TIERS = 26;
const MAX_ALLOCATIONS = 100_000;

function dataField(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value');
}
function exact(value, keys) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => dataField(value, key));
}
function array(value, min, max) {
  return Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype &&
    value.length >= min && value.length <= max && Reflect.ownKeys(value).length === value.length + 1 &&
    Array.from({ length: value.length }, (_, index) => index).every(index => dataField(value, index));
}
function positive(value) { return Number.isSafeInteger(value) && value > 0; }
function checked(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Unsafe synthetic total');
  return value;
}

export function evaluateSyntheticQurbaniPlan(input) {
  if (!exact(input, ['version', 'capacity', 'tiers', 'allocations']) || input.version !== VERSION ||
      !positive(input.capacity) || !array(input.tiers, 1, MAX_TIERS) || !array(input.allocations, 0, MAX_ALLOCATIONS)) {
    throw new Error('Invalid synthetic Qurbani plan');
  }
  const tiers = new Map();
  for (const tier of input.tiers) {
    if (!exact(tier, ['code', 'capacityUnits', 'pricePaise']) || typeof tier.code !== 'string' ||
        !/^SYNTHETIC_[A-Z]$/.test(tier.code) || tiers.has(tier.code) ||
        !positive(tier.capacityUnits) || !positive(tier.pricePaise)) throw new Error('Invalid synthetic tier');
    tiers.set(tier.code, tier);
  }
  const seen = new Set();
  let verifiedUnits = 0, pendingUnits = 0, verifiedPaise = 0, pendingPaise = 0;
  for (const row of input.allocations) {
    if (!exact(row, ['ref', 'tier', 'quantity', 'state']) || typeof row.ref !== 'string' ||
        !/^synthetic-[1-9]\d{0,8}$/.test(row.ref) || seen.has(row.ref) || !tiers.has(row.tier) ||
        !positive(row.quantity) || !STATES.has(row.state)) throw new Error('Invalid synthetic allocation');
    seen.add(row.ref);
    const tier = tiers.get(row.tier);
    const units = checked(tier.capacityUnits * row.quantity);
    const paise = checked(tier.pricePaise * row.quantity);
    if (row.state === 'released') continue;
    if (row.state === 'verified') {
      verifiedUnits = checked(verifiedUnits + units);
      verifiedPaise = checked(verifiedPaise + paise);
    } else {
      pendingUnits = checked(pendingUnits + units);
      pendingPaise = checked(pendingPaise + paise);
    }
    if (verifiedUnits > input.capacity || pendingUnits > input.capacity - verifiedUnits) throw new Error('Shared synthetic capacity exceeded');
  }
  return Object.freeze({ status: 'SYNTHETIC_NOT_PUBLIC', checkoutAllowed: false, capacity: input.capacity,
    verifiedUnits, pendingUnits, remainingUnits: input.capacity - verifiedUnits - pendingUnits, verifiedPaise, pendingPaise });
}
