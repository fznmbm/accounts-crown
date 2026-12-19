import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import { fmt } from "../lib/utils";
import { CONFIG } from "../config";
import {
  packPeriods,
  customPeriod,
  gatherPack,
  buildAccountantPack,
} from "../lib/accountantPack";

// P2-17 — everything the accountant needs for a period, in one ZIP.

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const day = (s) =>
  new Date(s).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function AccountantPack() {
  const app = useApp();
  const { settings, setSettings, expenses = [] } = app;
  const showConfirm = useConfirm();

  const { periods, firstKey } = useMemo(
    () => packPeriods(settings),
    [settings],
  );
  const [key, setKey] = useState(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const selected = key || firstKey;
  const period =
    selected === "custom"
      ? customPeriod(from, to)
      : periods.find((p) => p.key === selected);

  const data = {
    settings,
    invoices: app.invoices,
    remittances: app.remittances,
    payments: app.payments,
    allocations: app.allocations,
    staff: app.staff,
    expenses,
    payrollRuns: app.payrollRuns,
    hmrcPayments: app.hmrcPayments,
    vatReturns: app.vatReturns,
    monthCloses: app.monthCloses,
    householdBills: app.householdBills,
    mileageTrips: app.mileageTrips,
    // for the remittance records: route names and who paid
    routes: app.routes,
    billingRecipients: app.billingRecipients,
  };
  const g = useMemo(
    () => (period ? gatherPack(period, data) : null),
    [period?.key, ...Object.values(data)], // data's parts, not the object
  );

  // ── Sent history ──────────────────────────────────────────────────────────
  const history = Array.isArray(settings?.accountantPacks)
    ? settings.accountantPacks
    : [];
  const sent = period && history.find((h) => h.key === period.key);
  const changedSince = sent && g && sent.fingerprint !== g.fingerprint;

  const markSent = async () => {
    const entry = {
      key: period.key,
      label: period.label,
      sentAt: today(),
      fingerprint: g.fingerprint,
    };
    const ok = await setSettings({
      ...settings,
      accountantPacks: [
        entry,
        ...history.filter((h) => h.key !== period.key),
      ].slice(0, 40),
    });
    if (ok !== false) toast.success(`${period.label} marked as sent.`);
  };
  const unmark = async (h) => {
    const yes = await showConfirm({
      title: "Remove from the sent list?",
      message: `${h.label}, sent ${day(h.sentAt)}.`,
      type: "warning",
      confirmLabel: "Remove",
    });
    if (yes)
      setSettings({
        ...settings,
        accountantPacks: history.filter((x) => x.key !== h.key),
      });
  };

  // ── Download ──────────────────────────────────────────────────────────────
  const [packing, setPacking] = useState(null); // { done, total }
  const download = async () => {
    setPacking({ done: 0, total: 0 });
    try {
      const { blob, fileName, failed } = await buildAccountantPack(g, data, {
        company: settings?.companyName || CONFIG.companyName,
        onProgress: (done, total) => setPacking({ done, total }),
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (failed.length)
        toast.warning(
          `Pack downloaded, but ${failed.length} file${failed.length === 1 ? "" : "s"} couldn't be included — listed in to-check.txt.`,
          { duration: 10000 },
        );
      else toast.success("Pack downloaded.");
    } catch (e) {
      toast.error(e.message || "Couldn't build the pack.");
    } finally {
      setPacking(null);
    }
  };

  const muted = "text-xs text-gray-500 dark:text-gray-400";
  const groups = [...new Set(periods.map((p) => p.group))];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Accountant pack"
        subtitle="Everything for a period in one download"
      />
      <div className="page-body space-y-4">
        {/* Period */}
        <div className="card p-4 space-y-3">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
            Period
          </label>
          <select
            className="input"
            value={selected}
            onChange={(e) => setKey(e.target.value)}
          >
            {groups.map((grp) => (
              <optgroup key={grp} label={grp}>
                {periods
                  .filter((p) => p.group === grp)
                  .map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
              </optgroup>
            ))}
            <option value="custom">Your own dates…</option>
          </select>
          {selected === "custom" && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                type="date"
                className="input w-auto"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
              to
              <input
                type="date"
                className="input w-auto"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          )}
          {sent && (
            <div
              className={
                changedSince
                  ? "alert-warn text-sm"
                  : "text-sm text-green-700 dark:text-green-400"
              }
            >
              {changedSince
                ? `Sent ${day(sent.sentAt)} — but something has changed since. Send the new pack so the accountant has the latest.`
                : `✓ Sent to the accountant ${day(sent.sentAt)}.`}
            </div>
          )}
        </div>

        {!g && (
          <div className="card p-6 text-center text-sm text-gray-500 dark:text-gray-400">
            Choose the dates for the pack.
          </div>
        )}

        {g && (
          <>
            {/* Before you send */}
            <div className="card px-4 py-3 space-y-2">
              <div className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Before you send
              </div>
              {g.checks.length === 0 && (
                <p className="text-sm text-green-700 dark:text-green-400">
                  ✓ Nothing to check.
                </p>
              )}
              {g.checks.map((c, i) => (
                <div key={i} className="flex items-start gap-2 text-sm">
                  <span>{c.level === "warn" ? "⚠" : "ℹ"}</span>
                  <span className="flex-1">{c.text}</span>
                  {c.link && (
                    <Link
                      to={c.link}
                      className="text-xs text-blue-600 dark:text-blue-400 whitespace-nowrap"
                    >
                      Open ›
                    </Link>
                  )}
                </div>
              ))}
              <p className={muted}>
                Warnings don't stop the download — they're written into the pack
                (to-check.txt) so your accountant sees them too.
              </p>
            </div>

            {/* What's in it */}
            <div className="card px-4 py-3">
              <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                What's in the pack
              </div>
              <ul className="text-sm space-y-1">
                <li>
                  ✓ {g.counts.invoices} invoices and credit notes ·{" "}
                  {g.counts.remittances} remittances
                </li>
                <li>
                  ✓ {g.counts.allocations} route allocations ·{" "}
                  {g.counts.staffPayments} staff payments
                </li>
                <li>
                  ✓ {g.counts.expenses} expenses · {g.counts.receipts} receipts
                </li>
                <li>
                  ✓ {g.counts.payroll} payroll months · {g.counts.hmrc} HMRC
                  payments
                </li>
                {g.vat && <li>✓ VAT return files for {g.vat.period.label}</li>}
                {(g.counts.bills > 0 || g.counts.trips > 0) && (
                  <li>
                    ✓ Home & mileage: {g.counts.bills} bills, {g.counts.trips}{" "}
                    trips (estimates only)
                  </li>
                )}
                <li>✓ Summary.pdf and to-check.txt</li>
              </ul>
            </div>

            {/* Summary figures */}
            <div className="card px-4 py-3">
              <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Summary
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {[
                  ["Invoiced", g.totals.invoiced],
                  ["Money received", g.totals.received],
                  ["Staff costs", g.totals.staffCost],
                  ["Staff paid", g.totals.staffPaid],
                  ["Expenses", g.totals.expenses],
                  ["Payroll", g.totals.payroll],
                  ["Paid to HMRC", g.totals.hmrcPaid],
                ].map(([label, v]) => (
                  <div key={label} className="contents">
                    <dt className="text-gray-500 dark:text-gray-400">
                      {label}
                    </dt>
                    <dd className="text-right">{fmt(v)}</dd>
                  </div>
                ))}
                <dt className="font-semibold pt-1">Net profit</dt>
                <dd
                  className={`text-right font-semibold pt-1 ${g.totals.net >= 0 ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
                >
                  {fmt(g.totals.net)}
                </dd>
              </dl>
              <p className={`${muted} mt-2`}>
                Invoices, staff costs and payroll cover the whole months in the
                period.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                className="btn-primary"
                onClick={download}
                disabled={!!packing}
              >
                {packing
                  ? packing.total
                    ? `Adding files… ${packing.done}/${packing.total}`
                    : "Building…"
                  : "↓ Download pack"}
              </button>
              <button
                className="btn-secondary"
                onClick={markSent}
                disabled={!!packing}
              >
                {sent ? "Mark as sent again" : "Mark as sent"}
              </button>
            </div>
            <p className={muted}>
              A big pack with lots of receipt photos downloads quicker on Wi-Fi.
            </p>
          </>
        )}

        {/* History */}
        {history.length > 0 && (
          <div className="card px-4 py-3">
            <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Sent to the accountant
            </div>
            {history.map((h) => (
              <div
                key={h.key}
                className="flex items-center gap-3 py-2 border-b border-gray-100 dark:border-gray-700 last:border-0 text-sm"
              >
                <button
                  className="flex-1 text-left text-blue-600 dark:text-blue-400"
                  onClick={() => {
                    if (h.key.startsWith("custom:")) {
                      const [, f, t] = h.key.split(":");
                      setFrom(f);
                      setTo(t);
                      setKey("custom");
                    } else setKey(h.key);
                  }}
                >
                  {h.label}
                </button>
                <span className={muted}>sent {day(h.sentAt)}</span>
                <button
                  className="text-gray-400 hover:text-red-600 text-xs"
                  aria-label="Remove from the sent list"
                  onClick={() => unmark(h)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
