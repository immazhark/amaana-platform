import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { annualFinanceControlTotals, annualFinanceCrossCsv, annualFinanceCsv, financeReviewPeriod, loadAnnualFinanceBreakdown } from "@/lib/annual-finance-review";
import { formatINR } from "@/lib/appeals";
import { getFundsLedger } from "@/lib/funds-ledger";
import { loadTaleemSponsorshipReport } from "@/lib/taleem-sponsorship-report";
import { summarizeTaleemSponsorship } from "@/lib/taleem-sponsorship-export";
import { formatDonationReportINR } from "@/lib/donation-reconciliation-totals";
import { TALEEM_CATALOGUE } from "@/content/taleem-catalogue";
import { prisma } from "@/lib/prisma";
import { logServerError } from "@/lib/server-log";
import { APPEAL_BUCKET, type PoolTotals } from "@/lib/giving-funds";

export const dynamic = "force-dynamic";

const rupees = (paise: number) => formatINR(paise / 100);
const ZAKAT_LABEL = { ACCEPTED: "Zakat accepted", NOT_ACCEPTED: "Zakat not accepted", UNDER_REVIEW: "Zakat under review" } as const;
const CHANNEL_LABEL = { RAZORPAY: "Razorpay", DIRECT_UPI: "Direct UPI", BANK_TRANSFER: "Bank transfer" } as const;
const EMPTY: PoolTotals = { receivedPaise: 0, pendingPaise: 0, refundedPaise: 0, spentPaise: 0, publishedSpentPaise: 0, balancePaise: 0 };

type Props = { searchParams: Promise<{ fy?: string | string[]; taleemFy?: string | string[] }> };

