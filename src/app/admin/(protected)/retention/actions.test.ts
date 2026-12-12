import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  findUniqueOrThrow: vi.fn(),
  findFirstAudit: vi.fn(),
  findManyAudit: vi.fn(),
  createAudit: vi.fn(),
  deleteDocumentRecord: vi.fn(),
  updateManyDocument: vi.fn(),
  updateDocument: vi.fn(),
  transaction: vi.fn(),
  inTransaction: false,
  callsInTransaction: [] as string[],
  serializableTransaction: vi.fn(),
  deletePrivateDocumentObject: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/storage", () => ({ deletePrivateDocumentObject: mocks.deletePrivateDocumentObject }));
vi.mock("@/lib/prisma-transaction", () => ({
  withSerializableTransactionRetry: mocks.serializableTransaction,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    assistanceDocument: {
      findUniqueOrThrow: mocks.findUniqueOrThrow,
      delete: mocks.deleteDocumentRecord,
      updateMany: mocks.updateManyDocument,
    },
    auditEvent: {
      findFirst: mocks.findFirstAudit,
      findMany: mocks.findManyAudit,
      create: mocks.createAudit,
    },
    $transaction: mocks.transaction,
  },
}));

import { reviewDocumentRetention } from "./actions";

function deletionForm(confirm = "DELETE") {
  const form = new FormData();
  form.set("documentId", "doc_123");
  form.set("decision", "DELETE");
  form.set("deleteConfirmation", confirm);
  form.set("reason", "Operational purpose completed and no hold remains.");
  return form;
}

