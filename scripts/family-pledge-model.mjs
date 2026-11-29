// AF-FAMILY-JAR: offline synthetic pledge planning only. Never an authorization
// for payment, collection, group membership, messaging, or a live donor report.
// Exact group totals are only a synthetic review model. Real reporting needs
// separately approved consent, disclosure/differencing and retention controls.
const UNAVAILABLE = Object.freeze({ outcome: 'unavailable' });
const MAX_MEMBERS = 100;
const MIN_REPORT_MEMBERS = 5; // Synthetic test threshold, not privacy approval.
const CONSENT = new Set(['pending', 'granted', 'withdrawn']);
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const positive = value => nonnegative(value) && value > 0;
const groupId = value => typeof value === 'string' && /^synthetic-family-[a-z0-9]{1,32}$/.test(value);
const memberId = value => typeof value === 'string' && /^synthetic-member-[a-z0-9]{1,32}$/.test(value);
function dataField(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value');
}
function exact(value, keys) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => dataField(value, key));
}
function memberArray(value) {
  return Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype &&
    value.length >= 1 && value.length <= MAX_MEMBERS && Reflect.ownKeys(value).length === value.length + 1 &&
    Array.from({ length: value.length }, (_, index) => index).every(index => dataField(value, index));
}
/** A complete synthetic group snapshot. Each member's consent is bound to this
 * group and revision. The caller-supplied request is not authenticated. O(n). */
export function evaluateFamilyPledge(plan, request) {
  if (!exact(plan, ['group', 'revision', 'state', 'members']) || !groupId(plan.group) ||
      !positive(plan.revision) || plan.state !== 'planning' || !memberArray(plan.members) ||
      !exact(request, ['group', 'revision', 'member', 'now']) || request.group !== plan.group ||
      request.revision !== plan.revision || !memberId(request.member) || !nonnegative(request.now)) return UNAVAILABLE;
  const seen = new Set();
  let ownPledgePaise = null;
  let unanimous = true;
  let plannedPaise = 0;
  for (const member of plan.members) {
    if (!exact(member, ['id', 'group', 'revision', 'consent', 'expiresAt', 'pledgePaise']) ||
        !memberId(member.id) || seen.has(member.id) || member.group !== plan.group ||
        !positive(member.revision) || !CONSENT.has(member.consent) || !nonnegative(member.expiresAt) ||
        !nonnegative(member.pledgePaise)) return UNAVAILABLE;
    seen.add(member.id);
    const current = member.revision === plan.revision && member.consent === 'granted' && request.now < member.expiresAt;
    if (!current) unanimous = false;
    if (member.id === request.member && current) ownPledgePaise = member.pledgePaise;
    if (member.pledgePaise > Number.MAX_SAFE_INTEGER - plannedPaise) return UNAVAILABLE;
    plannedPaise += member.pledgePaise;
  }
  if (ownPledgePaise === null) return UNAVAILABLE;
  const report = unanimous && seen.size >= MIN_REPORT_MEMBERS ? Object.freeze({ plannedPaise, participants: seen.size }) : null;
  return Object.freeze({ outcome: 'synthetic-plan', ownPledgePaise, report, collectionAllowed: false });
}
