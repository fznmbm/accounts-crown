import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useFeature } from "../context/LicenceContext";
import PageHeader from "../components/PageHeader";
import MetricCard from "../components/MetricCard";
import {
  fmt,
  MONTHS_SHORT,
  YEARS,
  currentYear,
  cleanNum,
  getAllocTotalCost,
  isBeforeBooks,
  clientLabelOf,
} from "../lib/utils";
import { getMonthMoney } from "../lib/money";
import { monthCosts } from "../lib/payroll";
import { monthEstimate, homeMileageSettings } from "../lib/homeMileage";

// ── CSV helpers ──────────────────────────────────────────────────────────────
function downloadCSV(filename, rows) {
  const escape = (v) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = rows.map((r) => r.map(escape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

function exportMonthlyPL(monthly, year, clientLabel = "Client", withCosts) {
  const header = [
    "Month",
    "Invoiced",
    `${clientLabel} Received`,
    "Net (ex-VAT)",
    "VAT Invoiced",
    "Staff Cost Earned",
    "Earned Profit",
    "Margin %",
    ...(withCosts ? ["Company Costs", "Payroll", "Net Profit"] : []),
  ];
  const rows = monthly.map((m) => [
    MONTHS_SHORT[m.i],
    m.invoiced.toFixed(2),
    m.received.toFixed(2),
    m.netInv.toFixed(2),
    m.vatColl.toFixed(2),
    m.staffCost.toFixed(2),
    m.profit.toFixed(2),
    m.margin !== null ? m.margin.toFixed(1) + "%" : "",
    ...(withCosts
      ? [m.expCost.toFixed(2), m.payCost.toFixed(2), m.netProfit.toFixed(2)]
      : []),
  ]);
  downloadCSV(`pl-${year}.csv`, [header, ...rows]);
}

function exportVAT(quarters, year) {
  const header = ["Quarter", "Net (ex-VAT)", "VAT @ 20%", "Gross (inc-VAT)"];
  const rows = quarters.map((q) => [
    q.label,
    q.net.toFixed(2),
    q.vat.toFixed(2),
    q.gross.toFixed(2),
  ]);
  downloadCSV(`vat-${year}.csv`, [header, ...rows]);
}

function exportInvoices(invoices, year) {
  const inv = invoices.filter((x) => x.year === year);
  const header = [
    "Invoice #",
    "Route",
    "Route Name",
    "PO Number",
    "Month",
    "Year",
    "Days",
    "Unit Price",
    "Net",
    "VAT",
    "Total",
    "Paid",
    "Status",
  ];
  const rows = inv.map((x) => [
    x.invoiceNumber,
    x.routeNumber,
    x.routeName,
    x.poNumber,
    MONTHS_SHORT[x.month],
    x.year,
    x.daysWorked,
    x.unitPrice?.toFixed(2),
    x.netTotal?.toFixed(2),
    x.vat?.toFixed(2),
    x.total?.toFixed(2),
    x.paidAmount?.toFixed(2),
    x.status,
  ]);
  downloadCSV(`invoices-${year}.csv`, [header, ...rows]);
}

function exportStaffPayments(payments, staff, year) {
  const pays = payments.filter((p) => p.year === year);
  const getName = (p) =>
    p.isExternal
      ? p.externalName || "External"
      : staff.find((s) => s.id === p.staffId)?.name || "Unknown";
  const header = [
    "Staff",
    "Date",
    "For Month",
    "Type",
    "Reference",
    "Amount",
    "External",
  ];
  const rows = pays.map((p) => [
    getName(p),
    p.date,
    `${MONTHS_SHORT[p.month]} ${p.year}`,
    p.type,
    p.reference || "",
    p.amount.toFixed(2),
    p.isExternal ? "Yes" : "No",
  ]);
  downloadCSV(`staff-payments-${year}.csv`, [header, ...rows]);
}

// const cleanNum = (n) =>
//   String(n || "")
//     .replace(/^route\s+/i, "")
//     .trim();

// ── Component ────────────────────────────────────────────────────────────────
export default function Reports() {
  // Company Accounts add-on: VAT lives on its own page
  const accountsOn = useFeature("accounts");
  const {
    invoices,
    payments,
    staff,
    routes,
    allocations,
    billingRecipients,
    remittances = [],

    settings,
    expenses = [],
    payrollRuns = [],
    householdBills = [],
    mileageTrips = [],
  } = useApp();
  const showHmEst = accountsOn && homeMileageSettings(settings).showEstimates;

  const clientLabel = clientLabelOf(billingRecipients);
  const [exportOpen, setExportOpen] = useState(false); // tap-to-open menu
  const [year, setYear] = useState(() => {
    const s = localStorage.getItem("reports_year");
    return s !== null ? parseInt(s) : currentYear();
  });

  // Invoices that count: replaced (superseded) ones are left out.
  // Credit notes stay in — they're negative, so they take money off.
  const liveInvoices = invoices.filter((x) => !x.isRevised);
  // Books start: months before it pre-date the app, so they're left out of
  // profit (their invoices still show in Outstanding invoices below)
  const inBooks = (x) => !isBeforeBooks(settings, x.month, x.year);
  const booksInvoices = liveInvoices.filter(inBooks);
  const booksAllocations = allocations.filter(inBooks);

  // Monthly P&L — the same calculation as the Dashboard (lib/money.js):
  // earned profit = invoiced net of VAT minus staff cost earned
  const monthly = Array.from({ length: 12 }, (_, i) => {
    if (isBeforeBooks(settings, i, year))
      return {
        i,
        beforeBooks: true,
        hmEst: null,
        expCost: 0,
        payCost: 0,
        netProfit: 0,
        invoiced: 0,
        netInv: 0,
        vatColl: 0,
        received: 0,
        staffCost: 0,
        profit: 0,
        margin: null,
      };
    const m = getMonthMoney({
      month: i,
      year,
      invoices,
      remittances,
      allocations,
      payments,
    });
    // Company Accounts: expenses and payroll come off as well (P2-14)
    const c = accountsOn
      ? monthCosts({ month: i, year, expenses, payrollRuns, settings })
      : { expenses: 0, payroll: 0 };
    // Home & mileage estimate (greyed, not taken off profit) — P2-13
    const est = accountsOn
      ? monthEstimate({
          month: i,
          year,
          bills: householdBills,
          trips: mileageTrips,
          settings,
        })
      : null;
    return {
      hmEst: est,
      expCost: c.expenses,
      payCost: c.payroll,
      netProfit: m.earnedProfit - c.expenses - c.payroll,
      i,
      invoiced: m.invoicedGross,
      netInv: m.netIncome,
      vatColl: m.vatInvoiced,
      received: m.received,
      staffCost: m.staffCost,
      profit: m.earnedProfit,
      margin: m.margin,
    };
  });

  const totals = monthly.reduce(
    (a, m) => ({
      invoiced: a.invoiced + m.invoiced,
      netInv: a.netInv + m.netInv,
      vatColl: a.vatColl + m.vatColl,
      received: a.received + m.received,
      staffCost: a.staffCost + m.staffCost,
      profit: a.profit + m.profit,
      expCost: a.expCost + m.expCost,
      payCost: a.payCost + m.payCost,
      netProfit: a.netProfit + m.netProfit,
      hmEst: a.hmEst + (m.hmEst || 0),
    }),
    {
      hmEst: 0,
      expCost: 0,
      payCost: 0,
      netProfit: 0,
      invoiced: 0,
      netInv: 0,
      vatColl: 0,
      received: 0,
      staffCost: 0,
      profit: 0,
    },
  );
  const totMargin =
    totals.netInv > 0 ? (totals.profit / totals.netInv) * 100 : null;

  // Route P&L — uses allocations for accurate staff cost per route

  const routeReport = routes
    .map((r) => {
      const inv = booksInvoices.filter(
        (x) =>
          cleanNum(x.routeNumber) === cleanNum(r.number) && x.year === year,
      );
      const alloc = booksAllocations.filter(
        (a) =>
          cleanNum(a.routeNumber) === cleanNum(r.number) && a.year === year,
      );

      const real = inv.filter((x) => x.type !== "credit_note");
      const invoiced = inv.reduce((s, x) => s + (x.total || 0), 0);
      const received = real.reduce((s, x) => s + (x.paidAmount || 0), 0);
      const netInv = inv.reduce((s, x) => s + (x.netTotal || 0), 0);
      const totalDays = real.reduce((s, x) => s + (x.daysWorked || 0), 0);

      // Staff cost from allocations — uses coverEntries for multiple cover drivers
      const totalStaffCost = alloc.reduce(
        (s, a) => s + getAllocTotalCost(a),
        0,
      );

      // Earned profit = invoiced net of VAT minus staff cost earned
      // (same rule as the monthly P&L and the Dashboard)
      const routeProfit = netInv - totalStaffCost;
      const margin = netInv > 0 ? (routeProfit / netInv) * 100 : null;

      return {
        ...r,
        invoiced,
        received,
        netInv,
        totalDays,
        invoiceCount: real.length,
        totalStaffCost,
        routeProfit,
        margin,
      };
    })
    .filter((r) => r.invoiced > 0)
    .sort((a, b) => b.invoiced - a.invoiced);

  // Staff breakdown
  const staffReport = staff
    .map((s) => ({
      ...s,
      total: payments
        .filter((p) => p.staffId === s.id && p.year === year)
        .reduce((sum, p) => sum + p.amount, 0),
      count: payments.filter((p) => p.staffId === s.id && p.year === year)
        .length,
    }))
    .sort((a, b) => b.total - a.total);

  // External/one-off payments grouped by name
  const externalReport = Object.values(
    payments
      .filter((p) => p.isExternal && p.year === year && p.externalName)
      .reduce((acc, p) => {
        const key = p.externalName;
        if (!acc[key]) acc[key] = { name: key, total: 0, count: 0 };
        acc[key].total += p.amount;
        acc[key].count += 1;
        return acc;
      }, {}),
  ).sort((a, b) => b.total - a.total);

  // VAT by quarter
  const quarters = [
    { label: "Q1 (Jan–Mar)", months: [0, 1, 2] },
    { label: "Q2 (Apr–Jun)", months: [3, 4, 5] },
    { label: "Q3 (Jul–Sep)", months: [6, 7, 8] },
    { label: "Q4 (Oct–Dec)", months: [9, 10, 11] },
  ].map((q) => {
    const inv = booksInvoices.filter(
      (x) => q.months.includes(x.month) && x.year === year,
    );
    return {
      ...q,
      net: inv.reduce((s, x) => s + (x.netTotal || 0), 0),
      vat: inv.reduce((s, x) => s + (x.vat || 0), 0),
      gross: inv.reduce((s, x) => s + (x.total || 0), 0),
    };
  });

  const pct = (n) => (n === null ? "—" : `${n.toFixed(1)}%`);
  const dash = (n) => (n === 0 ? "—" : fmt(n));

  // ── Aged debtor report ───────────────────────────────────────────────────
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const agedDebtors = liveInvoices
    .filter(
      (x) =>
        x.type !== "credit_note" && (x.total || 0) - (x.paidAmount || 0) > 0.01,
    )
    .map((x) => {
      const outstanding = (x.total || 0) - (x.paidAmount || 0);
      const invoiceDate = x.invoiceDate
        ? new Date(x.invoiceDate)
        : new Date(x.year, x.month, 1);
      const daysOld = Math.floor((today - invoiceDate) / 86400000);
      const bucket =
        daysOld <= 30
          ? "0–30"
          : daysOld <= 60
            ? "31–60"
            : daysOld <= 90
              ? "61–90"
              : "90+";
      return { ...x, outstanding, daysOld, bucket };
    })
    .sort((a, b) => b.daysOld - a.daysOld);

  const agedBuckets = ["0–30", "31–60", "61–90", "90+"].map((label) => {
    const items = agedDebtors.filter((x) => x.bucket === label);
    return {
      label,
      count: items.length,
      total: items.reduce((s, x) => s + x.outstanding, 0),
    };
  });
  const totalOutstanding = agedDebtors.reduce((s, x) => s + x.outstanding, 0);

  // ── Shared classes ──
  const theadBg = "thead-row";
  const tfootBg = "tfoot-row";
  const divRow = "divide-y divide-gray-100 dark:divide-gray-700";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Reports"
        subtitle="Annual P&L, VAT summary and route profitability"
        actions={
          <div className="flex items-center gap-2">
            <select
              className="input w-28"
              value={year}
              onChange={(e) => {
                const v = Number(e.target.value);
                setYear(v);
                localStorage.setItem("reports_year", v);
              }}
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            {/* Export dropdown */}
            {/* Opens on tap/click — a hover-only menu can't be used on phones */}
            <div className="relative">
              <button
                className="btn-secondary"
                onClick={() => setExportOpen((v) => !v)}
                aria-expanded={exportOpen}
              >
                ↓ Export CSV
              </button>
              {exportOpen && (
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setExportOpen(false)}
                  aria-hidden="true"
                />
              )}
              <div
                className={`absolute right-0 top-full mt-1 w-56 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg dark:shadow-black/30 py-1 z-20 ${exportOpen ? "block" : "hidden"}`}
              >
                {[
                  {
                    label: "Monthly P&L",
                    fn: () => exportMonthlyPL(monthly, year, clientLabel),
                  },
                  ...(accountsOn
                    ? []
                    : [
                        {
                          label: "VAT summary",
                          fn: () => exportVAT(quarters, year),
                        },
                      ]),
                  {
                    label: "All invoices",
                    fn: () => exportInvoices(invoices, year),
                  },
                  {
                    label: "Staff payments",
                    fn: () => exportStaffPayments(payments, staff, year),
                  },
                ].map(({ label, fn }) => (
                  <button
                    key={label}
                    onClick={() => {
                      fn();
                      setExportOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        }
      />

      <div className="page-body">
        {/* Annual KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <MetricCard
            label={`${year} invoiced`}
            value={fmt(totals.invoiced)}
            color="blue"
          />
          <MetricCard
            label={`${clientLabel} received`}
            value={fmt(totals.received)}
            color="green"
          />
          <MetricCard label="Net (ex-VAT)" value={fmt(totals.netInv)} />
          <MetricCard
            label="VAT invoiced"
            value={fmt(totals.vatColl)}
            color="blue"
          />
          <MetricCard
            label="Staff cost earned"
            value={fmt(totals.staffCost)}
            color="amber"
          />
          <MetricCard
            label="Earned profit"
            value={fmt(totals.profit)}
            color={totals.profit >= 0 ? "green" : "red"}
            sub={
              totMargin !== null ? `${totMargin.toFixed(1)}% margin` : undefined
            }
          />
          {accountsOn && (
            <MetricCard
              label="Net profit (after costs)"
              value={fmt(totals.netProfit)}
              color={totals.netProfit >= 0 ? "green" : "red"}
              sub={`Costs ${fmt(totals.expCost)} · payroll ${fmt(totals.payCost)}${showHmEst ? ` · home & mileage est. ${fmt(totals.hmEst)} not included` : ""}`}
            />
          )}
        </div>

        {/* Monthly P&L */}
        <div className="card overflow-hidden">
          <div className="card-section flex items-center justify-between">
            <h3 className="section-title">Monthly P&L — {year}</h3>
            <button
              className="btn-ghost text-xs"
              onClick={() =>
                exportMonthlyPL(monthly, year, clientLabel, accountsOn)
              }
            >
              ↓ CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className={theadBg}>
                  {[
                    "Month",
                    "Invoiced",
                    `${clientLabel} received`,
                    "Net (ex-VAT)",
                    "VAT",
                    "Staff cost",
                    "Earned profit",
                    "Margin",
                    ...(accountsOn
                      ? ["Company costs", "Payroll", "Net profit"]
                      : []),
                    ...(showHmEst ? ["Home & mileage (est.)"] : []),
                  ].map((h, i) => (
                    <th key={h} className={i === 0 ? "th" : "th-r"}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={divRow}>
                {monthly.map((m) => (
                  <tr
                    key={m.i}
                    className={`tr ${m.invoiced === 0 && m.staffCost === 0 ? "opacity-30" : ""}`}
                  >
                    <td className="td font-medium">
                      {MONTHS_SHORT[m.i]}
                      {m.beforeBooks && (
                        <span className="block text-[10px] font-normal text-gray-400">
                          before books
                        </span>
                      )}
                    </td>
                    <td className="td-r text-gray-600 dark:text-gray-400">
                      {dash(m.invoiced)}
                    </td>
                    <td className="td-r font-medium text-green-700 dark:text-green-400">
                      {dash(m.received)}
                    </td>
                    <td className="td-r text-gray-600 dark:text-gray-400">
                      {dash(m.netInv)}
                    </td>
                    <td className="td-r text-gray-400 dark:text-gray-500">
                      {dash(m.vatColl)}
                    </td>
                    <td className="td-r text-gray-700 dark:text-gray-300">
                      {dash(m.staffCost)}
                    </td>
                    <td
                      className={`td-r font-semibold ${m.profit > 0 ? "text-green-700 dark:text-green-400" : m.profit < 0 ? "text-red-600 dark:text-red-400" : "text-gray-400 dark:text-gray-500"}`}
                    >
                      {m.invoiced !== 0 || m.staffCost > 0
                        ? fmt(m.profit)
                        : "—"}
                    </td>
                    <td className="td-r text-gray-500 dark:text-gray-400">
                      {m.netInv > 0 ? pct(m.margin) : "—"}
                    </td>
                    {accountsOn && (
                      <>
                        <td className="td-r text-gray-700 dark:text-gray-300">
                          {dash(m.expCost)}
                        </td>
                        <td className="td-r text-gray-700 dark:text-gray-300">
                          {dash(m.payCost)}
                        </td>
                        <td
                          className={`td-r font-semibold ${m.netProfit > 0 ? "text-green-700 dark:text-green-400" : m.netProfit < 0 ? "text-red-600 dark:text-red-400" : "text-gray-400 dark:text-gray-500"}`}
                        >
                          {m.invoiced !== 0 ||
                          m.staffCost > 0 ||
                          m.expCost ||
                          m.payCost
                            ? fmt(m.netProfit)
                            : "—"}
                        </td>
                      </>
                    )}
                    {showHmEst && (
                      <td className="td-r italic text-gray-400 dark:text-gray-500">
                        {m.hmEst == null ? "—" : fmt(m.hmEst)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={tfootBg}>
                  <td className="td font-bold text-gray-900 dark:text-gray-100">
                    Total
                  </td>
                  <td className="td-r font-semibold">{fmt(totals.invoiced)}</td>
                  <td className="td-r font-semibold text-green-700 dark:text-green-400">
                    {fmt(totals.received)}
                  </td>
                  <td className="td-r font-semibold">{fmt(totals.netInv)}</td>
                  <td className="td-r font-semibold text-gray-500 dark:text-gray-400">
                    {fmt(totals.vatColl)}
                  </td>
                  <td className="td-r font-semibold">
                    {fmt(totals.staffCost)}
                  </td>
                  <td
                    className={`td-r font-bold ${totals.profit >= 0 ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
                  >
                    {fmt(totals.profit)}
                  </td>
                  <td className="td-r font-semibold text-gray-600 dark:text-gray-400">
                    {pct(totMargin)}
                  </td>
                  {accountsOn && (
                    <>
                      <td className="td-r font-semibold">
                        {fmt(totals.expCost)}
                      </td>
                      <td className="td-r font-semibold">
                        {fmt(totals.payCost)}
                      </td>
                      <td
                        className={`td-r font-bold ${totals.netProfit >= 0 ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
                      >
                        {fmt(totals.netProfit)}
                      </td>
                    </>
                  )}
                  {showHmEst && (
                    <td className="td-r italic text-gray-400 dark:text-gray-500">
                      {fmt(totals.hmEst)}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Route P&L */}
        {routeReport.length > 0 && (
          <div className="card overflow-hidden">
            <div className="card-section flex items-center justify-between">
              <h3 className="section-title">Route profitability — {year}</h3>
            </div>
            <table className="min-w-full text-sm">
              <thead>
                <tr className={theadBg}>
                  <th className="th">Route</th>
                  <th className="th">School</th>
                  <th className="th-r">Days</th>
                  <th className="th-r">Net (ex-VAT)</th>
                  <th className="th-r">Staff cost</th>
                  <th className="th-r">Profit</th>
                  <th className="th-r">Margin</th>
                </tr>
              </thead>
              <tbody className={divRow}>
                {routeReport.map((r) => (
                  <tr key={r.id} className="tr">
                    <td className="td min-w-[9rem]">
                      <p className="font-semibold text-gray-900 dark:text-gray-100">
                        Route {cleanNum(r.number)}
                      </p>
                      <p className="muted">{r.name}</p>
                    </td>
                    <td className="td text-gray-500 dark:text-gray-400 text-xs">
                      {r.school || "—"}
                    </td>
                    <td className="td-r text-gray-600 dark:text-gray-400">
                      {r.totalDays}
                    </td>
                    <td className="td-r text-gray-700 dark:text-gray-300">
                      {fmt(r.netInv)}
                    </td>
                    <td className="td-r text-gray-700 dark:text-gray-300">
                      {r.totalStaffCost > 0 ? (
                        fmt(r.totalStaffCost)
                      ) : (
                        <span className="muted text-xs">No allocations</span>
                      )}
                    </td>
                    <td
                      className={`td-r font-semibold ${r.routeProfit > 0 ? "text-green-700 dark:text-green-400" : r.routeProfit < 0 ? "text-red-600 dark:text-red-400" : "text-gray-400"}`}
                    >
                      {r.totalStaffCost > 0 ? fmt(r.routeProfit) : "—"}
                    </td>
                    <td className="td-r text-gray-500 dark:text-gray-400">
                      {r.margin !== null && r.totalStaffCost > 0
                        ? `${r.margin.toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Monthly reconciliation matrix */}
        {routeReport.length > 0 && (
          <div className="card overflow-hidden">
            <div className="card-section">
              <h3 className="section-title">Monthly reconciliation — {year}</h3>
              <p className="muted mt-0.5">
                Earned profit per route per month — invoiced (ex-VAT) minus all
                staff and PA costs
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className={theadBg}>
                    <th className="th">Route</th>
                    {MONTHS_SHORT.map((m) => (
                      <th key={m} className="th-r">
                        {m}
                      </th>
                    ))}
                    <th className="th-r">Total</th>
                  </tr>
                </thead>
                <tbody className={divRow}>
                  {routeReport.map((r) => {
                    const monthlyData = Array.from({ length: 12 }, (_, i) => {
                      const inv = booksInvoices.filter(
                        (x) =>
                          cleanNum(x.routeNumber) === cleanNum(r.number) &&
                          x.month === i &&
                          x.year === year,
                      );
                      const alloc = booksAllocations.filter(
                        (a) =>
                          cleanNum(a.routeNumber) === cleanNum(r.number) &&
                          a.month === i &&
                          a.year === year,
                      );
                      const invoiced = inv.reduce(
                        (s, x) => s + (x.total || 0),
                        0,
                      );
                      const netInv = inv.reduce(
                        (s, x) => s + (x.netTotal || 0),
                        0,
                      );
                      // Same staff cost as everywhere else (incl. extras)
                      const cost = alloc.reduce(
                        (s, a) => s + getAllocTotalCost(a),
                        0,
                      );
                      return {
                        profit: invoiced > 0 ? netInv - cost : null,
                        hasAlloc: alloc.length > 0,
                        invoiced,
                      };
                    });
                    const annualProfit = monthlyData
                      .filter((d) => d.profit !== null)
                      .reduce((s, d) => s + d.profit, 0);
                    return (
                      <tr key={r.id} className="tr">
                        <td className="td min-w-[9rem]">
                          <p className="font-semibold text-gray-900 dark:text-gray-100">
                            Route {cleanNum(r.number)}
                          </p>
                          <p className="muted">{r.name}</p>
                        </td>
                        {monthlyData.map((d, i) => (
                          <td key={i} className="td-r">
                            {d.profit === null ? (
                              <span className="text-gray-200 dark:text-gray-700">
                                —
                              </span>
                            ) : !d.hasAlloc ? (
                              <span
                                className="text-amber-500 dark:text-amber-400"
                                title="No allocation — cost unknown"
                              >
                                {`£${Math.round(d.profit).toLocaleString("en-GB")}`}
                              </span>
                            ) : (
                              <span
                                className={`font-medium ${
                                  d.profit > 0
                                    ? "text-green-700 dark:text-green-400"
                                    : d.profit < 0
                                      ? "text-red-600 dark:text-red-400"
                                      : "text-gray-400 dark:text-gray-500"
                                }`}
                              >
                                {`£${Math.round(d.profit).toLocaleString("en-GB")}`}
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="td-r">
                          <span
                            className={`font-bold ${
                              annualProfit > 0
                                ? "text-green-700 dark:text-green-400"
                                : annualProfit < 0
                                  ? "text-red-600 dark:text-red-400"
                                  : "text-gray-400 dark:text-gray-500"
                            }`}
                          >
                            {`£${Math.round(annualProfit).toLocaleString("en-GB")}`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-2 border-t border-gray-100 dark:border-gray-700 flex gap-4 text-xs text-gray-400 dark:text-gray-500">
              <span>
                <span className="text-green-600 dark:text-green-400 font-semibold">
                  Green
                </span>{" "}
                = profitable
              </span>
              <span>
                <span className="text-red-500 dark:text-red-400 font-semibold">
                  Red
                </span>{" "}
                = loss
              </span>
              <span>
                <span className="text-amber-500 dark:text-amber-400 font-semibold">
                  Amber
                </span>{" "}
                = invoice exists but no allocation recorded
              </span>
            </div>
          </div>
        )}

        {/* VAT: the VAT page (Company Accounts add-on) or calendar quarters */}
        {accountsOn ? (
          <Link
            to="/vat"
            className="card p-4 sm:p-5 flex items-center justify-between gap-3 hover:bg-gray-50 dark:hover:bg-gray-700/40"
          >
            <div>
              <h3 className="section-title">VAT</h3>
              <p className="muted mt-0.5">
                Your VAT returns on your own quarters and scheme — what you owe,
                why, and the pack for your accountant.
              </p>
            </div>
            <span className="text-blue-600 dark:text-blue-400 text-sm font-medium whitespace-nowrap">
              Open VAT ›
            </span>
          </Link>
        ) : (
          <div className="card overflow-hidden">
            <div className="card-section flex items-center justify-between">
              <div>
                <h3 className="section-title">
                  VAT summary by quarter — {year}
                </h3>
                <p className="muted mt-0.5">
                  Share with your accountant each quarter
                </p>
              </div>
              <button
                className="btn-ghost text-xs"
                onClick={() => exportVAT(quarters, year)}
              >
                ↓ CSV
              </button>
            </div>
            <table className="min-w-full text-sm">
              <thead>
                <tr className={theadBg}>
                  <th className="th">Quarter</th>
                  <th className="th-r">Net (ex-VAT)</th>
                  <th className="th-r">VAT @ 20%</th>
                  <th className="th-r">Gross (inc-VAT)</th>
                </tr>
              </thead>
              <tbody className={divRow}>
                {quarters.map((q) => (
                  <tr
                    key={q.label}
                    className={`tr ${q.gross === 0 ? "opacity-30" : ""}`}
                  >
                    <td className="td font-medium">{q.label}</td>
                    <td className="td-r text-gray-700 dark:text-gray-300">
                      {dash(q.net)}
                    </td>
                    <td className="td-r font-medium text-blue-700 dark:text-blue-400">
                      {dash(q.vat)}
                    </td>
                    <td className="td-r font-semibold text-gray-900 dark:text-gray-100">
                      {dash(q.gross)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={tfootBg}>
                  <td className="td font-bold text-gray-900 dark:text-gray-100">
                    Annual total
                  </td>
                  <td className="td-r font-semibold">
                    {fmt(quarters.reduce((s, q) => s + q.net, 0))}
                  </td>
                  <td className="td-r font-semibold text-blue-700 dark:text-blue-400">
                    {fmt(quarters.reduce((s, q) => s + q.vat, 0))}
                  </td>
                  <td className="td-r font-bold">
                    {fmt(quarters.reduce((s, q) => s + q.gross, 0))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Aged debtor report */}
        {agedDebtors.length > 0 && (
          <div className="card overflow-hidden">
            <div className="card-section">
              <h3 className="section-title">Aged debtor report</h3>
              <p className="muted mt-0.5">
                Outstanding invoices by age — all years
              </p>
            </div>

            {/* Summary buckets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-0 border-b border-gray-100 dark:border-gray-700 [&>*]:border-b sm:[&>*]:border-b-0">
              {agedBuckets.map((b) => (
                <div
                  key={b.label}
                  className={`p-4 text-center border-r last:border-r-0 border-gray-100 dark:border-gray-700 ${
                    b.label === "90+"
                      ? "bg-red-50 dark:bg-red-900/10"
                      : b.label === "61–90"
                        ? "bg-amber-50 dark:bg-amber-900/10"
                        : ""
                  }`}
                >
                  <p
                    className={`text-xs font-semibold uppercase tracking-wide mb-1 ${
                      b.label === "90+"
                        ? "text-red-600 dark:text-red-400"
                        : b.label === "61–90"
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-gray-500 dark:text-gray-400"
                    }`}
                  >
                    {b.label} days
                  </p>
                  <p
                    className={`text-lg font-bold ${
                      b.label === "90+"
                        ? "text-red-700 dark:text-red-400"
                        : b.label === "61–90"
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-gray-900 dark:text-gray-100"
                    }`}
                  >
                    {b.total > 0 ? fmt(b.total) : "—"}
                  </p>
                  {b.count > 0 && (
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                      {b.count} invoice{b.count !== 1 ? "s" : ""}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {/* Detail table */}
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className={theadBg}>
                    <th className="th">Invoice</th>
                    <th className="th">Route</th>
                    <th className="th-r">Invoice date</th>
                    <th className="th-r">Days old</th>
                    <th className="th-r">Total</th>
                    <th className="th-r">Paid</th>
                    <th className="th-r">Outstanding</th>
                  </tr>
                </thead>
                <tbody className={divRow}>
                  {agedDebtors.map((x) => (
                    <tr key={x.id} className="tr">
                      <td className="td">
                        <p className="font-semibold text-gray-900 dark:text-gray-100">
                          #{x.invoiceNumber}
                        </p>
                        <p className="muted">
                          {MONTHS_SHORT[x.month]} {x.year}
                        </p>
                      </td>
                      <td className="td">
                        <p className="text-gray-700 dark:text-gray-300">
                          Route {cleanNum(x.routeNumber)}
                        </p>
                        <p className="muted">{x.routeName}</p>
                      </td>
                      <td className="td-r text-gray-500 dark:text-gray-400">
                        {x.invoiceDate
                          ? new Date(x.invoiceDate).toLocaleDateString("en-GB")
                          : "—"}
                      </td>
                      <td className="td-r">
                        <span
                          className={`font-semibold ${
                            x.daysOld > 90
                              ? "text-red-600 dark:text-red-400"
                              : x.daysOld > 60
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-gray-700 dark:text-gray-300"
                          }`}
                        >
                          {x.daysOld}d
                        </span>
                      </td>
                      <td className="td-r text-gray-600 dark:text-gray-400">
                        {fmt(x.total)}
                      </td>
                      <td className="td-r text-gray-500 dark:text-gray-400">
                        {x.paidAmount > 0 ? fmt(x.paidAmount) : "—"}
                      </td>
                      <td className="td-r font-semibold text-red-600 dark:text-red-400">
                        {fmt(x.outstanding)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={tfootBg}>
                    <td
                      className="td font-bold text-gray-900 dark:text-gray-100"
                      colSpan={6}
                    >
                      Total outstanding
                    </td>
                    <td className="td-r font-bold text-red-600 dark:text-red-400">
                      {fmt(totalOutstanding)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Staff breakdown */}
        {(staffReport.filter((s) => s.total > 0).length > 0 ||
          externalReport.length > 0) && (
          <div className="card overflow-hidden">
            <div className="card-section flex items-center justify-between">
              <h3 className="section-title">Staff cost breakdown — {year}</h3>
              <button
                className="btn-ghost text-xs"
                onClick={() => exportStaffPayments(payments, staff, year)}
              >
                ↓ CSV
              </button>
            </div>
            <table className="min-w-full text-sm">
              <thead>
                <tr className={theadBg}>
                  <th className="th">Staff member</th>
                  <th className="th">Role</th>
                  <th className="th-r">Payments</th>
                  <th className="th-r">Total paid</th>
                </tr>
              </thead>
              <tbody className={divRow}>
                {staffReport
                  .filter((s) => s.total > 0)
                  .map((s) => (
                    <tr key={s.id} className="tr">
                      <td className="td">
                        <div className="flex items-center gap-2.5">
                          <div className="w-6 h-6 avatar text-xs">
                            {s.name[0]}
                          </div>
                          <span className="font-medium text-gray-900 dark:text-gray-100">
                            {s.name}
                          </span>
                        </div>
                      </td>
                      <td className="td text-gray-500 dark:text-gray-400 capitalize text-xs">
                        {s.type?.replace("_", " ")}
                      </td>
                      <td className="td-r text-gray-600 dark:text-gray-400">
                        {s.count}
                      </td>
                      <td className="td-r font-semibold text-gray-900 dark:text-gray-100">
                        {fmt(s.total)}
                      </td>
                    </tr>
                  ))}
                {externalReport.map((e) => (
                  <tr key={e.name} className="tr">
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <div className="w-6 h-6 avatar text-xs">
                          {e.name[0]}
                        </div>
                        <span className="font-medium text-gray-900 dark:text-gray-100">
                          {e.name}
                        </span>
                      </div>
                    </td>
                    <td className="td text-xs">
                      <span className="chip-amber">External</span>
                    </td>
                    <td className="td-r text-gray-600 dark:text-gray-400">
                      {e.count}
                    </td>
                    <td className="td-r font-semibold text-gray-900 dark:text-gray-100">
                      {fmt(e.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
