import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import MetricCard from "../components/MetricCard";
import Badge from "../components/Badge";
import { getInvoiceGaps, HOLD_REASONS } from "../lib/invoiceGaps";
import {
  fmt,
  fmtD,
  MONTHS,
  MONTHS_SHORT,
  YEARS,
  currentMonth,
  currentYear,
  cleanNum,
  getAllocAmountForStaff,
} from "../lib/utils";
import { getMonthMoney } from "../lib/money";
import { useFeature } from "../context/LicenceContext";
import {
  buildDeadlines,
  deadlineAlerts,
  dueText,
  fmtDate,
} from "../lib/deadlines";

// const cleanNum = (n) =>
//   String(n || "")
//     .replace(/^route\s+/i, "")
//     .trim();

export default function Dashboard() {
  const {
    invoices,
    staff,
    payments,
    remittances,
    routes,
    settings,
    allocations,
    pupils,
    staffLicences,
    staffTraining,
    submissions,
    billingRecipients,
    staffCharges = [],
    attendance = [],
    invoiceHolds = [],
    vatReturns = [],
    hmrcPayments = [],
    payrollRuns = [],
  } = useApp();

  // Deadlines overdue or coming up (P2-16)
  const showTax = useFeature("accounts");
  const deadlines = deadlineAlerts(
    buildDeadlines({
      settings,
      vatReturns,
      hmrcPayments,
      payrollRuns,
      showTax,
    }),
  );

  // Months worked but not invoiced, and months on hold — last 12 months,
  // whatever month the dashboard is showing (same rules as Invoices)
  const gaps = getInvoiceGaps({ routes, invoices, attendance, invoiceHolds });
  const missedCells = gaps.rows.flatMap(({ route, cells }) =>
    cells.filter((c) => c.status === "missed").map((c) => ({ route, ...c })),
  );
  const heldCells = gaps.rows
    .flatMap(({ route, cells }) =>
      cells.filter((c) => c.status === "hold").map((c) => ({ route, ...c })),
    )
    .map((c) => ({
      ...c,
      daysHeld: Math.floor((Date.now() - (c.hold.createdAt || 0)) / 86400000),
    }))
    .sort((a, b) => b.daysHeld - a.daysHeld);
  // Opens Invoices → Not invoiced (all routes)
  const openGaps = () => localStorage.setItem("inv_view", "gaps");
  const defaultRecipient =
    billingRecipients?.find((r) => r.isDefault) ||
    billingRecipients?.[0] ||
    null;
  const clientLabel =
    defaultRecipient?.shortName || defaultRecipient?.name || "Client";
  const [month, setMonth] = useState(() => {
    const s = localStorage.getItem("dash_month");
    return s !== null ? parseInt(s) : currentMonth();
  });
  const [year, setYear] = useState(() => {
    const s = localStorage.getItem("dash_year");
    return s !== null ? parseInt(s) : currentYear();
  });

  const mi = invoices.filter((x) => x.month === month && x.year === year);
  // The month's money — same calculation as Reports and Month Close
  const money = getMonthMoney({
    month,
    year,
    invoices,
    remittances,
    allocations,
    payments,
  });
  const fmtShort = (d) =>
    d?.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const unpaid = mi.filter(
    (x) => x.status !== "paid" && !x.isRevised && x.type !== "credit_note",
  );
  // Routes with invoices this month but no allocation
  const missingAllocations = mi.filter(
    (inv) =>
      !allocations.some(
        (a) =>
          cleanNum(a.routeNumber) === cleanNum(inv.routeNumber) &&
          a.month === month &&
          a.year === year,
      ),
  );
  // ── Compliance alerts ──────────────────────────────────────────────────────
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysUntil = (dateStr) => {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    d.setHours(0, 0, 0, 0);
    return Math.floor((d - today) / 86400000);
  };
  const complianceIssues = [];
  staffLicences.forEach((l) => {
    const s = staff.find((x) => x.id === l.staffId);
    const name = s?.name || "Unknown";
    [
      { label: "Driver licence", date: l.driverLicenceExpiry },
      { label: "Vehicle licence", date: l.vehicleLicenceExpiry },
      { label: "Insurance", date: l.insuranceExpiry },
    ].forEach(({ label, date }) => {
      if (!date) return;
      const d = daysUntil(date);
      if (d !== null && d <= 60) {
        complianceIssues.push({
          name,
          label: `${label} (${l.authority})`,
          daysLeft: d,
          type: "licence",
        });
      }
    });
  });
  staffTraining.forEach((t) => {
    const s = staff.find((x) => x.id === t.staffId);
    const name = s?.name || "Unknown";
    const d = daysUntil(t.expiryDate);
    if (d !== null && d <= 60) {
      complianceIssues.push({
        name,
        label: t.trainingType,
        daysLeft: d,
        type: "training",
      });
    }
  });
  const expiredIssues = complianceIssues.filter((x) => x.daysLeft < 0);
  const criticalIssues = complianceIssues.filter(
    (x) => x.daysLeft >= 0 && x.daysLeft <= 30,
  );
  const warningIssues = complianceIssues.filter(
    (x) => x.daysLeft > 30 && x.daysLeft <= 60,
  );

  const recentRem = [...remittances]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5);

  const divider = "border-b border-gray-100 dark:border-gray-700";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Dashboard"
        subtitle={
          settings?.companyName
            ? `${settings.companyName} — Account overview`
            : "Account overview"
        }
        actions={
          <div className="flex gap-2">
            <select
              className="input w-36"
              value={month}
              onChange={(e) => {
                const v = Number(e.target.value);
                setMonth(v);
                localStorage.setItem("dash_month", v);
              }}
            >
              {MONTHS.map((m, i) => (
                <option key={i} value={i}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className="input w-24"
              value={year}
              onChange={(e) => {
                const v = Number(e.target.value);
                setYear(v);
                localStorage.setItem("dash_year", v);
              }}
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        }
      />

      <div className="page-body">
        {/* Deadlines overdue or due soon */}
        {deadlines.length > 0 && (
          <Link
            to="/deadlines"
            className={`block mb-4 ${deadlines.some((x) => x.status === "overdue") ? "alert-danger" : "alert-warn"}`}
          >
            <div className="text-sm font-medium mb-1">
              ⚠ Deadlines — {deadlines.length} need attention
            </div>
            <ul className="text-xs space-y-0.5">
              {deadlines.slice(0, 5).map((x) => (
                <li key={x.key}>
                  <b>{dueText(x)}</b> · {x.title} ({fmtDate(x.due)})
                </li>
              ))}
              {deadlines.length > 5 && (
                <li>…and {deadlines.length - 5} more</li>
              )}
            </ul>
          </Link>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <MetricCard
            label="Invoiced"
            value={fmt(money.invoicedGross)}
            color="blue"
            sub={`incl. VAT · ${money.invoiceCount} invoice${money.invoiceCount === 1 ? "" : "s"}${money.creditTotal > 0 ? ` · −${fmt(money.creditTotal)} credit` : ""}`}
          />
          <MetricCard
            label={`Received (${clientLabel})`}
            value={fmt(money.received)}
            color="green"
            sub={
              money.invoicedGross > 0
                ? `${Math.round((money.received / money.invoicedGross) * 100)}% of invoiced`
                : undefined
            }
          />
          <MetricCard
            label="Still to come"
            value={fmt(money.stillToCome)}
            color={
              money.stillToCome <= 0.01
                ? "gray"
                : money.overdue
                  ? "red"
                  : "amber"
            }
            sub={
              money.stillToCome <= 0.01
                ? "All received"
                : money.expectedBy
                  ? money.overdue
                    ? `Overdue — expected by ${fmtShort(money.expectedBy)}`
                    : `Expected by about ${fmtShort(money.expectedBy)}`
                  : undefined
            }
          />
          <MetricCard
            label="Staff cost earned"
            value={fmt(money.staffCost)}
            sub={`Paid ${fmt(money.staffPaid)} · owed ${fmt(money.staffStillOwed)}`}
          />
          <MetricCard
            label="Earned profit"
            value={fmt(money.earnedProfit)}
            color={money.earnedProfit >= 0 ? "green" : "red"}
            sub={`${money.margin != null ? `${money.margin}% · ` : ""}ex-VAT, after staff`}
          />
          <MetricCard
            label="VAT invoiced"
            value={fmt(money.vatInvoiced)}
            color="blue"
            sub="Due to HMRC when WSCC pays"
          />
        </div>

        {/* What we've kept so far, and this month's bank movement */}
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
          <span>
            Kept so far:{" "}
            <b
              className={
                money.keptSoFar >= 0
                  ? "text-green-700 dark:text-green-400"
                  : "text-red-600 dark:text-red-400"
              }
            >
              {fmt(money.keptSoFar)}
            </b>
            {!money.complete && (
              <span className="text-gray-500 dark:text-gray-400">
                {" "}
                ({fmt(money.earnedProfit)} when everything's in and paid)
              </span>
            )}
          </span>
          <span>
            Bank in {MONTHS_SHORT[month]}:{" "}
            <b className="text-green-700 dark:text-green-400">
              +{fmt(money.cashIn)}
            </b>{" "}
            in ·{" "}
            <b className="text-gray-900 dark:text-gray-100">
              −{fmt(money.cashOut)}
            </b>{" "}
            out to staff
          </span>
          {money.usualDaysToPay != null && (
            <span className="text-gray-500 dark:text-gray-400">
              {clientLabel} usually pays in {money.usualDaysToPay} days
            </span>
          )}
        </div>

        {/* Not invoiced / on hold — money not yet claimed */}
        {(missedCells.length > 0 || heldCells.length > 0) && (
          <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4">
            <div className="flex items-start gap-3">
              <span className="text-red-500 dark:text-red-400 text-lg mt-0.5">
                !
              </span>
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
                  <p className="text-sm font-semibold text-red-800 dark:text-red-300">
                    {missedCells.length > 0 && (
                      <>
                        {missedCells.length} month
                        {missedCells.length === 1 ? "" : "s"} worked but not
                        invoiced — about {fmt(gaps.summary.missedValue)} + VAT
                      </>
                    )}
                    {missedCells.length > 0 && heldCells.length > 0 && " · "}
                    {heldCells.length > 0 && (
                      <span className="text-purple-800 dark:text-purple-300">
                        {heldCells.length} on hold
                        {gaps.summary.holdsOver30 > 0 && (
                          <span className="text-red-700 dark:text-red-400">
                            {" "}
                            ({gaps.summary.holdsOver30} over 30 days)
                          </span>
                        )}
                      </span>
                    )}
                  </p>
                  <Link
                    to="/invoices"
                    onClick={openGaps}
                    className="text-xs font-medium text-red-700 dark:text-red-400 hover:underline whitespace-nowrap py-1"
                  >
                    View in Not invoiced →
                  </Link>
                </div>

                {missedCells.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {missedCells.slice(0, 8).map((c) => (
                      <Link
                        key={`${c.route.id}-${c.year}-${c.month}`}
                        to="/invoices"
                        state={{ holdRouteId: c.route.id }}
                        className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 px-2.5 py-1.5 rounded-full hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                      >
                        Route {cleanNum(c.route.number)} ·{" "}
                        {MONTHS_SHORT[c.month]} {String(c.year).slice(2)}
                        {c.estValue > 0 && (
                          <span className="font-semibold">
                            {fmt(c.estValue)}
                          </span>
                        )}
                      </Link>
                    ))}
                    {missedCells.length > 8 && (
                      <Link
                        to="/invoices"
                        onClick={openGaps}
                        className="text-xs text-red-700 dark:text-red-400 px-2 py-1.5 hover:underline"
                      >
                        +{missedCells.length - 8} more
                      </Link>
                    )}
                  </div>
                )}

                {heldCells.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {heldCells.slice(0, 8).map((c) => {
                      const old = c.daysHeld > 30;
                      return (
                        <Link
                          key={`${c.route.id}-${c.year}-${c.month}`}
                          to="/invoices"
                          state={{ holdRouteId: c.route.id }}
                          title={c.hold.note || undefined}
                          className={`inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border px-2.5 py-1.5 rounded-full transition ${
                            old
                              ? "border-red-300 dark:border-red-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                              : "border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20"
                          }`}
                        >
                          ⏸ Route {cleanNum(c.route.number)} ·{" "}
                          {MONTHS_SHORT[c.month]} {String(c.year).slice(2)} ·{" "}
                          {HOLD_REASONS[c.hold.reason] || c.hold.reason}
                          <span className="font-semibold">{c.daysHeld}d</span>
                        </Link>
                      );
                    })}
                    {heldCells.length > 8 && (
                      <Link
                        to="/invoices"
                        onClick={openGaps}
                        className="text-xs text-purple-700 dark:text-purple-400 px-2 py-1.5 hover:underline"
                      >
                        +{heldCells.length - 8} more
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Unpaid alert */}
        {unpaid.length > 0 && (
          <div className="alert-warn">
            <div className="flex items-start gap-3">
              <span className="text-amber-500 dark:text-amber-400 text-lg mt-0.5">
                ⚠
              </span>
              <div>
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
                  {unpaid.length} invoice{unpaid.length > 1 ? "s" : ""} require
                  chasing — {MONTHS[month]} {year}
                </p>
                <div className="flex flex-wrap gap-2">
                  {unpaid.map((x) => (
                    <Link
                      key={x.id}
                      to="/invoices"
                      className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-400 px-2.5 py-1 rounded-full hover:bg-amber-50 dark:hover:bg-amber-900/20 transition"
                    >
                      #{x.invoiceNumber}
                      <span className="font-semibold">
                        {fmt((x.total || 0) - (x.paidAmount || 0))} outstanding
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {missingAllocations.length > 0 && (
          <div className="alert-info">
            <div className="flex items-start gap-3">
              <span className="text-blue-500 dark:text-blue-400 text-lg mt-0.5">
                ℹ
              </span>
              <div>
                <p className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-2">
                  {missingAllocations.length} invoice
                  {missingAllocations.length > 1 ? "s" : ""} have no allocation
                  — staff costs unknown for {MONTHS[month]} {year}
                </p>
                <div className="flex flex-wrap gap-2">
                  {missingAllocations.map((x) => (
                    <Link
                      key={x.id}
                      to="/allocations"
                      className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-400 px-2.5 py-1 rounded-full hover:bg-blue-50 dark:hover:bg-blue-900/20 transition"
                    >
                      Route {x.routeNumber} — {x.routeName}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pending submissions widget */}
        {(() => {
          const pending = submissions.filter((s) => s.status === "submitted");
          if (pending.length === 0) return null;
          const total = pending.reduce((s, x) => s + (x.invoiceAmount || 0), 0);
          return (
            <div className="rounded-xl border p-4 bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <span className="text-lg mt-0.5">📄</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
                      {pending.length} invoice submission
                      {pending.length !== 1 ? "s" : ""} awaiting review —{" "}
                      {fmt(total)} total claimed
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {pending.slice(0, 6).map((s) => (
                        <Link
                          key={s.id}
                          to="/invoice-submissions"
                          className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-400 px-2.5 py-1 rounded-full hover:bg-amber-50 dark:hover:bg-amber-900/20 transition"
                        >
                          <span className="font-semibold">
                            {s.staffName?.split(" ")[0]}
                          </span>
                          <span>
                            — {MONTHS_SHORT[s.month]} {s.year}
                          </span>
                          <span className="opacity-75">
                            {fmt(s.invoiceAmount)}
                          </span>
                        </Link>
                      ))}
                      {pending.length > 6 && (
                        <Link
                          to="/invoice-submissions"
                          className="text-xs text-amber-600 dark:text-amber-400 hover:underline px-1"
                        >
                          +{pending.length - 6} more…
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
                <Link
                  to="/invoice-submissions"
                  className="btn-ghost text-xs flex-shrink-0 self-end sm:self-auto"
                >
                  Review all →
                </Link>
              </div>
            </div>
          );
        })()}

        {/* Compliance widget */}
        {complianceIssues.length > 0 && (
          <div
            className={`rounded-xl border p-4 ${expiredIssues.length > 0 || criticalIssues.length > 0 ? "bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-800" : "bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800"}`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span className="text-lg mt-0.5">🚨</span>
                <div className="min-w-0">
                  <p
                    className={`text-sm font-semibold mb-2 ${expiredIssues.length > 0 || criticalIssues.length > 0 ? "text-red-800 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}`}
                  >
                    Compliance alerts —{" "}
                    {expiredIssues.length > 0 &&
                      `${expiredIssues.length} expired`}
                    {expiredIssues.length > 0 &&
                      criticalIssues.length > 0 &&
                      ", "}
                    {criticalIssues.length > 0 &&
                      `${criticalIssues.length} expiring within 30 days`}
                    {(expiredIssues.length > 0 || criticalIssues.length > 0) &&
                      warningIssues.length > 0 &&
                      ", "}
                    {warningIssues.length > 0 &&
                      `${warningIssues.length} expiring within 60 days`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[...expiredIssues, ...criticalIssues, ...warningIssues]
                      .slice(0, 8)
                      .map((issue, i) => (
                        <Link
                          key={i}
                          to="/compliance"
                          className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border transition ${
                            issue.daysLeft < 0
                              ? "bg-white dark:bg-gray-800 border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                              : issue.daysLeft <= 30
                                ? "bg-white dark:bg-gray-800 border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                                : "bg-white dark:bg-gray-800 border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                          }`}
                        >
                          <span className="font-semibold">{issue.name}</span>
                          <span>— {issue.label}</span>
                          <span className="opacity-75">
                            {issue.daysLeft < 0
                              ? `(expired ${Math.abs(issue.daysLeft)}d ago)`
                              : `(${issue.daysLeft}d left)`}
                          </span>
                        </Link>
                      ))}
                    {complianceIssues.length > 8 && (
                      <Link
                        to="/compliance"
                        className="text-xs text-gray-500 dark:text-gray-400 hover:underline px-1"
                      >
                        +{complianceIssues.length - 8} more…
                      </Link>
                    )}
                  </div>
                </div>
              </div>
              <Link
                to="/compliance"
                className="btn-ghost text-xs flex-shrink-0 self-end sm:self-auto"
              >
                View all →
              </Link>
            </div>
          </div>
        )}

        {/* Cards grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Recent remittances */}
          <div className="card p-5 flex flex-col max-h-72">
            <div
              className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
            >
              <h3 className="section-title">Recent remittances</h3>
              <Link
                to="/remittances"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                View all
              </Link>
            </div>
            {recentRem.length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
                No remittances yet
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {recentRem.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        Payment #{r.paymentNumber}
                      </p>
                      <p className="muted mt-0.5">
                        {r.items?.length} invoices · {fmtD(r.paymentDate)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-green-700 dark:text-green-400">
                      {fmt(r.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Staff balances */}
          <div className="card p-5 flex flex-col max-h-72">
            <div
              className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
            >
              <h3 className="section-title">Staff balances</h3>
              <Link
                to="/staff-ledger"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Full ledger
              </Link>
            </div>
            {staff.length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
                No staff added yet
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto flex-1">
                {staff.map((s) => {
                  const earned = allocations.reduce(
                    (sum, a) => sum + getAllocAmountForStaff(a, s.id),
                    0,
                  );
                  const paid = payments
                    .filter((p) => p.staffId === s.id)
                    .reduce((sum, p) => sum + p.amount, 0);
                  // Deductions due up to this month count, as in the Staff
                  // Ledger, so both screens show the same balance
                  const nowKey = currentYear() * 12 + currentMonth();
                  const deducted = staffCharges
                    .filter(
                      (c) =>
                        c.staffId === s.id &&
                        !c.isExternal &&
                        c.status !== "waived" &&
                        c.deductYear * 12 + c.deductMonth <= nowKey,
                    )
                    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
                  const balance = earned - paid - deducted;
                  const paidText = `${fmt(paid)} paid${deducted ? ` + ${fmt(deducted)} deducted` : ""} of ${fmt(earned)}`;
                  return (
                    <div
                      key={s.id}
                      className="flex items-center justify-between py-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 avatar text-xs flex-shrink-0">
                          {s.name[0]}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                            {s.name}
                          </p>
                          <p className="muted capitalize">
                            {s.type?.replace("_", " ")}
                          </p>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 pl-2">
                        {earned === 0 ? (
                          <span className="muted text-xs">—</span>
                        ) : balance > 0.01 ? (
                          <div>
                            <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                              Owe {fmt(balance)}
                            </p>
                            <p className="muted">{paidText}</p>
                          </div>
                        ) : balance < -0.01 ? (
                          <div>
                            <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                              Overpaid {fmt(Math.abs(balance))}
                            </p>
                            <p className="muted">{paidText}</p>
                          </div>
                        ) : (
                          <div>
                            <p className="text-sm font-semibold text-green-700 dark:text-green-400">
                              ✓ Settled
                            </p>
                            <p className="muted">{fmt(paid)} paid</p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active routes */}
          <div className="card p-5">
            <div
              className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
            >
              <h3 className="section-title">Active routes</h3>
              <Link
                to="/routes"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Manage
              </Link>
            </div>
            {routes.filter((r) => r.active).length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
                No routes yet
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto max-h-80">
                {routes
                  .filter((r) => r.active)
                  //.slice(0, 5)
                  .map((r) => {
                    const driver = staff.find(
                      (s) => s.id === r.primaryDriverId,
                    );
                    const childCount = pupils.filter(
                      (p) => p.routeId === r.id && p.status === "active",
                    ).length;
                    const needsPA = pupils.some(
                      (p) =>
                        p.routeId === r.id &&
                        p.requiresPA &&
                        p.status === "active",
                    );
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                              Route {cleanNum(r.number)}
                            </p>
                            {r.suspended && (
                              <span className="chip-amber text-xs">
                                Suspended
                              </span>
                            )}
                          </div>
                          <p className="muted">
                            {r.name} · {driver?.name || "No driver"}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5">
                            {childCount > 0 && (
                              <span className="text-xs text-purple-600 dark:text-purple-400">
                                🧒 {childCount} child
                                {childCount !== 1 ? "ren" : ""}
                              </span>
                            )}
                            {needsPA && (
                              <span className="text-xs text-amber-600 dark:text-amber-400">
                                ⚠ PA required
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="text-sm text-gray-600 dark:text-gray-400">
                          {fmt(r.dailyRate)}/day
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* This month invoices */}
          <div className="card p-5">
            <div
              className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
            >
              <h3 className="section-title">
                Invoices — {MONTHS_SHORT[month]} {year}
              </h3>
              <Link
                to="/invoices"
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                View all
              </Link>
            </div>
            {mi.length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
                No invoices this month
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {mi.slice(0, 5).map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        #{inv.invoiceNumber}
                      </p>
                      <p className="muted">
                        Route {cleanNum(inv.routeNumber)} · {inv.routeName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge type={inv.status} />
                      <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {fmt(inv.total)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Cash flow widget */}
        <div className="card p-5">
          <div
            className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
          >
            <div>
              <h3 className="section-title">
                Cash flow — {MONTHS[month]} {year}
              </h3>
              <p className="muted mt-0.5">
                Expected income vs committed staff costs
              </p>
            </div>
            <Link
              to="/allocations"
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Manage allocations
            </Link>
          </div>

          {(() => {
            // Same figures as the cards above (lib/money.js)
            const expectedFromWSCC = money.stillToCome;
            const alreadyReceived = money.received;
            const totalOwedStaff = money.staffCost;
            const alreadyPaidStaff = money.staffPaid;
            const stillOwedStaff = money.staffStillOwed;
            // Earned profit: net income minus staff cost earned
            const netPosition = money.earnedProfit;
            const canPayStaff = expectedFromWSCC >= stillOwedStaff;

            return (
              <div className="space-y-4">
                {/* Bar visual */}
                <div className="space-y-2">
                  {/* WSCC income bar */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-gray-500 dark:text-gray-400">
                        {clientLabel} income
                      </span>
                      <span className="font-medium text-gray-900 dark:text-gray-100">
                        {fmt(alreadyReceived + expectedFromWSCC)}
                      </span>
                    </div>
                    <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div className="h-full flex rounded-full overflow-hidden">
                        <div
                          className="bg-green-500 dark:bg-green-600 transition-all"
                          style={{
                            width: `${alreadyReceived + expectedFromWSCC > 0 ? (alreadyReceived / (alreadyReceived + expectedFromWSCC)) * 100 : 0}%`,
                          }}
                        />
                        <div
                          className="bg-green-200 dark:bg-green-900 transition-all"
                          style={{
                            width: `${alreadyReceived + expectedFromWSCC > 0 ? (expectedFromWSCC / (alreadyReceived + expectedFromWSCC)) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4 mt-1">
                      <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                        <span className="w-2 h-2 rounded-full bg-green-500 dark:bg-green-600 inline-block" />
                        {clientLabel} received {fmt(alreadyReceived)}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                        <span className="w-2 h-2 rounded-full bg-green-200 dark:bg-green-900 inline-block" />
                        {clientLabel} expected {fmt(expectedFromWSCC)}
                      </span>
                    </div>
                  </div>

                  {/* Staff cost bar */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-gray-500 dark:text-gray-400">
                        Staff costs
                      </span>
                      <span className="font-medium text-gray-900 dark:text-gray-100">
                        {fmt(totalOwedStaff)}
                      </span>
                    </div>
                    <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div className="h-full flex rounded-full overflow-hidden">
                        <div
                          className="bg-blue-500 dark:bg-blue-600 transition-all"
                          style={{
                            width: `${totalOwedStaff > 0 ? (alreadyPaidStaff / totalOwedStaff) * 100 : 0}%`,
                          }}
                        />
                        <div
                          className="bg-blue-200 dark:bg-blue-900 transition-all"
                          style={{
                            width: `${totalOwedStaff > 0 ? (stillOwedStaff / totalOwedStaff) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4 mt-1">
                      <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                        <span className="w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-600 inline-block" />
                        Paid {fmt(alreadyPaidStaff)}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                        <span className="w-2 h-2 rounded-full bg-blue-200 dark:bg-blue-900 inline-block" />
                        Still owed {fmt(stillOwedStaff)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Summary row */}
                <div className="flex items-center justify-between pt-3 border-t border-gray-100 dark:border-gray-700">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Earned profit (ex-VAT)
                    </p>
                    <p
                      className={`text-lg font-semibold ${netPosition >= 0 ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
                    >
                      {netPosition >= 0 ? "+" : ""}
                      {fmt(netPosition)}
                    </p>
                  </div>
                  <div className="text-right">
                    {totalOwedStaff === 0 ? (
                      <span className="chip-gray">
                        No allocations this month
                      </span>
                    ) : canPayStaff ? (
                      <span className="chip-green">✓ Safe to pay staff</span>
                    ) : (
                      <span className="chip-red">
                        ⚠ Await {clientLabel} payment first
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
