import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  assistanceSafeParse: vi.fn(),
  enforceAssistanceRateLimit: vi.fn(),
  readBodyBytesWithLimit: vi.fn(),
  uploadPrivateDocument: vi.fn(),
  deletePrivateDocumentObject: vi.fn(),
  staffFindMany: vi.fn(),
  assistanceCreate: vi.fn(),
  assistanceFindUnique: vi.fn(),
  intakeSetting: vi.fn(),
}));

vi.mock("@/lib/assistance", () => ({
  assistanceSchema: { safeParse: mocks.assistanceSafeParse },
  createReferenceNumber: () => "AST-123",
  createTrackingToken: () => "tracking-token",
  hashTrackingToken: () => "hashed-tracking-token",
}));

vi.mock("@/lib/bounded-request-body", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/bounded-request-body")>();
  return { ...actual, readBodyBytesWithLimit: mocks.readBodyBytesWithLimit };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findMany: mocks.staffFindMany },
    assistanceRequest: { create: mocks.assistanceCreate, findUnique: mocks.assistanceFindUnique },
    assistanceIntakeSetting: { findUnique: mocks.intakeSetting },
  },
}));

vi.mock("@/lib/storage", () => ({
  MAX_FILE_BYTES: 5 * 1024 * 1024,
  MAX_FILES: 5,
  uploadPrivateDocument: mocks.uploadPrivateDocument,
  deletePrivateDocumentObject: mocks.deletePrivateDocumentObject,
}));

