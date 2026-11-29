import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  permission: vi.fn(),
  count: vi.fn(),
  groupBy: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  decisions: vi.fn(),
  logServerError: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireAuthenticatedUser: mocks.user,
  hasPermission: mocks.permission,
  permissionKeys: () => ["assistance.view"],
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { assistanceRequest: {
    count: mocks.count,
    groupBy: mocks.groupBy,
    findMany: mocks.findMany,
    findFirst: mocks.findFirst,
  }, assistanceIntakeSetting: { findUnique: async () => null } },
}));

vi.mock("@/lib/assistance-decision-report", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/assistance-decision-report")>(), loadAssistanceDecisionBreakdown: mocks.decisions }));

vi.mock("@/lib/server-log", () => ({ logServerError: mocks.logServerError }));

import AdminQueuePage from "./page";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TZ", "UTC");
  mocks.user.mockResolvedValue({ id: "synthetic-operator" });
  mocks.permission.mockReturnValue(true);
  mocks.count.mockResolvedValue(1);
  mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "SUBMITTED", _count: { _all: 1 } }]);
  mocks.findFirst.mockResolvedValue(null);
  mocks.decisions.mockResolvedValue({ totals: { received: 0, recorded: 0, withinDay: 0, withinWeek: 0, overWeek: 0, openWithoutDecision: 0, otherWithoutDecision: 0, verificationRecorded: 0, verificationWithinDay: 0, verificationWithinWeek: 0, verificationOverWeek: 0, verificationMissing: 0 }, categories: [] });
});

afterEach(() => vi.unstubAllEnvs());

describe("assistance queue India-local received day", () => {
  it.each([
    ["2026-12-31T18:29:59.000Z", "31/12/2026"],
    ["2026-12-31T18:30:00.000Z", "1/1/2027"],
    ["2026-12-31T18:35:00.000Z", "1/1/2027"],
  ])("renders %s under the correct IST day %s on a UTC server", async (timestamp, expected) => {
    mocks.findMany.mockResolvedValueOnce([{
      id: "synthetic-request",
      referenceNumber: "SYNTHETIC-RECEIVED-1",
      applicantName: "Synthetic applicant",
      city: "Synthetic city",
      category: "MEDICAL",
      status: "SUBMITTED",
      assignedTo: null,
      _count: { documents: 0 },
      createdAt: new Date(timestamp),
    }]);

    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({}) }));

    expect(html).toContain("<td>" + expected + "</td>");
    expect(mocks.user).toHaveBeenCalledOnce();
    expect(mocks.permission).toHaveBeenCalledWith({ id: "synthetic-operator" }, "assistance.view");
  });
});

describe("assistance queue minimum displayed-data projection", () => {
  it("selects only displayed case identity, status, date, assigned staff and document count", async () => {
    mocks.findMany.mockResolvedValueOnce([{
      id: "synthetic-request", referenceNumber: "SYNTHETIC-RECEIVED-2",
      applicantName: "Synthetic applicant", city: "Synthetic city",
      category: "MEDICAL", status: "SUBMITTED",
      assignedTo: { name: "Synthetic caseworker" }, _count: { documents: 3 },
      createdAt: new Date("2026-11-09T00:00:00.000Z"),
    }]);

    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({}) }));

    expect(mocks.user).toHaveBeenCalledOnce();
    expect(mocks.permission).toHaveBeenCalledWith({ id: "synthetic-operator" }, "assistance.view");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: {
        id: true,
        referenceNumber: true,
        applicantName: true,
        city: true,
        category: true,
        status: true,
        createdAt: true,
        assignedTo: { select: { name: true } },
        _count: { select: { documents: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
    expect(html).toContain("SYNTHETIC-RECEIVED-2");
    expect(html).toContain("Synthetic applicant");
    expect(html).toContain("Synthetic city");
    expect(html).toContain("Synthetic caseworker");
    expect(html).toContain("<td>3</td>");
  });
});