export default async function FundsLedgerPage({ searchParams }: Props) {
  await requirePermission("donation.view");
  const { fy, taleemFy } = await searchParams;
  const period = financeReviewPeriod(fy);
  const sponsorshipYear = typeof taleemFy === "string" && period.labels.includes(taleemFy) ? taleemFy : "all";
  const sponsorshipPeriod = sponsorshipYear === "all" ? undefined : financeReviewPeriod(sponsorshipYear);
  const [ledger, sponsorshipReport, annualReport] = await Promise.all([
    getFundsLedger().catch(() => {
      logServerError("finance.funds_ledger_unavailable");
      return null;
    }),
    loadTaleemSponsorshipReport(prisma, sponsorshipPeriod).then(rows => ({ rows, ...summarizeTaleemSponsorship(sponsorshipYear, rows) })).catch(() => {
      logServerError("finance.taleem_report_unavailable");
      return null;
    }),
    loadAnnualFinanceBreakdown(prisma, period).then(report => ({
      ...report, totals: annualFinanceControlTotals(report.destinations),
    })).catch(() => {
      logServerError("finance.annual_report_unavailable");
      return null;
    }),
  ]);
  const annual = annualReport?.destinations ?? [];
  const channels = annualReport?.channels ?? [];
  const byDestinationAndChannel = annualReport?.byDestinationAndChannel ?? [];
  const funds = ledger?.funds ?? [];
  const byFund = ledger?.byFund;
  const fundNames = new Map(funds.map(fund => [fund.slug, fund.name]));
  const sponsorships = sponsorshipReport?.rows ?? null;
  const sponsorshipCsvHref = sponsorshipReport ? "data:text/csv;charset=utf-8," + encodeURIComponent(sponsorshipReport.csv) : undefined;
  const csvHref = annualReport ? "data:text/csv;charset=utf-8," + encodeURIComponent(annualFinanceCsv(period.label, annual)) : undefined;
  const crossCsvHref = annualReport ? "data:text/csv;charset=utf-8," + encodeURIComponent(annualFinanceCrossCsv(period.label, byDestinationAndChannel)) : undefined;
  const appealTotals = byFund?.[APPEAL_BUCKET]?.total ?? EMPTY;
  return <>
    <div className="admin-heading">
      <div>
        <p className="eyebrow">Funds ledger</p>
        <h1>Where the money belongs</h1>
        <p><Link href="/admin/funds/spending">Record and publish where money was spent</Link>  · <Link href="/admin/funds/batches">Donor distribution status</Link> · <Link href="/admin/funds/manage">Manage funds</Link> · <Link href="/admin/funds/campaigns">Seasonal campaigns</Link></p>
        <p className="muted">All giving reaches one bank account; this ledger separates it by fund. Received means verified and net of refunds. Transfers awaiting bank verification are shown separately and are never counted as received. Balance is received minus recorded spending.</p>
      </div>
    </div>
    {!ledger ? <section className="admin-card" aria-labelledby="ledger-unavailable-heading"><h2 id="ledger-unavailable-heading">All-time funds and Zakat ledger</h2><p role="status">All-time ledger temporarily unavailable. No balance, fund or Zakat totals are shown for this ledger. Independently available financial-year and sponsorship reports remain below.</p></section> : <>
    <section className="admin-card" aria-labelledby="zakat-account-heading">
      <p className="eyebrow">Zakat account</p>
      <h2 id="zakat-account-heading">All Zakat received, across every fund and appeal</h2>
      <div className="card-grid">
        <article className="card"><strong>{rupees(ledger.zakatAccount.receivedPaise)}</strong><p>Verified Zakat received (net of refunds)</p></article>
        <article className="card"><strong>{rupees(ledger.zakatAccount.pendingPaise)}</strong><p>Zakat awaiting verification</p></article>
        <article className="card"><strong>{rupees(ledger.zakatAccount.spentPaise)}</strong><p>Zakat disbursed from funds</p></article>
        <article className="card"><strong>{rupees(ledger.zakatAccount.balancePaise)}</strong><p>Zakat balance still to distribute</p></article>
      </div>
    </section>
    <section className="admin-card" aria-labelledby="fund-ledger-heading">
      <h2 id="fund-ledger-heading">By fund</h2>
      <table className="admin-table">
        <thead><tr><th scope="col">Fund</th><th scope="col">Received</th><th scope="col">Awaiting verification</th><th scope="col">Spent</th><th scope="col">Balance</th><th scope="col">Zakat balance</th></tr></thead>
        <tbody>
          {funds.map(fund => {
            const totals = byFund?.[fund.id];
            return <tr key={fund.id}>
              <th scope="row">{fund.name}<br /><small>{ZAKAT_LABEL[fund.zakatPolicy]} · {fund.status}</small></th>
              <td>{rupees(totals?.total.receivedPaise ?? 0)}</td>
              <td>{rupees(totals?.total.pendingPaise ?? 0)}</td>
              <td>{rupees(totals?.total.spentPaise ?? 0)}</td>
              <td>{rupees(totals?.total.balancePaise ?? 0)}</td>
              <td>{rupees(totals?.zakat.balancePaise ?? 0)}</td>
            </tr>;
          })}
          <tr>
            <th scope="row">Appeals (case-specific)<br /><small>Tracked per appeal</small></th>
            <td>{rupees(appealTotals.receivedPaise)}</td>
            <td>{rupees(appealTotals.pendingPaise)}</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
          </tr>
        </tbody>
      </table>
    </section>
    </>}
    <section className="admin-card" aria-labelledby="annual-finance-heading">
      <h2 id="annual-finance-heading">Financial-year reconciliation review</h2>
      <p className="muted">Private application-record extract for accountant review. Indian financial year: 1 April to 31 March. Receipts are grouped by capture date; refunds are cumulative principal refunds as currently recorded for those receipts, not refund-date cash flows. Pending claims are grouped by creation date and are not receipts. Spending uses the recorded financial year; drafts and published entries are separate, voids excluded. Appeal spending and offline historical records are not included. Missing capture dates are excluded. These are not bank statements, statutory tax filings, audited accounts or tax certificates.</p>
      <form action="/admin/funds" method="get" className="form-grid" aria-label="Select reconciliation financial year">
        <input type="hidden" name="taleemFy" value={sponsorshipYear} />
        <div className="field"><label htmlFor="finance-fy">Financial year</label><select id="finance-fy" name="fy" defaultValue={period.label}>{period.labels.map(label => <option key={label} value={label}>{label}</option>)}</select></div>
        <div className="field"><button type="submit" className="button">Review year</button></div>
      </form>
      {!annualReport ? <p role="status">Financial-year report temporarily unavailable. No totals or CSV are shown for this report; other available ledger sections are independent.</p> : annual.length === 0 ? <p>No matching application records for {period.label}. This does not establish zero foundation activity.</p> : <>
        <p><a className="button" href={csvHref} download={`amaana-application-finance-review-${period.label}.csv`}>Download aggregate CSV for review</a></p>
        <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Financial-year destination totals">
          <table className="admin-table">
            <thead><tr><th scope="col">Destination / pool</th><th scope="col">Gross verified</th><th scope="col">Cumulative principal refunded</th><th scope="col">Retained principal</th><th scope="col">Pending claims</th><th scope="col">Pending amount</th><th scope="col">Fund drafts</th><th scope="col">Fund published spending</th></tr></thead>
            <tbody>{annual.map(row => <tr key={JSON.stringify([row.destination, row.fundSlug, row.pool])}>
              <th scope="row">{row.destination === "appeals" ? "Appeals (combined)" : fundNames.get(row.fundSlug ?? "") ?? row.fundSlug ?? "Unknown fund"}<br /><small>{row.pool === "ZAKAT" ? "Zakat" : "Non-Zakat"}</small></th>
              <td>{formatDonationReportINR(row.grossPaise / 100)}</td><td>{formatDonationReportINR(row.refundedPaise / 100)}</td><td>{formatDonationReportINR(row.retainedPaise / 100)}</td><td>{row.pendingCount}</td><td>{formatDonationReportINR(row.pendingPaise / 100)}</td>
              <td>{row.destination === "fund" ? formatDonationReportINR(row.draftPaise / 100) : "—"}</td><td>{row.destination === "fund" ? formatDonationReportINR(row.publishedPaise / 100) : "—"}</td>
            </tr>)}</tbody>
            <tfoot><tr><th scope="row">All destinations · control total</th><td>{formatDonationReportINR(annualReport.totals.grossPaise / 100)}</td><td>{formatDonationReportINR(annualReport.totals.refundedPaise / 100)}</td><td>{formatDonationReportINR(annualReport.totals.retainedPaise / 100)}</td><td>{annualReport.totals.pendingCount}</td><td>{formatDonationReportINR(annualReport.totals.pendingPaise / 100)}</td><td>{formatDonationReportINR(annualReport.totals.draftPaise / 100)}</td><td>{formatDonationReportINR(annualReport.totals.publishedPaise / 100)}</td></tr></tfoot>
          </table>
        </div>
        <p className="muted">Control totals sum the destination rows once. Spending includes recorded fund entries only; the totals are not bank balances or a complete cash-flow statement.</p>
      </>}
    </section>
    <section className="admin-card" aria-labelledby="annual-channel-heading">
      <h2 id="annual-channel-heading">Payment channels · FY {period.label}</h2>
      <p className="muted">The same financial-year receipt and pending-claim snapshot, grouped by payment channel rather than destination. Spending is not attributed to a channel. These are application records, not settlement or bank statements; pending claims are not receipts.</p>
      {!annualReport ? <p role="status">Payment-channel report temporarily unavailable.</p> : channels.length === 0 ? <p>No matching receipt or direct claim records for this year. This does not establish zero foundation activity.</p> : <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Financial-year payment channel reconciliation">
        <table className="admin-table">
          <thead><tr><th scope="col">Payment channel</th><th scope="col">Gross verified</th><th scope="col">Cumulative principal refunded</th><th scope="col">Retained principal</th><th scope="col">Pending claims</th><th scope="col">Pending amount</th></tr></thead>
          <tbody>{channels.map(row => <tr key={row.paymentMethod}><th scope="row">{CHANNEL_LABEL[row.paymentMethod]}</th><td>{formatDonationReportINR(row.grossPaise / 100)}</td><td>{formatDonationReportINR(row.refundedPaise / 100)}</td><td>{formatDonationReportINR(row.retainedPaise / 100)}</td><td>{row.pendingCount}</td><td>{formatDonationReportINR(row.pendingPaise / 100)}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>
    <section className="admin-card" aria-labelledby="annual-cross-heading">
      <h2 id="annual-cross-heading">Payment-channel reconciliation by destination and pool</h2>
      <p className="muted">FY {period.label}. Use this joint breakdown to match the destination and channel summaries above. These rows represent the same receipts and claims, not additional income. No spending, bank credit or settlement is inferred.</p>
      {!annualReport ? <p role="status">Destination and channel report temporarily unavailable.</p> : byDestinationAndChannel.length === 0 ? <p>No matching receipt or claim intersections for this year.</p> : <>
        <p><a className="button" href={crossCsvHref} download={`amaana-application-channel-review-${period.label}.csv`}>Download destination and channel CSV</a></p>
        <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Financial-year destination and channel reconciliation">
          <table className="admin-table">
            <thead><tr><th scope="col">Destination / pool</th><th scope="col">Channel</th><th scope="col">Gross verified</th><th scope="col">Cumulative principal refunded</th><th scope="col">Retained principal</th><th scope="col">Pending claims</th><th scope="col">Pending amount</th></tr></thead>
            <tbody>{byDestinationAndChannel.map(row => <tr key={JSON.stringify([row.destination, row.fundSlug, row.pool, row.paymentMethod])}>
              <th scope="row">{row.destination === "appeals" ? "Appeals (combined)" : fundNames.get(row.fundSlug ?? "") ?? row.fundSlug ?? "Unknown fund"}<br /><small>{row.pool === "ZAKAT" ? "Zakat" : "Non-Zakat"}</small></th>
              <td>{CHANNEL_LABEL[row.paymentMethod]}</td><td>{formatDonationReportINR(row.grossPaise / 100)}</td><td>{formatDonationReportINR(row.refundedPaise / 100)}</td><td>{formatDonationReportINR(row.retainedPaise / 100)}</td><td>{row.pendingCount}</td><td>{formatDonationReportINR(row.pendingPaise / 100)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </section>
    <section className="admin-card" aria-labelledby="taleem-report-heading">
      <h2 id="taleem-report-heading">Taleem sponsorship reconciliation</h2>
      <form action="/admin/funds" method="get" className="form-grid" aria-label="Select Taleem sponsorship reporting period">
        <input type="hidden" name="fy" value={period.label} />
        <div className="field"><label htmlFor="taleem-fy">Sponsorship reporting period</label><select id="taleem-fy" name="taleemFy" defaultValue={sponsorshipYear}><option value="all">All recorded dates</option>{period.labels.map(label => <option key={label} value={label}>FY {label}</option>)}</select></div>
        <div className="field"><button type="submit" className="button">Review sponsorship period</button></div>
      </form>
      <p><strong>{sponsorshipPeriod ? `FY ${sponsorshipPeriod.label}` : "All recorded dates"}</strong></p>
      <p className="muted">Programme-level gifts grouped by their original monthly rate and rate version. In a selected financial year, verified gifts use capture dates and pending claims use creation dates; missing capture dates are excluded. Refunds are cumulative for the selected gifts, not refund-date cash flows. Verified records include subsequently refunded gifts. Pending claims are not receipts. These amounts are not student assignments, fee obligations or recurring payment mandates. A quoted unit-month is one unit for one month at the recorded rate. Retained rate equivalents divide the retained principal of the cohort by that historical rate, with the exact remainder shown separately. They are arithmetic only, not allocated places, unspent balances, fee coverage dates or available sponsorship capacity.</p>
      {sponsorships === null ? <p role="status">Taleem sponsorship report temporarily unavailable. No sponsorship totals are shown.</p> : sponsorships.length === 0 ? <p>{sponsorshipPeriod ? `No matching verified sponsorship gifts or pending claims for FY ${sponsorshipPeriod.label}.` : "No verified sponsorship gifts or pending claims recorded."}</p> : <>
        <p><a className="button" href={sponsorshipCsvHref} download={`amaana-taleem-sponsorship-review-${sponsorshipYear}.csv`}>Download sponsorship reconciliation CSV</a></p>
        <div className="admin-table-wrap" role="region" aria-label="Taleem sponsorship totals" tabIndex={0}>
        <table className="admin-table">
          <thead><tr><th scope="col">Programme and recorded rate</th><th scope="col">Verified records</th><th scope="col">Gross verified</th><th scope="col">Principal refunded</th><th scope="col">Net retained</th><th scope="col">Pending claims</th><th scope="col">Pending amount</th><th scope="col">Verified quoted unit-months</th><th scope="col">Retained whole rate equivalents</th><th scope="col">Retained remainder</th><th scope="col">Pending quoted unit-months</th></tr></thead>
          <tbody>{sponsorships.map(row => <tr key={JSON.stringify([row.programme, row.monthlyRate, row.rateVersion])}>
            <th scope="row">{TALEEM_CATALOGUE.programmes.find(programme => programme.id === row.programme)?.name ?? row.programme}<br /><small>{formatDonationReportINR(row.monthlyRate)} per unit/month · {row.rateVersion}</small></th>
            <td>{row.verifiedCount}</td><td>{formatDonationReportINR(row.grossCaptured)}</td><td>{formatDonationReportINR(row.principalRefunded)}</td><td>{formatDonationReportINR(row.netRetained)}</td><td>{row.pendingCount}</td><td>{formatDonationReportINR(row.pendingAmount)}</td><td>{row.verifiedQuotedUnitMonths}</td><td>{row.retainedWholeUnitMonths}</td><td>{formatDonationReportINR(row.retainedRemainder)}</td><td>{row.pendingQuotedUnitMonths}</td>
          </tr>)}</tbody>
          {sponsorshipReport && <tfoot><tr><th scope="row">All cohorts · control total</th><td>{sponsorshipReport.totals.verifiedCount}</td><td>{formatDonationReportINR(sponsorshipReport.totals.grossPaise / 100)}</td><td>{formatDonationReportINR(sponsorshipReport.totals.refundedPaise / 100)}</td><td>{formatDonationReportINR(sponsorshipReport.totals.retainedPaise / 100)}</td><td>{sponsorshipReport.totals.pendingCount}</td><td>{formatDonationReportINR(sponsorshipReport.totals.pendingPaise / 100)}</td><td colSpan={4}>Not summed across programmes and historical rates</td></tr></tfoot>}
        </table>
      </div>
      <p className="muted">Control totals sum the displayed cohorts once; they are not additional income or an accountant-approved statement. The export includes the reporting scope and historical rate for each cohort, with no donor or learner identities.</p>
      </>}
    </section>
  </>;
}