vi.mock("@/lib/env", () => ({ validateProductionEnvironment: () => undefined }));
vi.mock("@/lib/request-security", () => ({
  isSameOrigin: () => true,
  enforceAssistanceRateLimit: mocks.enforceAssistanceRateLimit,
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.enforceAssistanceRateLimit.mockResolvedValue(true);
  mocks.intakeSetting.mockResolvedValue(null);
  mocks.assistanceSafeParse.mockReturnValue({
    success: true,
    data: {
      applicantName: "Acceptance Applicant",
      phone: "9000000000",
      email: "applicant@example.test",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    },
  });
  mocks.readBodyBytesWithLimit.mockImplementation(async request => new Uint8Array(await request.arrayBuffer()));
  mocks.staffFindMany.mockResolvedValue([]);
  mocks.assistanceCreate.mockResolvedValue({ id: "request_1" });
  mocks.assistanceFindUnique.mockResolvedValue(null);
  mocks.uploadPrivateDocument.mockResolvedValue({
    objectKey: "assistance/request-test/11111111-1111-4111-8111-111111111111.pdf",
    originalName: "synthetic-evidence.pdf",
    mimeType: "application/pdf",
    sizeBytes: 32,
  });
  mocks.deletePrivateDocumentObject.mockResolvedValue(undefined);
});

describe("assistance submission request bounds", () => {
  it("returns a retryable private response when an assistance upload exceeds its absolute deadline", async () => {
    const { RequestBodyReadTimeoutError } = await import("@/lib/bounded-request-body");
    mocks.readBodyBytesWithLimit.mockRejectedValueOnce(new RequestBodyReadTimeoutError());
    const request = new Request("https://amaana.example/api/assistance", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=synthetic" },
      body: "synthetic upload",
    });

    const response = await POST(request);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "The assistance upload timed out. Please try again." });
    expect(response.headers.get("retry-after")).toBe("60");
    expect(response.headers.get("cache-control")).toMatch(/no-store.*private/i);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.assistanceSafeParse).not.toHaveBeenCalled();
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.staffFindMany).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("returns retryable 503 for interrupted multipart transport, not malformed applicant information", async () => {
    const request = new Request("https://amaana.example/api/assistance", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=synthetic" },
      body: new ReadableStream<Uint8Array>({
        start(controller) { controller.error(new Error("synthetic network interruption")); },
      }),
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    const response = await POST(request);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "The assistance upload could not be read. Please try again." });
    expect(response.headers.get("retry-after")).toBe("60");
    expect(response.headers.get("cache-control")).toMatch(/no-store.*private/i);
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.staffFindMany).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("enforces one absolute upload deadline even while body chunks keep arriving", async () => {
    const actual = await vi.importActual<typeof import("@/lib/bounded-request-body")>("@/lib/bounded-request-body");
    mocks.readBodyBytesWithLimit.mockImplementation(actual.readBodyBytesWithLimit);
    vi.useFakeTimers();
    try {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const request = new Request("https://amaana.example/api/assistance", {
        method: "POST",
        headers: { "Content-Type": "multipart/form-data; boundary=synthetic" },
        body: new ReadableStream<Uint8Array>({
          start(streamController) { controller = streamController; },
          cancel() { return new Promise<void>(() => {}); },
        }),
        duplex: "half",
      } as RequestInit & { duplex: "half" });

      const result = Promise.race([
        POST(request),
        new Promise<"stalled">(resolve => setTimeout(() => resolve("stalled"), 120_001)),
      ]);
      await vi.advanceTimersByTimeAsync(0);
      for (let index = 0; index < 3; index++) {
        await vi.advanceTimersByTimeAsync(30_000);
        controller.enqueue(new Uint8Array([65]));
      }
      await vi.advanceTimersByTimeAsync(30_001);
      const outcome = await result;
      if (outcome === "stalled") throw new Error("Assistance upload had no absolute deadline");
      expect(outcome.status).toBe(503);
      expect(outcome.headers.get("retry-after")).toBe("60");
      expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
      expect(mocks.assistanceCreate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns a private 413 without persistence when oversized stream cancellation stalls", async () => {
    const actual = await vi.importActual<typeof import("@/lib/bounded-request-body")>("@/lib/bounded-request-body");
    mocks.readBodyBytesWithLimit.mockImplementation(actual.readBodyBytesWithLimit);
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    vi.useFakeTimers();
    try {
      const request = new Request("https://amaana.example/api/assistance", {
        method: "POST",
        headers: { "Content-Type": "multipart/form-data; boundary=test" },
        body: new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new Uint8Array(26 * 1024 * 1024)); },
          cancel,
        }),
        duplex: "half",
      } as RequestInit & { duplex: "half" });
      const outcome = Promise.race([
        POST(request),
        new Promise<string>(resolve => setTimeout(() => resolve("rejection stalled"), 100)),
      ]);
      await vi.advanceTimersByTimeAsync(100);
      const response = await outcome;
      if (typeof response === "string") throw new Error(response);
      expect(response.status).toBe(413);
      expect(response.headers.get("cache-control")).toMatch(/no-store/i);
      expect(cancel).toHaveBeenCalledOnce();
      expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
      expect(mocks.staffFindMany).not.toHaveBeenCalled();
      expect(mocks.assistanceCreate).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("rejects an oversized multipart body before parsing, storage or database work", async () => {
    mocks.enforceAssistanceRateLimit.mockResolvedValue(true);
    const { RequestBodyTooLargeError } = await import("@/lib/bounded-request-body");
    mocks.readBodyBytesWithLimit.mockRejectedValue(new RequestBodyTooLargeError(1));

    const request = new Request("https://amaana.example/api/assistance", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=test" },
      body: "oversized",
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(413);
    expect(body.error).toMatch(/too large/i);
    expect(response.headers.get("cache-control")).toMatch(/no-store/i);
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.staffFindMany).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("stops an out-of-area beneficiary before any validation, upload or write", async () => {
    const data = new FormData();
    data.set("beneficiaryResidence", "OUTSIDE_SERVICE_AREA");
    data.set("applicantName", "Synthetic Representative");
    data.append("documents", new File(["x"], "report.pdf", { type: "application/pdf" }));

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: data }));

    expect(response.status).toBe(422);
    expect((await response.json()).code).toBe("outside_service_area");
    expect(mocks.assistanceSafeParse).not.toHaveBeenCalled();
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("refuses new requests on the server while intake is paused in the admin switch", async () => {
    mocks.intakeSetting.mockResolvedValue({ paused: true });
    try {
      const data = new FormData();
      data.set("beneficiaryResidence", "HYDERABAD_SERVICE_AREA");
      const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: data }));
      expect(response.status).toBe(403);
      expect((await response.json()).code).toBe("intake_paused");
      expect(mocks.assistanceCreate).not.toHaveBeenCalled();
    } finally {
      mocks.intakeSetting.mockResolvedValue(null);
    }
  });

  it.each([
    ["text masquerading as a document", "text" as const],
    ["named empty upload", "empty" as const],
  ])("rejects %s instead of accepting an unverified attachment", async (_name, kind) => {
    const data = new FormData();
    data.set("applicantName", "Acceptance Applicant");
    data.set("phone", "9000000000");
    data.set("email", "applicant@example.test");
    data.set("city", "Hyderabad");
    data.set("category", "MEDICAL");
    data.set("description", "Synthetic assistance request data used only for route acceptance coverage.");
    data.set("consent", "on");
    if (kind === "text") {
      data.append("documents", "synthetic medical report was attached");
    } else {
      data.append("documents", new File([], "medical-report.pdf", { type: "application/pdf" }));
    }

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: data }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/document/i);
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.staffFindMany).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["applicantName", "Different applicant"],
    ["category", "EMERGENCY"],
    ["consent", "on"],
  ])("rejects duplicate %s before interpreting private assistance data", async (field, repeatedValue) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      applicantName: "Acceptance Applicant",
      phone: "9000000000",
      email: "applicant@example.test",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    })) form.set(key, value);
    form.append(field, repeatedValue);
    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: form }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/single text value/i);
    expect(response.headers.get("cache-control")).toMatch(/no-store.*private/i);
    expect(mocks.assistanceSafeParse).not.toHaveBeenCalled();
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.staffFindMany).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("rejects a file-valued identity field before interpreting applicant data", async () => {
    const form = new FormData();
    form.set("applicantName", new File(["unexpected binary identity"], "identity.txt", { type: "text/plain" }));
    for (const [key, value] of Object.entries({
      phone: "9000000000",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    })) form.set(key, value);
    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: form }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/single text value/i);
    expect(mocks.assistanceSafeParse).not.toHaveBeenCalled();
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("preserves private 400 for a complete but malformed multipart body", async () => {
    const request = new Request("https://amaana.example/api/assistance", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=synthetic" },
      body: "not a multipart payload",
    });
    const response = await POST(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid assistance submission format." });
    expect(response.headers.get("cache-control")).toMatch(/no-store.*private/i);
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).not.toHaveBeenCalled();
  });

  it("still accepts a request with no optional attachments", async () => {
    const data = new FormData();
    data.set("applicantName", "Acceptance Applicant");
    data.set("phone", "9000000000");
    data.set("email", "applicant@example.test");
    data.set("city", "Hyderabad");
    data.set("category", "MEDICAL");
    data.set("description", "Synthetic assistance request data used only for route acceptance coverage.");
    data.set("consent", "on");

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: data }));
    expect(response.status).toBe(201);
    expect(mocks.readBodyBytesWithLimit).toHaveBeenCalledWith(expect.any(Request), 5 * 5 * 1024 * 1024 + 512 * 1024, { timeoutMs: 120_000 });
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
    expect(mocks.assistanceCreate).toHaveBeenCalledOnce();
  });

  it("leaves opted-out staff off new-request alert emails without changing their access", async () => {
    vi.stubEnv("ASSISTANCE_ALERT_OPT_OUT_EMAILS", " Off.One@example.test ,off.two@example.test,");
    try {
      const data = new FormData();
      data.set("applicantName", "Acceptance Applicant");
      data.set("phone", "9000000000");
      data.set("city", "Hyderabad");
      data.set("category", "MEDICAL");
      data.set("description", "Synthetic assistance request data used only for route acceptance coverage.");
      data.set("consent", "on");

      const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: data }));
      expect(response.status).toBe(201);
      expect(mocks.staffFindMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          email: { notIn: ["off.one@example.test", "off.two@example.test"], mode: "insensitive" },
        }),
      }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("preserves multiple genuine supporting documents with a single applicant consent", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      applicantName: "Acceptance Applicant",
      phone: "9000000000",
      email: "applicant@example.test",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    })) form.set(key, value);
    form.append("documents", new File(["first synthetic file"], "first.pdf", { type: "application/pdf" }));
    form.append("documents", new File(["second synthetic file"], "second.pdf", { type: "application/pdf" }));
    mocks.uploadPrivateDocument
      .mockResolvedValueOnce({ objectKey: "assistance/private/first.pdf", originalName: "first.pdf", mimeType: "application/pdf", sizeBytes: 20 })
      .mockResolvedValueOnce({ objectKey: "assistance/private/second.pdf", originalName: "second.pdf", mimeType: "application/pdf", sizeBytes: 21 });

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: form }));
    expect(response.status).toBe(201);
    expect(mocks.uploadPrivateDocument).toHaveBeenCalledTimes(2);
    expect(mocks.assistanceCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        documents: { create: [
          expect.objectContaining({ objectKey: "assistance/private/first.pdf" }),
          expect.objectContaining({ objectKey: "assistance/private/second.pdf" }),
        ] },
      }),
    });
  });

  it("persists validated private evidence metadata with the assistance request", async () => {
    const data = new FormData();
    data.set("applicantName", "Acceptance Applicant");
    data.set("phone", "9000000000");
    data.set("email", "applicant@example.test");
    data.set("city", "Hyderabad");
    data.set("category", "MEDICAL");
    data.set("description", "Synthetic assistance request data used only for route acceptance coverage.");
    data.set("consent", "on");
    data.append("documents", new File(["synthetic evidence"], "synthetic-evidence.pdf", { type: "application/pdf" }));

    const response = await POST(new Request("https://amaana.example/api/assistance", {
      method: "POST",
      body: data,
    }));

    expect(response.status).toBe(201);
    expect(mocks.uploadPrivateDocument).toHaveBeenCalledTimes(1);
    expect(mocks.assistanceCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        applicantName: "Acceptance Applicant",
        documents: {
          create: [expect.objectContaining({
            objectKey: "assistance/request-test/11111111-1111-4111-8111-111111111111.pdf",
            originalName: "synthetic-evidence.pdf",
            mimeType: "application/pdf",
          })],
        },
      }),
    });
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  it("returns the saved tracking credentials when a committed case loses its create acknowledgement", async () => {
    mocks.assistanceCreate.mockRejectedValueOnce(new Error("connection dropped after commit"));
    mocks.assistanceFindUnique.mockResolvedValueOnce({ id: "saved_request" });
    const form = new FormData();
    for (const [key, value] of Object.entries({
      applicantName: "Acceptance Applicant",
      phone: "9000000000",
      email: "applicant@example.test",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    })) form.set(key, value);
    form.append("documents", new File(["synthetic evidence"], "synthetic-evidence.pdf", { type: "application/pdf" }));

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: form }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ referenceNumber: "AST-123", trackingToken: "tracking-token" });
    expect(mocks.assistanceFindUnique).toHaveBeenCalledWith({
      where: { id: expect.any(String) },
      select: { id: true },
    });
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  it("preserves documents when database failure prevents checking whether the case persisted", async () => {
    mocks.assistanceCreate.mockRejectedValueOnce(new Error("commit acknowledgement lost"));
    mocks.assistanceFindUnique.mockRejectedValueOnce(new Error("database unavailable"));
    const form = new FormData();
    for (const [key, value] of Object.entries({
      applicantName: "Acceptance Applicant",
      phone: "9000000000",
      email: "applicant@example.test",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    })) form.set(key, value);
    form.append("documents", new File(["synthetic evidence"], "synthetic-evidence.pdf", { type: "application/pdf" }));

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: form }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Assistance request status is uncertain. Your application may have been received. Do not submit it again; contact Amaana with your details for reconciliation.",
    });
    expect(response.headers.get("retry-after")).toBeNull();
    expect(response.headers.get("cache-control")).toMatch(/no-store.*private/i);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toMatch(/noindex/i);
    expect(mocks.assistanceFindUnique).toHaveBeenCalledOnce();
    expect(mocks.deletePrivateDocumentObject).not.toHaveBeenCalled();
  });

  it("does not advise duplicate submission when persistence cannot be checked even without attachments", async () => {
    mocks.assistanceCreate.mockRejectedValueOnce(new Error("synthetic lost create acknowledgement"));
    mocks.assistanceFindUnique.mockRejectedValueOnce(new Error("synthetic database unreachable"));
    const form = new FormData();
    for (const [key, value] of Object.entries({
      applicantName: "Acceptance Applicant",
      phone: "9000000000",
      email: "applicant@example.test",
      city: "Hyderabad",
      category: "MEDICAL",
      description: "Synthetic assistance request data used only for route acceptance coverage.",
      consent: "on",
    })) form.set(key, value);

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: form }));

    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/Do not submit it again; contact Amaana/i);
    expect(response.headers.get("retry-after")).toBeNull();
    expect(mocks.assistanceFindUnique).toHaveBeenCalledOnce();
    expect(mocks.uploadPrivateDocument).not.toHaveBeenCalled();
  });

  it("compensates a stored private document when the later database write fails", async () => {
    mocks.assistanceCreate.mockRejectedValueOnce(new Error("database unavailable"));

    const data = new FormData();
    data.set("applicantName", "Acceptance Applicant");
    data.set("phone", "9000000000");
    data.set("email", "applicant@example.test");
    data.set("city", "Hyderabad");
    data.set("category", "MEDICAL");
    data.set("description", "Synthetic assistance request data used only for route acceptance coverage.");
    data.set("consent", "on");
    data.append("documents", new File(["synthetic evidence"], "synthetic-evidence.pdf", { type: "application/pdf" }));

    const response = await POST(new Request("https://amaana.example/api/assistance", {
      method: "POST",
      body: data,
    }));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "We could not securely submit your request. Please try again later." });
    expect(mocks.uploadPrivateDocument).toHaveBeenCalledTimes(1);
    expect(mocks.deletePrivateDocumentObject).toHaveBeenCalledTimes(1);
    expect(mocks.deletePrivateDocumentObject).toHaveBeenCalledWith(
      "assistance/request-test/11111111-1111-4111-8111-111111111111.pdf",
      expect.any(String),
    );
    expect(response.headers.get("cache-control")).toMatch(/no-store/i);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toMatch(/noindex/i);
  });

  it("still returns the definite retryable error, without leaking the object key, when cleanup itself fails", async () => {
    mocks.assistanceCreate.mockRejectedValueOnce(new Error("database unavailable"));
    mocks.deletePrivateDocumentObject.mockRejectedValueOnce(new Error("storage unavailable for assistance/request-test/secret.pdf"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const data = new FormData();
    data.set("applicantName", "Acceptance Applicant");
    data.set("phone", "9000000000");
    data.set("email", "applicant@example.test");
    data.set("city", "Hyderabad");
    data.set("category", "MEDICAL");
    data.set("description", "Synthetic assistance request data used only for route acceptance coverage.");
    data.set("consent", "on");
    data.append("documents", new File(["synthetic evidence"], "synthetic-evidence.pdf", { type: "application/pdf" }));

    const response = await POST(new Request("https://amaana.example/api/assistance", { method: "POST", body: data }));
    const output = logged.mock.calls.map(call => String(call[0])).join(" | ");
    logged.mockRestore();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "We could not securely submit your request. Please try again later." });
    expect(mocks.deletePrivateDocumentObject).toHaveBeenCalledTimes(1);
    expect(output).toContain("assistance.private_document_cleanup_failed");
    expect(output).not.toMatch(/secret[.]pdf|assistance[/]request-test|synthetic-evidence/);
    expect(response.headers.get("cache-control")).toMatch(/no-store/i);
  });

  it("rejects a non-multipart submission before reading its body", async () => {
    mocks.enforceAssistanceRateLimit.mockResolvedValue(true);

    const request = new Request("https://amaana.example/api/assistance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(mocks.readBodyBytesWithLimit).not.toHaveBeenCalled();
  });
});