describe("assistance queue triage order", () => {
  it("supports oldest-first with stable ordering and preserves selected visibility and status", async () => {
    mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "SUBMITTED", _count: { _all: 101 } }]);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({
      view: "tests", status: "SUBMITTED", sort: "oldest", page: "2",
    }) }));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { referenceNumber: "AF-STAGING-ACCEPTANCE", status: "SUBMITTED" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: 50, take: 50,
    }));
    expect(html).toContain("Oldest first");
    expect(html).toContain("sort=oldest");
    expect(html).toContain("page=3");
    expect(html).toContain('href="/admin?view=tests&amp;sort=oldest&amp;status=SUBMITTED&amp;page=3"');
    expect(html).toContain('href="/admin?view=tests&amp;status=SUBMITTED"');
    expect(html).toContain('href="/admin?view=tests&amp;status=SUBMITTED&amp;sort=oldest"');
    expect(html).toContain('href="/admin?view=tests&amp;sort=oldest&amp;status=UNDER_VERIFICATION"');
    expect(html).toContain('href="/admin?sort=oldest&amp;view=tests"');
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Oldest first<\/a>/);
  });

  it.each([
    { sort: undefined },
    { sort: "invalid" },
    { sort: ["oldest"] },
    { sort: ["oldest", "newest"] },
    { sort: "OLDEST" },
  ])("keeps newest-first for invalid or absent sort $sort", async ({ sort }) => {
    mocks.findMany.mockResolvedValue([]);
    await AdminQueuePage({ searchParams: Promise.resolve({ sort }) });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
  });
});

describe("assistance queue assignment filter", () => {
  it.each([
    { view: undefined, referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } },
    { view: "tests", referenceNumber: "AF-STAGING-ACCEPTANCE" },
  ])("narrows existing visibility scope and status counts to unassigned cases", async ({ view, referenceNumber }) => {
    mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "SUBMITTED", _count: { _all: 101 } }, { status: "UNDER_VERIFICATION", _count: { _all: 4 } }]);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({
      view, status: "SUBMITTED", assignment: "unassigned", sort: "oldest", page: "2",
    }) }));
    const where = { referenceNumber, assignedToId: null, status: "SUBMITTED" };
    expect(mocks.count).toHaveBeenCalledExactlyOnceWith({ where: expect.objectContaining({ acceptedAt: expect.any(Object) }) });
    expect(mocks.groupBy).toHaveBeenCalledWith({
      by: ["status"], where: { referenceNumber, assignedToId: null }, _count: { _all: true },
    });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: 50, take: 50,
    }));
    expect(html).toContain("Unassigned only");
    expect(html).toMatch(/>SUBMITTED\s*\(101\)<\/a>/);
    expect(html).toMatch(/>UNDER VERIFICATION\s*\(4\)<\/a>/);
    expect(html).toMatch(/>REJECTED\s*\(0\)<\/a>/);
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Unassigned only<\/a>/);
    expect(html).toContain("assignment=unassigned&amp;status=SUBMITTED&amp;page=3");
    expect(html).toContain("assignment=unassigned&amp;status=UNDER_VERIFICATION");
    expect(html).toContain("assignment=unassigned&amp;status=SUBMITTED");
  });

  it.each([
    { assignment: undefined }, { assignment: "all" }, { assignment: "assigned" },
    { assignment: ["unassigned"] }, { assignment: ["unassigned", "all"] },
    { assignment: "synthetic-user-id" },
  ])("preserves the default scope for absent or unsupported assignment filters", async ({ assignment }) => {
    mocks.findMany.mockResolvedValue([]);
    await AdminQueuePage({ searchParams: Promise.resolve({ assignment }) });
    expect(mocks.count).toHaveBeenCalledExactlyOnceWith({ where: expect.objectContaining({ acceptedAt: expect.any(Object) }) });
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status"], where: { referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } }, _count: { _all: true } });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } },
    }));
  });
});

describe("assistance queue triage authorization boundary", () => {
  it("does not read any case or grouped count if assistance.view is denied", async () => {
    mocks.permission.mockReturnValue(false);
    await expect(AdminQueuePage({ searchParams: Promise.resolve({
      view: "tests", status: "SUBMITTED", sort: "oldest", assignment: "unassigned", page: "2",
    }) })).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.permission).toHaveBeenCalledWith({ id: "synthetic-operator" }, "assistance.view");
    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.groupBy).not.toHaveBeenCalled();
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.decisions).not.toHaveBeenCalled();
  });
});

