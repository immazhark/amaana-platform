export const BATCH_STAGES = ["ALLOCATED", "DISTRIBUTION_REVIEWED", "CLOSED"] as const;
export type BatchStage = (typeof BATCH_STAGES)[number];
export const BATCH_STAGE_LABEL: Record<BatchStage, string> = {
  ALLOCATED: "Allocated to the next distribution",
  DISTRIBUTION_REVIEWED: "Distribution reviewed by the trustees",
  CLOSED: "Closed",
};
