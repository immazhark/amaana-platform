import { describe, expect, it } from "vitest";
import { nextStage } from "@/lib/distribution-batch";

describe("distribution batch stages", () => {
  it("moves one stage forward and stops at CLOSED", () => {
    expect(nextStage("ALLOCATED")).toBe("DISTRIBUTION_REVIEWED");
    expect(nextStage("DISTRIBUTION_REVIEWED")).toBe("CLOSED");
    expect(nextStage("CLOSED")).toBeNull();
  });
});