describe("assistance workload labels and record visibility", () => {
  it("reports current stage and receipt age without claiming an unseen first review", async () => {
    mocks.count.mockResolvedValue(0);
    const received = new Date(Date.now() - 3.5 * 86_400_000);
    mocks.groupBy.mockImplementation(async args => args._min ? [
      { status: "SUBMITTED", assignedToId: null, _count: { _all: 3 }, _min: { createdAt: received } },
      { status: "SUBMITTED", assignedToId: "synthetic-operator", _count: { _all: 1 }, _min: { createdAt: received } },
      { status: "DOCUMENTS_REQUESTED", assignedToId: "synthetic-other", _count: { _all: 5 }, _min: { createdAt: received } },
    ] : []);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", assignment: "unassigned" }) }));
    expect(html).toContain("4 submitted requests");
    expect(html).toContain("oldest received 3 days ago");
    expect(html).toContain("3 of 9 open requests have no assignee");
    expect(html).toContain("1 open request assigned to you");
    expect(html).toContain("Reviewer workbench");
    expect(html).toContain("Receipt age is not time in the current stage");
    expect(html).not.toContain("awaiting a first review");
    expect(html).not.toContain("synthetic-other");
    expect(html).not.toContain("synthetic-operator");
    expect(html).toContain('href="/admin?view=tests&amp;sort=oldest&amp;assignment=mine&amp;status=SUBMITTED"');
    expect(html).toContain('href="/admin?view=tests&amp;sort=oldest&amp;assignment=unassigned&amp;status=SUBMITTED"');
    expect(mocks.groupBy).toHaveBeenCalledWith({
      by: ["status", "assignedToId"], where: { referenceNumber: "AF-STAGING-ACCEPTANCE", status: { in: ["SUBMITTED", "DOCUMENTS_REQUESTED", "UNDER_VERIFICATION", "APPROVED", "CONVERTED_TO_APPEAL"] } },
      _count: { _all: true }, _min: { createdAt: true },
    });
  });

  it.each([
    { view: undefined, referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } },
    { view: "tests", referenceNumber: "AF-STAGING-ACCEPTANCE" },
  ])("narrows personal queue and stage counts to the authenticated reviewer, preserving record visibility", async ({ view, referenceNumber }) => {
    mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "UNDER_VERIFICATION", _count: { _all: 101 } }]);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({
      view, assignment: "mine", status: "UNDER_VERIFICATION", sort: "oldest", page: "2",
    }) }));
    const scope = { referenceNumber, assignedToId: "synthetic-operator" };
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...scope, status: "UNDER_VERIFICATION" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: 50, take: 50,
    }));
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status"], where: scope, _count: { _all: true } });
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Assigned to me<\/a>/);
    expect(html).toContain("assignment=mine&amp;status=UNDER_VERIFICATION&amp;page=3");
    expect(html).toContain("assignment=mine&amp;status=SUBMITTED");
  });

  it("does not accept a repeated personal assignment parameter", async () => {
    mocks.findMany.mockResolvedValue([]);
    await AdminQueuePage({ searchParams: Promise.resolve({ assignment: ["mine", "unassigned"] }) });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } },
    }));
  });
});

