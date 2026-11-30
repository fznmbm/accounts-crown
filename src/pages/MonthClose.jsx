import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useNotes, useNoteContext } from "../context/NotesContext";
import PageHeader from "../components/PageHeader";
import { MONTHS, YEARS, fmt } from "../lib/utils";
import { getMonthClose, getOpenMonths } from "../lib/monthClose";
import { scopeLabel } from "../lib/notes";

// One screen per month: the 7 steps, what's left to sort out, the notes to
// read and the month's money — then close it (P1-01 to P1-04, P1-20).

const STATUS = {
  done: {
    icon: "✓",
    ring: "border-green-200 dark:border-green-800",
    badge:
      "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400",
    bar: "bg-green-500",
  },
  warn: {
    icon: "!",
    ring: "border-amber-200 dark:border-amber-800",
    badge:
      "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400",
    bar: "bg-amber-500",
  },
  todo: {
    icon: "•",
    ring: "border-red-200 dark:border-red-800",
    badge: "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400",
    bar: "bg-blue-500",
  },
  none: {
    icon: "–",
    ring: "border-gray-200 dark:border-gray-700",
    badge: "bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500",
    bar: "bg-gray-300",
  },
};

// Default: last month (the one you're usually closing)
const lastMonth = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return { month: d.getMonth(), year: d.getFullYear() };
};

