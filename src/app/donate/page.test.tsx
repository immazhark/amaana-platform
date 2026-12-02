import { afterEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";

vi.mock("@/lib/public-page-data", () => ({ getReviewedDonationPageData: vi.fn() }));
vi.mock("@/lib/donation-checkout-balance", () => ({ getDonationCheckoutRemainingAmount: vi.fn() }));
vi.mock("@/lib/donation-payment-details", () => ({ getDonationPaymentDetails: () => ({ upi: null, bank: null }) }));
vi.mock("@/lib/server-log", () => ({ logServerError: vi.fn() }));
vi.mock("@/lib/fund-giving-flag", () => ({ isFundGivingEnabled: () => true }));

import Page from "./page";
import { DonatePageView } from "./donate-page-view";
import { getReviewedDonationPageData } from "@/lib/public-page-data";
import { getDonationCheckoutRemainingAmount } from "@/lib/donation-checkout-balance";
import { logServerError } from "@/lib/server-log";

afterEach(() => vi.resetAllMocks());

type Deferred = ReactElement<Record<string, unknown>, (props: Record<string, unknown>) => Promise<ReactElement | null>>;
function deferred(node: ReactNode): Deferred {
  if (!isValidElement(node) || typeof node.type !== "function") throw new Error("Missing server component");
  return node as Deferred;
}

function content() {
  const records = Array.from({ length: 6 }, (_, index) => ({
    id: `synthetic-${index}`, slug: `synthetic-${index}`, title: `Synthetic ${index}`, zakatEligible: false,
  }));
  vi.mocked(getReviewedDonationPageData).mockResolvedValueOnce(records as unknown as Awaited<ReturnType<typeof getReviewedDonationPageData>>);
  vi.mocked(getDonationCheckoutRemainingAmount).mockReturnValueOnce(null).mockReturnValue(100);
  const outer = Page() as ReactElement<{ children: ReactNode }>;
  return deferred(outer.props.children);
}

describe("/donate reviewed appeal choices", () => {
  it("retains the live balance guard and four-choice limit", async () => {
    const node = content();
    const view = await node.type(node.props) as ReactElement<{ choices: { id: string; maxAmount: number }[] }>;
    expect(view.type).toBe(DonatePageView);
    expect(getDonationCheckoutRemainingAmount).toHaveBeenCalledTimes(6);
    expect(view.props.choices.map(choice => choice.id)).toEqual(["synthetic-1", "synthetic-2", "synthetic-3", "synthetic-4"]);
    expect(view.props.choices.every(choice => choice.maxAmount === 100)).toBe(true);
  });
});

describe("/donate appeal availability failure", () => {
  const renderLanding = async () => {
    const outer = Page() as ReactElement<{ children: ReactNode }>;
    const node = deferred(outer.props.children);
    return await node.type(node.props) as ReactElement<{ choices: unknown[]; appealsUnavailable: boolean; fundGivingEnabled: boolean }>;
  };

  it("keeps independent giving routes available without a checkout when the appeal lookup fails", async () => {
    vi.mocked(getReviewedDonationPageData).mockRejectedValueOnce(new Error("PRIVATE_SYNTHETIC_DIAGNOSTIC"));
    const result = await renderLanding();
    expect(result.type).toBe(DonatePageView);
    expect(result.props.choices).toEqual([]);
    expect(result.props.appealsUnavailable).toBe(true);
    expect(result.props.fundGivingEnabled).toBe(true);
    expect(getDonationCheckoutRemainingAmount).not.toHaveBeenCalled();
    expect(logServerError).toHaveBeenCalledExactlyOnceWith("donation.reviewed_appeals_unavailable");
  });

  it("distinguishes a successful empty lookup from an unavailable lookup", async () => {
    vi.mocked(getReviewedDonationPageData).mockResolvedValueOnce([]);
    const result = await renderLanding();
    expect(result.props.choices).toEqual([]);
    expect(result.props.appealsUnavailable).toBe(false);
    expect(logServerError).not.toHaveBeenCalled();
  });
});