describe("assistance recorded decision reporting", () => {
  it("keeps the authorized queue usable when the optional evidence report fails without inventing zero counts", async () => {
    mocks.decisions.mockRejectedValueOnce(new Error("PRIVATE_SYNTHETIC_DIAGNOSTIC"));
    mocks.findMany.mockResolvedValueOnce([{
      id: "synthetic-request", referenceNumber: "SYNTHETIC-REPORT-FAILURE", applicantName: "Synthetic applicant",
      city: "Synthetic city", category: "MEDICAL", status: "SUBMITTED", assignedTo: null,
      _count: { documents: 0 }, createdAt: new Date("2026-11-09T00:00:00.000Z"),
    }]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", sort: "oldest" }) }));
    expect(html).toContain("SYNTHETIC-REPORT-FAILURE");
    expect(html.match(/Report temporarily unavailable\. This is not a zero count\./g)).toHaveLength(3);
    expect(html).toContain("Request categories and evidence coverage");
    expect(html).not.toContain('aria-label="Request category evidence coverage"');
    expect(html).not.toContain("No requests in this receipt cohort.");
    expect(html).not.toContain("PRIVATE_SYNTHETIC_DIAGNOSTIC");
    expect(html).not.toContain("Decision within 24 hours");
    expect(html).toContain('href="/admin/requests/synthetic-request?queueView=tests&amp;queueSort=oldest"');
    expect(mocks.decisions).toHaveBeenCalledWith(expect.anything(), "tests");
    expect(mocks.logServerError).toHaveBeenCalledExactlyOnceWith("assistance.decision_report_unavailable");
  });

  it("shows evidence-based counts in the selected record view without a promised SLA", async () => {
    mocks.findMany.mockResolvedValue([]);
    const totals = { received: 8, recorded: 4, withinDay: 1, withinWeek: 2, overWeek: 1, openWithoutDecision: 2, otherWithoutDecision: 2, verificationRecorded: 5, verificationWithinDay: 2, verificationWithinWeek: 2, verificationOverWeek: 1, verificationMissing: 3 };
    mocks.decisions.mockResolvedValue({ totals, categories: [{ category: "MEDICAL", ...totals }] });
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", status: "SUBMITTED" }) }));
    expect(mocks.decisions).toHaveBeenCalledWith(expect.anything(), "tests");
    expect(html).toContain("4 of 8");
    expect(html).toContain("Decision after 24 hours, within 7 days");
    expect(html).toContain("Other status, no recorded decision");
    expect(html).toContain("not first-review time, case resolution, disbursement, or a promised response time");
    expect(html).not.toContain("SLA achieved");
    expect(html).toContain("Request categories and evidence coverage");
    expect(html).toContain("<th scope=\"row\">MEDICAL</th><td>8</td><td>4</td><td>2</td><td>2</td><td>5</td><td>3</td>");
    expect(html).toContain("Missing decision and verification counts can overlap.");
    expect(mocks.decisions).toHaveBeenCalledTimes(1);
    expect(html).toContain("Recorded verification activity");
    expect(html).toContain("5 of 8");
    expect(html).toContain("No recorded verification evidence");
    expect(html).toContain("Missing evidence does not establish that nobody reviewed the case.");
    expect(html).toContain("does not establish a completed review, first human contact");
    expect(html).not.toContain("synthetic-operator");
  });
  it("does not present missing records as zero turnaround", async () => {
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("No requests in this receipt cohort.");
    expect(html).not.toContain("Decision within 24 hours");
    expect(html).not.toContain("No recorded verification evidence");
  });
});

it("keeps the filtered reviewer queue context on case links and prioritises records before reporting", async () => {
  mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "SUBMITTED", _count: { _all: 101 } }]);
  mocks.findMany.mockResolvedValue([{ id: "synthetic-request", referenceNumber: "SYNTHETIC-CONTEXT", applicantName: "Synthetic applicant", city: "Synthetic city", category: "MEDICAL", status: "SUBMITTED", assignedTo: null, _count: { documents: 0 }, createdAt: new Date("2026-11-09T00:00:00.000Z") }]);
  const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", status: "SUBMITTED", sort: "oldest", assignment: "mine", page: "2" }) }));
  expect(html).toContain('href="/admin/requests/synthetic-request?queueStatus=SUBMITTED&amp;queueView=tests&amp;queuePage=2&amp;queueSort=oldest&amp;queueAssignment=mine"');
  expect(html.indexOf('aria-label="Operational records"')).toBeGreaterThan(-1);
  expect(html.indexOf('aria-labelledby="decision-report-heading"')).toBeGreaterThan(html.indexOf('aria-label="Assistance request pagination"'));
  expect(html.indexOf('aria-labelledby="verification-report-heading"')).toBeGreaterThan(html.indexOf('aria-labelledby="decision-report-heading"'));
});