describe("private document retention deletion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ id: "user_123" });
    mocks.findFirstAudit.mockResolvedValue(null);
    mocks.findManyAudit.mockResolvedValue([]);
    mocks.updateManyDocument.mockResolvedValue({ count: 1 });
    mocks.findUniqueOrThrow.mockResolvedValue({
      id: "doc_123",
      assistanceRequestId: "request_123",
      objectKey: "assistance/request_123/123e4567-e89b-12d3-a456-426614174000.pdf",
      originalName: "evidence.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
      updatedAt: new Date("2026-09-23T00:00:00.000Z"),
      assistanceRequest: {
        referenceNumber: "AFR-123",
        status: "CLOSED",
        appeal: null,
      },
    });
    mocks.createAudit.mockResolvedValue({ id: "audit_123" });
    mocks.deletePrivateDocumentObject.mockResolvedValue(undefined);
    mocks.deleteDocumentRecord.mockResolvedValue({ id: "doc_123" });
    mocks.transaction.mockResolvedValue([]);
    mocks.updateDocument.mockResolvedValue({ id: "doc_123" });
    mocks.callsInTransaction = [];
    const track = (name: string, fn: (...args: never[]) => unknown) => (...args: never[]) => {
      if (mocks.inTransaction) mocks.callsInTransaction.push(name);
      return fn(...args);
    };
    mocks.serializableTransaction.mockImplementation(async callback => {
      mocks.inTransaction = true;
      try {
        return await callback({
          assistanceDocument: {
            findUniqueOrThrow: track("findDocument", mocks.findUniqueOrThrow),
            update: track("updateDocument", mocks.updateDocument),
            updateMany: track("claimDocument", mocks.updateManyDocument),
          },
          auditEvent: { findFirst: track("findAudit", mocks.findFirstAudit), findMany: track("findClaims", mocks.findManyAudit), create: track("createAudit", mocks.createAudit) },
        });
      } finally { mocks.inTransaction = false; }
    });
  });

  it.each([
    "2027-02-30",
    "2027-13-01",
    "2027-2-03",
  ])("rejects impossible or noncanonical review date %s before reading private evidence", async reviewAfter => {
    const form = new FormData();
    form.set("documentId", "doc_123");
    form.set("decision", "RETAIN");
    form.set("reason", "Synthetic scheduled retention review");
    form.set("reviewAfter", reviewAfter);

    await expect(reviewDocumentRetention(form)).rejects.toThrow("Invalid review date");
    expect(mocks.requirePermission).toHaveBeenCalledWith("assistance.approve");
    expect(mocks.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  it("accepts a real leap-day retention review without changing its calendar day", async () => {
    const form = new FormData();
    form.set("documentId", "doc_123");
    form.set("decision", "RETAIN");
    form.set("reason", "Synthetic future review");
    form.set("reviewAfter", "2028-02-29");
    await reviewDocumentRetention(form);
    expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "assistance.document_retention_reviewed",
        metadata: expect.objectContaining({
          reviewAfter: "2028-02-29T00:00:00.000Z",
        }),
      }),
    }));
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  it.each(["RETAIN", "PLACE_HOLD", "RELEASE_HOLD", "DELETE", "INVALID_DECISION"])(
    "denies %s before loading or changing any private evidence",
    async decision => {
      const form = new FormData();
      form.set("documentId", "doc_123");
      form.set("decision", decision);
      form.set("reason", "Synthetic reviewer request");
      if (decision === "DELETE") form.set("deleteConfirmation", "DELETE");
      mocks.requirePermission.mockRejectedValueOnce(new Error("Permission denied"));

      await expect(reviewDocumentRetention(form)).rejects.toThrow("Permission denied");

      expect(mocks.requirePermission).toHaveBeenCalledExactlyOnceWith("assistance.approve");
      expect(mocks.findUniqueOrThrow).not.toHaveBeenCalled();
      expect(mocks.findFirstAudit).not.toHaveBeenCalled();
      expect(mocks.createAudit).not.toHaveBeenCalled();
      expect(mocks.updateManyDocument).not.toHaveBeenCalled();
      expect(mocks.serializableTransaction).not.toHaveBeenCalled();
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.deleteDocumentRecord).not.toHaveBeenCalled();
      expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    },
  );

  it.each([
    { caseName: "missing document ID", field: "documentId", replacement: "" },
    { caseName: "invalid DELETE confirmation", field: "deleteConfirmation", replacement: "delete" },
  ])("does not disclose $caseName validation to unauthorized callers", async ({ field, replacement }) => {
    const form = deletionForm();
    form.set(field, replacement);
    mocks.requirePermission.mockRejectedValueOnce(new Error("Unauthorised"));

    await expect(reviewDocumentRetention(form)).rejects.toThrow("Unauthorised");

    expect(mocks.requirePermission).toHaveBeenCalledExactlyOnceWith("assistance.approve");
    expect(mocks.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(mocks.findFirstAudit).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
    expect(mocks.updateManyDocument).not.toHaveBeenCalled();
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects a stale hold decision without writing contradictory audit history", async () => {
    const form = new FormData();
    form.set("documentId", "doc_123");
    form.set("decision", "PLACE_HOLD");
    form.set("reason", "Safeguarding review is active.");
    form.set("expectedHoldAction", "");
    form.set("expectedHoldCreatedAt", "");

    mocks.findFirstAudit
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        action: "assistance.document_legal_hold_placed",
        createdAt: new Date("2026-09-23T04:00:00.000Z"),
      });

    await expect(reviewDocumentRetention(form)).rejects.toThrow(/hold state changed while you were reviewing/i);
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("records a hold only when the reviewed hold version is still current", async () => {
    const createdAt = new Date("2026-09-23T04:00:00.000Z");
    const form = new FormData();
    form.set("documentId", "doc_123");
    form.set("decision", "RELEASE_HOLD");
    form.set("reason", "Safeguarding review is complete.");
    form.set("expectedHoldAction", "assistance.document_legal_hold_placed");
    form.set("expectedHoldCreatedAt", createdAt.toISOString());

    mocks.findFirstAudit.mockImplementation(async ({ where }: { where: { action: unknown } }) =>
      where.action === "assistance.document_deletion_started" ? null : {
        action: "assistance.document_legal_hold_placed",
        createdAt,
      });

    await reviewDocumentRetention(form);

    expect(mocks.serializableTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "assistance.document_legal_hold_released",
        entityId: "request_123",
        metadata: expect.objectContaining({ documentId: "doc_123" }),
      }),
    }));
  });

  it("requires exact destructive confirmation before loading the document", async () => {
    await expect(reviewDocumentRetention(deletionForm("delete"))).rejects.toThrow(/Type DELETE/);
    expect(mocks.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  it("records destructive intent before deleting storage and then removes the database record", async () => {
    await reviewDocumentRetention(deletionForm());

    expect(mocks.requirePermission).toHaveBeenCalledWith("assistance.approve");
    expect(mocks.updateManyDocument).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "doc_123", objectKey: expect.any(String), updatedAt: expect.any(Date) }),
      data: expect.objectContaining({ updatedAt: expect.any(Date) }),
    }));
    expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "assistance.document_deletion_started",
        entityId: "request_123",
        actorId: "user_123",
      }),
    }));
    expect(mocks.deletePrivateDocumentObject).toHaveBeenCalledWith(
      "assistance/request_123/123e4567-e89b-12d3-a456-426614174000.pdf",
      "request_123",
    );
    const auditOrder = mocks.createAudit.mock.invocationCallOrder[0];
    const deleteObjectOrder = mocks.deletePrivateDocumentObject.mock.invocationCallOrder[0];
    const transactionOrder = mocks.transaction.mock.invocationCallOrder[0];
    if (auditOrder === undefined || deleteObjectOrder === undefined || transactionOrder === undefined) {
      throw new Error("Expected retention deletion call ordering.");
    }
    expect(auditOrder).toBeLessThan(deleteObjectOrder);
    expect(deleteObjectOrder).toBeLessThan(transactionOrder);
    expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: "assistance.document_deleted",
        entityId: "request_123",
      }),
    }));
    for (const [arg] of mocks.createAudit.mock.calls) {
      if (arg?.data?.action === "assistance.document_deletion_started" || arg?.data?.action === "assistance.document_deleted") {
        expect(arg.data.metadata).toEqual({
          documentId: "doc_123",
          reason: "Operational purpose completed and no hold remains.",
        });
        expect(arg.data.metadata).not.toHaveProperty("originalName");
        expect(arg.data.metadata).not.toHaveProperty("objectKey");
        expect(arg.data.metadata).not.toHaveProperty("requestReference");
        expect(arg.data.metadata).not.toHaveProperty("mimeType");
        expect(arg.data.metadata).not.toHaveProperty("sizeBytes");
      }
    }
  });

  it("revalidates a newly placed hold immediately before storage deletion", async () => {
    mocks.findFirstAudit
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ action: "assistance.document_legal_hold_placed" });

    await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/placed under hold while you were reviewing/i);
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("revalidates terminal workflow state immediately before storage deletion", async () => {
    mocks.findUniqueOrThrow
      .mockResolvedValueOnce({
        id: "doc_123",
        assistanceRequestId: "request_123",
        objectKey: "assistance/request_123/123e4567-e89b-12d3-a456-426614174000.pdf",
        originalName: "evidence.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        updatedAt: new Date("2026-09-23T00:00:00.000Z"),
        assistanceRequest: { referenceNumber: "AFR-123", status: "CLOSED", appeal: null },
      })
      .mockResolvedValueOnce({
        assistanceRequestId: "request_123",
        objectKey: "assistance/request_123/123e4567-e89b-12d3-a456-426614174000.pdf",
        updatedAt: new Date("2026-09-23T00:00:00.000Z"),
        assistanceRequest: { status: "UNDER_VERIFICATION", appeal: { status: "PUBLISHED" } },
      });

    await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/changed while you were reviewing/i);
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
    expect(mocks.createAudit).not.toHaveBeenCalled();
  });

  it("blocks deletion while the request and linked appeal are still active", async () => {
    mocks.findUniqueOrThrow.mockResolvedValue({
      id: "doc_123",
      assistanceRequestId: "request_123",
      objectKey: "assistance/request_123/123e4567-e89b-12d3-a456-426614174000.pdf",
      originalName: "evidence.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
      updatedAt: new Date("2026-09-23T00:00:00.000Z"),
      assistanceRequest: {
        referenceNumber: "AFR-123",
        status: "UNDER_VERIFICATION",
        appeal: { status: "PUBLISHED" },
      },
    });

    await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/only be deleted after/i);
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("blocks deletion while an active hold exists", async () => {
    mocks.findFirstAudit.mockResolvedValue({ action: "assistance.document_legal_hold_placed" });
    await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/Release the legal/);
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  describe("shared hold/deletion claim boundary (#523)", () => {
    const deletionMarker = "assistance.document_deletion_started";
    function holdForm(decision = "PLACE_HOLD") {
      const form = new FormData();
      form.set("documentId", "doc_123");
      form.set("decision", decision);
      form.set("reason", "Safeguarding review is active.");
      form.set("expectedHoldAction", "");
      form.set("expectedHoldCreatedAt", "");
      return form;
    }

    it.each(["PLACE_HOLD", "RETAIN"])("refuses %s after a committed deletion claim without recording an effective decision", async decision => {
      mocks.findFirstAudit.mockImplementation(async ({ where }: { where: { action: unknown } }) =>
        where.action === deletionMarker ? { id: "audit_started" } : null);

      await expect(reviewDocumentRetention(holdForm(decision))).rejects.toThrow(/deletion of this evidence has already started/i);
      expect(mocks.createAudit).not.toHaveBeenCalled();
      expect(mocks.updateDocument).not.toHaveBeenCalled();
    });

    it("claims the document row inside the hold transaction so a concurrent deletion claim conflicts", async () => {
      await reviewDocumentRetention(holdForm());

      expect(mocks.updateDocument).toHaveBeenCalledWith({ where: { id: "doc_123" }, data: { updatedAt: expect.any(Date) } });
      expect(mocks.callsInTransaction).toEqual(expect.arrayContaining(["updateDocument", "createAudit"]));
      expect(mocks.findFirstAudit).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ action: deletionMarker, metadata: { path: ["documentId"], equals: "doc_123" } }),
      }));
    });

    it("re-reads the hold, claims the row and records intent in one serializable transaction before storage", async () => {
      await reviewDocumentRetention(deletionForm());

      expect(mocks.serializableTransaction).toHaveBeenCalledTimes(1);
      expect(mocks.callsInTransaction).toEqual(["findDocument", "findAudit", "findClaims", "claimDocument", "createAudit"]);
      const claimOrder = mocks.serializableTransaction.mock.invocationCallOrder[0]!;
      expect(claimOrder).toBeLessThan(mocks.deletePrivateDocumentObject.mock.invocationCallOrder[0]!);
    });

    it("refuses a prior committed claim when no matching recovery event exists", async () => {
      mocks.findManyAudit.mockResolvedValue([
        { id: "pending", action: deletionMarker, metadata: { documentId: "doc_123" } },
        { id: "other-marker", action: "assistance.document_deletion_retryable", metadata: { claimId: "other" } },
      ]);
      await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/already in progress or its outcome is uncertain/i);
      expect(mocks.updateManyDocument).not.toHaveBeenCalled();
      expect(mocks.createAudit).not.toHaveBeenCalled();
      expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
    });

    it("records recovery for the exact failed attempt before permitting another claim", async () => {
      mocks.findManyAudit
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { id: "audit_123", action: deletionMarker, metadata: { documentId: "doc_123" } },
          { id: "recovery", action: "assistance.document_deletion_retryable", metadata: { documentId: "doc_123", claimId: "audit_123" } },
        ]);
      mocks.deletePrivateDocumentObject.mockRejectedValueOnce(new Error("synthetic storage outage"));
      await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow("synthetic storage outage");
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          action: "assistance.document_deletion_retryable",
          entityId: "request_123",
          metadata: { documentId: "doc_123", claimId: "audit_123" },
        }),
      }));

      await reviewDocumentRetention(deletionForm());
      expect(mocks.deletePrivateDocumentObject).toHaveBeenCalledTimes(2);
      expect(mocks.transaction).toHaveBeenCalledTimes(1);
    });

    it("fails closed when the recovery event cannot be recorded", async () => {
      mocks.findManyAudit
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: "audit_123", action: deletionMarker, metadata: { documentId: "doc_123" } }]);
      mocks.createAudit.mockResolvedValueOnce({ id: "audit_123" }).mockRejectedValueOnce(new Error("synthetic recovery write failure"));
      mocks.deletePrivateDocumentObject.mockRejectedValueOnce(new Error("synthetic storage outage"));
      await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/outcome could not be confirmed/i);
      await expect(reviewDocumentRetention(deletionForm())).rejects.toThrow(/already in progress or its outcome is uncertain/i);
      expect(mocks.deletePrivateDocumentObject).toHaveBeenCalledTimes(1);
      expect(mocks.transaction).not.toHaveBeenCalled();
    });
  });
});