const fmtDay = (d) =>
  d?.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function MonthClose() {
  const app = useApp();
  const {
    routes = [],
    attendance = [],
    allocations = [],
    invoices = [],
    invoiceHolds = [],
    submissions = [],
    staff = [],
    payments = [],
    staffCharges = [],
    remittances = [],
    notes = [],
    monthCloses = [],
    settings = {},
  } = app;
  const { editNote, openNote } = useNotes();

  const [period, setPeriod] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem("mc_period") || "null");
      if (s && s.month != null && s.year != null) return s;
    } catch {
      /* ignore */
    }
    return lastMonth();
  });
  const pick = (month, year) => {
    const p = { month: Number(month), year: Number(year) };
    setPeriod(p);
    try {
      localStorage.setItem("mc_period", JSON.stringify(p));
    } catch {
      /* private mode */
    }
  };
  const step = (delta) => {
    const d = new Date(period.year, period.month + delta, 1);
    pick(d.getMonth(), d.getFullYear());
  };
  const [showInfo, setShowInfo] = useState(true);
  // Which step cards have their details open
  const [openSteps, setOpenSteps] = useState({});
  const toggleStep = (key) => setOpenSteps((o) => ({ ...o, [key]: !o[key] }));

  // + Note / N start in this month
  useNoteContext({ month: period.month, year: period.year });

  const data = {
    routes,
    attendance,
    allocations,
    invoices,
    invoiceHolds,
    submissions,
    staff,
    payments,
    staffCharges,
    remittances,
    notes,
    monthCloses,
    mustSubmitTypes: settings?.mustSubmitTypes,
  };

  const mc = useMemo(
    () => getMonthClose({ ...data, month: period.month, year: period.year }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period, ...Object.values(data)],
  );
  const openMonths = useMemo(
    () => getOpenMonths(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    Object.values(data),
  );

  const todo = mc.exceptions.filter((e) => e.severity === "todo");
  const info = mc.exceptions.filter((e) => e.severity !== "todo");
  const listed = showInfo ? [...todo, ...info] : todo;
  const money = mc.money;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Month Close"
        subtitle={
          mc.closed
            ? `${mc.label} · 🔒 Closed`
            : `${mc.label} · ${mc.outstanding} to sort out`
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary px-3"
              onClick={() => step(-1)}
              aria-label="Previous month"
            >
              ‹
            </button>
            <select
              className="input w-auto"
              value={period.month}
              onChange={(e) => pick(e.target.value, period.year)}
              aria-label="Month"
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className="input w-24"
              value={period.year}
              onChange={(e) => pick(period.month, e.target.value)}
              aria-label="Year"
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary px-3"
              onClick={() => step(1)}
              aria-label="Next month"
            >
              ›
            </button>
          </div>
        }
      />

      <div className="page-body space-y-4">
        {/* Earlier months still open */}
        {openMonths.length > 0 && (
          <div className="-mx-4 sm:mx-0 px-4 sm:px-0 overflow-x-auto">
            <div className="flex gap-2 pb-1 w-max sm:w-auto sm:flex-wrap">
              {openMonths.map((o) => {
                const active =
                  o.month === period.month && o.year === period.year;
                return (
                  <button
                    key={`${o.year}-${o.month}`}
                    type="button"
                    onClick={() => pick(o.month, o.year)}
                    className={`text-left rounded-lg border px-3 py-2 text-xs max-w-[16rem] transition-colors ${
                      active
                        ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30"
                        : o.outstanding > 0
                          ? "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                          : "border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 hover:bg-green-100"
                    }`}
                  >
                    <span className="block font-semibold text-gray-900 dark:text-gray-100">
                      {o.short}
                    </span>
                    <span className="block text-gray-600 dark:text-gray-400 truncate">
                      {o.summary || "Not closed"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Closed banner */}
        {mc.closed && (
          <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 px-4 py-3 text-sm text-green-800 dark:text-green-300">
            🔒 {mc.label} was closed
            {mc.closed.closedAt &&
              ` on ${new Date(mc.closed.closedAt).toLocaleDateString("en-GB")}`}
            {mc.closed.closedBy && ` by ${mc.closed.closedBy}`}.
            {mc.closed.reason && (
              <span className="block text-xs mt-1">
                Reason: {mc.closed.reason}
              </span>
            )}
          </div>
        )}

        {/* Notes for the month (P1-20) */}
        <div className="card p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="section-title">
              📝 Notes for {mc.label}
              {mc.importantUnread.length > 0 && (
                <span className="ml-2 text-xs font-semibold text-red-600 dark:text-red-400">
                  {mc.importantUnread.length} important to read
                </span>
              )}
            </h3>
            <button
              type="button"
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline py-1"
              onClick={() =>
                openNote({ month: period.month, year: period.year, links: [] })
              }
            >
              + Add note
            </button>
          </div>
          {mc.notes.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-500">
              No notes for this month.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {mc.notes.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => editNote(n)}
                    className={`w-full text-left rounded-lg border border-l-4 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800/60 border-gray-200 dark:border-gray-700 ${
                      n.priority === "important"
                        ? "border-l-red-500"
                        : n.scope === "pinned"
                          ? "border-l-purple-400"
                          : "border-l-gray-200 dark:border-l-gray-700"
                    }`}
                  >
                    <span className="block text-sm text-gray-900 dark:text-gray-100 line-clamp-2">
                      {n.body}
                    </span>
                    <span className="block text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      {n.priority === "important" && (
                        <b className="text-red-600 dark:text-red-400">
                          Important ·{" "}
                        </b>
                      )}
                      {n.scope === "pinned" && "📌 "}
                      {scopeLabel(n)}
                      {n.links.length > 0 &&
                        ` · ${n.links.map((l) => l.label).join(", ")}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* The 7 steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {mc.steps.map((s, i) => {
            const st = STATUS[s.status];
            const open = !!openSteps[s.key];
            const items = s.items || [];
            return (
              <div
                key={s.key}
                className={`card p-3 sm:p-4 border ${st.ring} ${open ? "sm:col-span-2" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    <span className="text-gray-400 dark:text-gray-500 mr-1.5">
                      {i + 1}
                    </span>
                    {s.label}
                  </p>
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${st.badge}`}
                  >
                    {st.icon}
                  </span>
                </div>
                <div className="h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden mt-2.5">
                  <div
                    className={`h-full ${st.bar} transition-all`}
                    style={{
                      width: `${Math.round((s.status === "none" ? 0 : s.progress) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-2">
                  {s.status === "none" && !s.detail?.startsWith("August")
                    ? "Nothing this month"
                    : s.detail}
                </p>
                <div className="flex items-center justify-between gap-2 mt-2">
                  {items.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => toggleStep(s.key)}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline py-1"
                      aria-expanded={open}
                    >
                      {open ? "Hide details" : `Show details (${items.length})`}
                    </button>
                  ) : (
                    <span />
                  )}
                  <Link
                    to={s.link}
                    className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 py-1"
                  >
                    Open →
                  </Link>
                </div>
                {open && (
                  <ul className="mt-2 max-h-72 overflow-y-auto border-t border-gray-100 dark:border-gray-800 pt-2 space-y-1">
                    {items.map((it, k) => (
                      <li
                        key={k}
                        className="flex items-start gap-2 text-xs text-gray-700 dark:text-gray-300"
                      >
                        <span
                          className={`flex-shrink-0 w-4 text-center font-bold ${
                            it.state === "ok"
                              ? "text-green-600 dark:text-green-400"
                              : it.state === "warn"
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {it.state === "ok"
                            ? "✓"
                            : it.state === "warn"
                              ? "!"
                              : "✗"}
                        </span>
                        <span className="min-w-0">{it.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Things to sort out */}
          <div className="card p-4 lg:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="section-title">
                Things to sort out
                {todo.length > 0 && (
                  <span className="ml-2 text-xs font-semibold text-red-600 dark:text-red-400">
                    {todo.length}
                  </span>
                )}
              </h3>
              {info.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded"
                    checked={showInfo}
                    onChange={(e) => setShowInfo(e.target.checked)}
                  />
                  Show {info.length} waiting
                </label>
              )}
            </div>
            {listed.length === 0 ? (
              <p className="text-sm text-green-700 dark:text-green-400">
                ✓ Nothing to sort out for {mc.label}.
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {listed.map((e, i) => (
                  <li
                    key={i}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 py-2.5"
                  >
                    <span className="flex items-start gap-2 flex-1 min-w-0 text-sm">
                      <span
                        className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${
                          e.severity === "todo" ? "bg-red-500" : "bg-gray-300"
                        }`}
                      />
                      <span
                        className={
                          e.severity === "todo"
                            ? "text-gray-900 dark:text-gray-100"
                            : "text-gray-500 dark:text-gray-400"
                        }
                      >
                        {e.text}
                        {e.severity !== "todo" && (
                          <span className="text-xs">
                            {" "}
                            · waiting, no action yet
                          </span>
                        )}
                      </span>
                    </span>
                    {e.action && (
                      <Link
                        to={e.action.to}
                        state={e.action.state}
                        className="btn-secondary text-xs self-start sm:self-auto whitespace-nowrap"
                      >
                        {e.action.label} →
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Money */}
          <div className="card p-4 space-y-4">
            <div>
              <h3 className="section-title mb-2">Earned — {mc.label}</h3>
              <dl className="text-sm space-y-1">
                <Row
                  label="Invoiced (incl. VAT)"
                  value={fmt(money.invoicedGross)}
                />
                <Row
                  label="VAT invoiced"
                  value={`−${fmt(money.vatInvoiced)}`}
                  muted
                />
                <Row
                  label="Staff cost earned"
                  value={`−${fmt(money.staffCost)}`}
                  muted
                />
                <Row
                  label="Earned profit"
                  value={`${fmt(money.earnedProfit)}${money.margin != null ? ` (${money.margin}%)` : ""}`}
                  strong
                  good={money.earnedProfit >= 0}
                />
              </dl>
            </div>
            <div className="border-t border-gray-100 dark:border-gray-800 pt-3">
              <h3 className="section-title mb-2">Progress</h3>
              <dl className="text-sm space-y-1">
                <Row label="Received from WSCC" value={fmt(money.received)} />
                <Row
                  label="Still to come"
                  value={
                    money.stillToCome > 0.01
                      ? `${fmt(money.stillToCome)}${money.expectedBy ? ` · ${money.overdue ? "overdue" : `by ${fmtDay(money.expectedBy)}`}` : ""}`
                      : "—"
                  }
                  bad={money.overdue}
                />
                <Row label="Staff paid" value={fmt(money.staffPaid)} />
                <Row
                  label="Staff still owed"
                  value={
                    money.staffStillOwed > 0.01
                      ? fmt(money.staffStillOwed)
                      : "—"
                  }
                />
                <Row
                  label="Kept so far"
                  value={fmt(money.keptSoFar)}
                  strong
                  good={money.keptSoFar >= 0}
                />
              </dl>
            </div>
            <div className="border-t border-gray-100 dark:border-gray-800 pt-3">
              <h3 className="section-title mb-2">
                Bank in {MONTHS[period.month]}
              </h3>
              <dl className="text-sm space-y-1">
                <Row label="In (WSCC)" value={`+${fmt(money.cashIn)}`} />
                <Row
                  label="Out (staff)"
                  value={`−${fmt(money.cashOut)}`}
                  muted
                />
                <Row label="Net" value={fmt(money.cashNet)} strong />
              </dl>
              <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1.5">
                Money moved during the calendar month, whichever month it was
                for.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, muted, strong, good, bad }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd
        className={`text-right ${strong ? "font-semibold" : ""} ${
          bad
            ? "text-red-600 dark:text-red-400"
            : good === true
              ? "text-green-700 dark:text-green-400"
              : good === false
                ? "text-red-600 dark:text-red-400"
                : muted
                  ? "text-gray-500 dark:text-gray-400"
                  : "text-gray-900 dark:text-gray-100"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
