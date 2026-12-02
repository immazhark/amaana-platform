import { AssistanceStatus, NotificationStatus, type Prisma } from "@prisma/client";

/**
 * Counts-only dry run of the PROPOSED retention defaults in docs/PERSONAL_DATA_INVENTORY.md (AF-CONSENT step 2).
 * The periods are proposals for a trustee resolution, not adopted policy, and not legal advice. Nothing here deletes,
 * anonymises or changes a row; it only counts how many records would fall past each proposed period, so trustees can see
 * the effect before deciding. Legal holds and any statutory duty always override a period once one is adopted.
 */
export const PROPOSED_RETENTION = [
  { key: "rejected-requests", label: "Rejected assistance requests", months: 12, rule: "1 year after the decision, then delete personal details and keep anonymous counts" },
  { key: "closed-requests", label: "Closed assistance requests", months: 36, rule: "3 years after closure" },
  { key: "notifications", label: "Sent, failed or cancelled emails", months: 12, rule: "1 year after creation" },
] as const;

export type RetentionDryRunKey = typeof PROPOSED_RETENTION[number]["key"];
export type RetentionDryRunRow = { key: RetentionDryRunKey; label: string; rule: string; months: number; cutoff: string; count: number };

/** The instant `months` calendar months before `now`, clamped to the end of a shorter month. */
export function retentionCutoff(now: Date, months: number): Date {
  const cutoff = new Date(now.getTime());
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0)).getUTCDate();
  cutoff.setUTCDate(Math.min(day, lastDay));
  return cutoff;
}

type Client = {
  assistanceRequest: Pick<Prisma.TransactionClient["assistanceRequest"], "count">;
  notification: Pick<Prisma.TransactionClient["notification"], "count">;
};

export async function loadRetentionDryRun(client: Client, now: Date): Promise<RetentionDryRunRow[]> {
  const cutoffs = Object.fromEntries(PROPOSED_RETENTION.map(rule => [rule.key, retentionCutoff(now, rule.months)])) as Record<RetentionDryRunKey, Date>;
  const [rejected, closed, notifications] = await Promise.all([
    client.assistanceRequest.count({ where: { status: AssistanceStatus.REJECTED, updatedAt: { lt: cutoffs["rejected-requests"] } } }),
    client.assistanceRequest.count({ where: { status: AssistanceStatus.CLOSED, updatedAt: { lt: cutoffs["closed-requests"] } } }),
    client.notification.count({ where: { status: { in: [NotificationStatus.SENT, NotificationStatus.FAILED, NotificationStatus.CANCELLED] }, createdAt: { lt: cutoffs.notifications } } }),
  ]);
  const counts: Record<RetentionDryRunKey, number> = { "rejected-requests": rejected, "closed-requests": closed, notifications };
  return PROPOSED_RETENTION.map(rule => ({ ...rule, cutoff: cutoffs[rule.key].toISOString().slice(0, 10), count: counts[rule.key] }));
}