describe("assistance queue requested-category triage", () => {
  it("narrows list, counts and reviewer workload without changing the reporting cohort or annual capacity", async () => {
    mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "SUBMITTED", _count: { _all: 101 } }]);
    mocks.findMany.mockResolvedValue([{ id: "synthetic-request", referenceNumber: "SYNTHETIC-CATEGORY", applicantName: "Synthetic applicant", city: "Synthetic city", category: "MEDICAL", status: "SUBMITTED", assignedTo: null, _count: { documents: 0 }, createdAt: new Date("2026-11-09T00:00:00Z") }]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", category: "MEDICAL", status: "SUBMITTED", assignment: "mine", sort: "oldest", page: "2" }) }));
    const scope = { referenceNumber: "AF-STAGING-ACCEPTANCE", category: "MEDICAL", assignedToId: "synthetic-operator" };
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ...scope, status: "SUBMITTED" }, skip: 50, take: 50 }));
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status"], where: scope, _count: { _all: true } });
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status", "assignedToId"], where: { referenceNumber: "AF-STAGING-ACCEPTANCE", category: "MEDICAL", status: { in: ["SUBMITTED", "DOCUMENTS_REQUESTED", "UNDER_VERIFICATION", "APPROVED", "CONVERTED_TO_APPEAL"] } }, _count: { _all: true }, _min: { createdAt: true } });
    expect(mocks.decisions).toHaveBeenCalledExactlyOnceWith(expect.anything(), "tests");
    expect(html).toContain("annual capacity remains foundation-wide");
    expect(html).toContain("before queue filters, including category");
    expect(html).toContain('href="/admin/requests/synthetic-request?queueStatus=SUBMITTED&amp;queueView=tests&amp;queuePage=2&amp;queueSort=oldest&amp;queueAssignment=mine&amp;queueCategory=MEDICAL"');
    expect(html).toContain("category=MEDICAL&amp;status=SUBMITTED&amp;page=3");
    expect(html).toContain("aria-label=\"Requested assistance category\"");
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>MEDICAL<\/a>/);
  });

  it.each([undefined, "medical", "PRIVATE_SYNTHETIC", ["MEDICAL"], ["MEDICAL", "OTHER"]].map(category => ({ category })))("ignores unsupported category $category without reflection", async ({ category }) => {
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ category }) }));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } } }));
    expect(html).not.toContain("PRIVATE_SYNTHETIC");
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>All categories<\/a>/);
  });
});

describe("assistance pagination reuses the scoped grouped status result", () => {
  it.each([
    { status: undefined, page: "3", total: 105, expectedPage: 3, pages: 3, skip: 100 },
    { status: "SUBMITTED", page: "2", total: 101, expectedPage: 2, pages: 3, skip: 50 },
    { status: "UNDER_VERIFICATION", page: "9", total: 4, expectedPage: 1, pages: 1, skip: 0 },
    { status: "REJECTED", page: "9", total: 0, expectedPage: 1, pages: 1, skip: 0 },
  ])("derives $total records from groups with status $status", async ({ status, page, total, expectedPage, pages, skip }) => {
    mocks.count.mockResolvedValue(2); // Annual capacity is a different, foundation-wide count.
    mocks.groupBy.mockImplementation(async args => args._min ? [] : [
      { status: "SUBMITTED", _count: { _all: 101 } },
      { status: "UNDER_VERIFICATION", _count: { _all: 4 } },
    ]);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({
      status, page, view: "tests", category: "MEDICAL", assignment: "mine",
    }) }));
    const scope = { referenceNumber: "AF-STAGING-ACCEPTANCE", category: "MEDICAL", assignedToId: "synthetic-operator" };
    expect(mocks.count).toHaveBeenCalledExactlyOnceWith({ where: expect.objectContaining({ acceptedAt: expect.any(Object) }) });
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status"], where: scope, _count: { _all: true } });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...scope, ...(status ? { status } : {}) }, skip, take: 50,
    }));
    expect(html).toContain(`Page ${expectedPage} of ${pages} · ${total} records`);
    expect(html).toMatch(/>SUBMITTED\s*\(101\)<\/a>/);
    expect(html).toMatch(/>UNDER VERIFICATION\s*\(4\)<\/a>/);
  });

  it("keeps the empty queue on page one without a second count", async () => {
    mocks.groupBy.mockResolvedValue([]);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ page: "100" }) }));
    expect(mocks.count).toHaveBeenCalledOnce();
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 50 }));
    expect(html).toContain("Page 1 of 1 · 0 records");
  });
});


