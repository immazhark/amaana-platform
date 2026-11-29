import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prisma } from "./prisma";
import { assistanceQueueLensWhere } from "./assistance-queue-lens";

describe.skipIf(process.env.AMAANA_DATABASE_TESTS !== "true")("assistance queue focus PostgreSQL predicates", () => {
  it("selects existing declarations and evidence independently, without mutating the request", async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/amaana") throw new Error("Queue focus DB test requires isolated loopback amaana database");
    const tag = "synthetic-focus-" + randomUUID();
    const rollback = new Error("Rollback queue focus fixtures");
    try {
      await prisma.$transaction(async tx => {
        const values = [null, "UNRECOGNIZED", "HYDERABAD_SERVICE_AREA", "OUTSIDE_SERVICE_AREA"] as const;
        const rows = [];
        for (const [index, beneficiaryResidence] of values.entries()) {
          rows.push(await tx.assistanceRequest.create({
            data: { referenceNumber: tag + "-" + index, applicantName: "Synthetic Applicant", phone: "9999999999", city: "Synthetic City", category: "MEDICAL", description: "Synthetic queue focus test.", consentGivenAt: new Date(), trackingTokenHash: tag, beneficiaryResidence },
            select: { id: true },
          }));
        }
        await tx.assistanceDocument.create({ data: { assistanceRequestId: rows[2]!.id, objectKey: tag + "-document", originalName: "synthetic.pdf", mimeType: "application/pdf", sizeBytes: 10 } });
        await tx.assistanceVerification.create({ data: { assistanceRequestId: rows[3]!.id } });
        const ids = rows.map(row => row.id);
        const matching = async (lens: string) => new Set((await tx.assistanceRequest.findMany({ where: { id: { in: ids }, ...assistanceQueueLensWhere(lens) }, select: { id: true } })).map(row => row.id));
        expect(await matching("residence-unrecorded")).toEqual(new Set([ids[0], ids[1]]));
        expect(await matching("residence-within")).toEqual(new Set([ids[2]]));
        expect(await matching("residence-outside")).toEqual(new Set([ids[3]]));
        expect(await matching("no-documents")).toEqual(new Set([ids[0], ids[1], ids[3]]));
        expect(await matching("no-verification")).toEqual(new Set([ids[0], ids[1], ids[2]]));
        expect(await matching("invalid")).toEqual(new Set(ids));
        throw rollback;
      });
      throw new Error("Queue focus fixtures did not roll back");
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });
});