describe("post-approval assistance follow-up", () => {
  it("keeps approved and converted records separate from open reviews and preserves the scope in links", async () => {
    const received = new Date(Date.now() - 20.5 * 86_400_000);
    mocks.groupBy.mockImplementation(async args => args._min ? [
      { status: "APPROVED", assignedToId: "synthetic-operator", _count: { _all: 2 }, _min: { createdAt: received } },
      { status: "CONVERTED_TO_APPEAL", assignedToId: null, _count: { _all: 3 }, _min: { createdAt: received } },
    ] : []);
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", category: "MEDICAL" }) }));
    expect(html).toContain("0 of 0 open requests have no assignee");
    expect(html).toContain("Post-approval follow-up");
    expect(html).toContain("Approval or conversion does not establish payment");
    expect(html).toContain('aria-label="2 Approved requests, assigned to me, oldest first"');
    expect(html).toContain('aria-label="3 Converted to appeal requests, unassigned, oldest first"');
    expect(html).toContain('href="/admin?view=tests&amp;category=MEDICAL&amp;sort=oldest&amp;assignment=mine&amp;status=APPROVED"');
    expect(html).toContain('href="/admin?view=tests&amp;category=MEDICAL&amp;sort=oldest&amp;assignment=unassigned&amp;status=CONVERTED_TO_APPEAL"');
    expect(html).not.toContain("synthetic-operator");
    expect(mocks.groupBy).toHaveBeenCalledTimes(2);
  });
});


describe("assistance queue review focus", () => {
  it.each([
    { lens: "residence-unrecorded", predicate: { OR: [{ beneficiaryResidence: null }, { beneficiaryResidence: { notIn: ["HYDERABAD_SERVICE_AREA", "OUTSIDE_SERVICE_AREA"] } }] } },
    { lens: "residence-outside", predicate: { beneficiaryResidence: "OUTSIDE_SERVICE_AREA" } },
    { lens: "residence-within", predicate: { beneficiaryResidence: "HYDERABAD_SERVICE_AREA" } },
    { lens: "no-documents", predicate: { documents: { none: {} } } },
    { lens: "no-verification", predicate: { verification: { is: null } } },
  ])("applies $lens consistently without changing global capacity or reporting", async ({ lens, predicate }) => {
    mocks.groupBy.mockImplementation(async args => args._min ? [] : [{ status: "SUBMITTED", _count: { _all: 101 } }]);
    mocks.findMany.mockResolvedValue([{ id: "synthetic-request", referenceNumber: "SYNTHETIC-FOCUS", applicantName: "Synthetic applicant", city: "Synthetic city", category: "MEDICAL", status: "SUBMITTED", assignedTo: null, _count: { documents: 0 }, createdAt: new Date("2026-11-09T00:00:00Z") }]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ view: "tests", category: "MEDICAL", assignment: "mine", sort: "oldest", status: "SUBMITTED", lens, page: "2" }) }));
    const focus = { referenceNumber: "AF-STAGING-ACCEPTANCE", category: "MEDICAL", ...predicate };
    const scope = { ...focus, assignedToId: "synthetic-operator" };
    expect(mocks.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: { ...scope, status: "SUBMITTED" }, skip: 50, take: 50 }));
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status"], where: scope, _count: { _all: true } });
    expect(mocks.groupBy).toHaveBeenCalledWith({ by: ["status", "assignedToId"], where: { ...focus, status: { in: ["SUBMITTED", "DOCUMENTS_REQUESTED", "UNDER_VERIFICATION", "APPROVED", "CONVERTED_TO_APPEAL"] } }, _count: { _all: true }, _min: { createdAt: true } });
    expect(mocks.count).toHaveBeenCalledExactlyOnceWith({ where: expect.objectContaining({ acceptedAt: expect.any(Object) }) });
    expect(mocks.decisions).toHaveBeenCalledExactlyOnceWith(expect.anything(), "tests");
    expect(html).toContain("queueCategory=MEDICAL&amp;queueLens=" + lens);
    expect(html).toContain("lens=" + lens + "&amp;status=SUBMITTED&amp;page=3");
    expect(html).toContain('aria-label="Filter by intake evidence"');
    expect(html).toContain('name="lens"');
    expect(html).toContain("A residence declaration is not a verified service-area decision");
    expect(html).toContain("does not establish eligibility, urgency");
    expect(html).not.toContain('name="page"');
  });

  it.each(["PRIVATE_SYNTHETIC", ["no-documents"], ["no-documents", "no-verification"]].map(lens => ({ lens })))("ignores invalid or repeated focus $lens without reflecting it", async ({ lens }) => {
    mocks.findMany.mockResolvedValue([]);
    const html = renderToStaticMarkup(await AdminQueuePage({ searchParams: Promise.resolve({ lens }) }));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { referenceNumber: { not: "AF-STAGING-ACCEPTANCE" } } }));
    expect(html).not.toContain("PRIVATE_SYNTHETIC");
    expect(html).not.toContain("queueLens=");
  });
});
