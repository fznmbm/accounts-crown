import { useMemo, useState } from "react";
import { useConfirm } from "../context/ConfirmContext";
import {
  fmt,
  fmtD,
  uid,
  cleanNum,
  invoiceKey,
  liveInvoiceFor,
  routeForNumber,
} from "../lib/utils";
import { paymentsFor } from "../lib/remittances";

// Check (or enter) a remittance before it's saved. Used for a PDF that's been
// read — every line can be corrected — and for one entered by hand, when the
// PDF can't be read or the client paid without one. The lines must add up to
// the remittance total, or you're asked before saving.

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const owedOn = (inv) =>
  r2((Number(inv.total) || 0) - (Number(inv.paidAmount) || 0));

export default function RemittanceEditor({
  initial, // { paymentNumber, paymentDate, total, items, fileName, source }
  invoices,
  routes,
  remittances = [], // saved ones — to show what's already been paid
  clientLabel,
  onCancel,
  onSave,
}) {
  const showConfirm = useConfirm();
  const manual = initial.source === "manual";
  const [paymentNumber, setPaymentNumber] = useState(
    initial.paymentNumber || "",
  );
  const [paymentDate, setPaymentDate] = useState(
    initial.paymentDate || new Date().toISOString().split("T")[0],
  );
  // The total printed on the remittance — what the lines must add up to
  const [stated, setStated] = useState(
    initial.total != null && initial.total !== ""
      ? r2(initial.total).toFixed(2)
      : "",
  );
  const [lines, setLines] = useState(() =>
    (initial.items || []).map((it) => ({
      key: uid(),
      invoiceNumber: String(it.invoiceNumber ?? ""),
      amount:
        it.amount == null || it.amount === "" ? "" : r2(it.amount).toFixed(2),
      check: !!it.check, // read by the general reader — please check
    })),
  );
  const [picking, setPicking] = useState(manual);

  const setLine = (key, field, value) =>
    setLines((ls) =>
      ls.map((l) => (l.key === key ? { ...l, [field]: value } : l)),
    );
  const removeLine = (key) => setLines((ls) => ls.filter((l) => l.key !== key));
  const addLine = (invoiceNumber = "", amount = "") =>
    setLines((ls) => [
      ...ls,
      { key: uid(), invoiceNumber, amount: String(amount), check: false },
    ]);

  const linesTotal = r2(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0));
  const statedNum = stated === "" ? null : r2(stated);
  const diff = statedNum == null ? 0 : r2(statedNum - linesTotal);
  const balanced = statedNum == null || Math.abs(diff) < 0.01;

  // Invoice numbers on more than one line (a misread, or typed twice)
  const dupKeys = useMemo(() => {
    const seen = new Map();
    lines.forEach((l) => {
      const k = invoiceKey(l.invoiceNumber);
      if (!Number.isNaN(k)) seen.set(k, (seen.get(k) || 0) + 1);
    });
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  }, [lines]);

  // Unpaid and part-paid invoices, to tick onto the remittance
  const unpaid = useMemo(
    () =>
      invoices
        .filter(
          (i) =>
            !i.isRevised &&
            i.type !== "credit_note" &&
            i.status !== "paid" &&
            owedOn(i) > 0.005,
        )
        .sort((a, b) =>
          String(a.invoiceNumber).localeCompare(
            String(b.invoiceNumber),
            undefined,
            { numeric: true },
          ),
        ),
    [invoices],
  );
  const lineFor = (inv) =>
    lines.find(
      (l) => invoiceKey(l.invoiceNumber) === invoiceKey(inv.invoiceNumber),
    );
  const togglePick = (inv) => {
    const l = lineFor(inv);
    if (l) removeLine(l.key);
    else addLine(String(inv.invoiceNumber), owedOn(inv).toFixed(2));
  };

  const routeLabel = (inv) => {
    const name =
      routeForNumber(routes, inv.routeNumber)?.name || inv.routeName || "";
    return `Route ${cleanNum(inv.routeNumber)}${name ? ` — ${name}` : ""}`;
  };

  // What a line matches, and anything odd about it
  const matchFor = (l) => {
    if (!String(l.invoiceNumber).trim())
      return { tone: "gray", text: "Enter the invoice number" };
    if (dupKeys.has(invoiceKey(l.invoiceNumber)))
      return { tone: "red", text: "This invoice is on more than one line" };
    const inv = liveInvoiceFor(invoices, l.invoiceNumber);
    if (!inv)
      return {
        tone: "amber",
        text: "⏳ Invoice not in the app yet — it will be marked paid when it's imported",
      };
    const owed = owedOn(inv);
    const amt = r2(l.amount);
    // What's been paid on it already, and by which remittance
    const before = paymentsFor(inv, remittances, invoices);
    const paidBefore = r2(inv.paidAmount);
    const refs = before
      .map(
        (p) =>
          `${p.rem.paymentNumber ? `#${p.rem.paymentNumber}` : "no ref"}, ${fmtD(p.rem.paymentDate)}`,
      )
      .join("; ");
    if (owed <= 0.005)
      return {
        tone: "amber",
        text: `⚠ ${routeLabel(inv)} · already paid in full${refs ? ` — remittance ${refs}` : ""}`,
      };
    const history =
      paidBefore > 0
        ? ` · already ${fmt(paidBefore)} paid${refs ? ` (remittance ${refs})` : ""}`
        : "";
    if (amt > owed + 0.02)
      return {
        tone: "amber",
        text: `✓ ${routeLabel(inv)}${history} · more than the ${fmt(owed)} still owed`,
      };
    if (amt < owed - 0.02)
      return {
        tone: "green",
        text: `✓ ${routeLabel(inv)}${history} · part payment (${fmt(owed)} owed)`,
      };
    return {
      tone: "green",
      text: `✓ ${routeLabel(inv)}${history}${paidBefore > 0 ? " — this pays the rest" : ""}`,
    };
  };
  const toneClass = {
    green: "text-green-700 dark:text-green-400",
    amber: "text-amber-700 dark:text-amber-400",
    red: "text-red-600 dark:text-red-400",
    gray: "text-gray-400 dark:text-gray-500",
  };

  const save = async () => {
    const clean = lines
      .map((l) => ({
        invoiceNumber: String(l.invoiceNumber).trim(),
        amount: r2(l.amount),
      }))
      .filter((l) => l.invoiceNumber || l.amount);
    if (!paymentDate)
      return showConfirm({
        title: "Enter the payment date",
        message: "Enter the date the money was paid into the bank.",
        type: "warning",
        confirmLabel: "OK",
      });
    if (!clean.length)
      return showConfirm({
        title: "No lines to save",
        message: "Add at least one invoice and the amount paid for it.",
        type: "warning",
        confirmLabel: "OK",
      });
    if (clean.some((l) => !l.invoiceNumber || !(l.amount > 0)))
      return showConfirm({
        title: "Some lines aren't complete",
        message:
          "Every line needs an invoice number and an amount above £0. Fill them in or remove them.",
        type: "warning",
        confirmLabel: "OK",
      });
    if (dupKeys.size)
      return showConfirm({
        title: "An invoice is on more than one line",
        message:
          "Put each invoice on one line — add the amounts together if it was paid twice in this remittance.",
        type: "warning",
        confirmLabel: "OK",
      });
    if (
      !balanced &&
      !(await showConfirm({
        title: "The lines don't add up to the total",
        message: `Lines add up to ${fmt(linesTotal)} but the remittance total is ${fmt(statedNum)} (${diff > 0 ? `${fmt(diff)} missing` : `${fmt(-diff)} too much`}). Save anyway?`,
        type: "warning",
        confirmLabel: "Save anyway",
      }))
    )
      return;
    onSave({
      paymentNumber: paymentNumber.trim(),
      paymentDate,
      // the remittance's own total when given, else what the lines add up to
      total: statedNum ?? linesTotal,
      items: clean,
      fileName: initial.fileName || "Entered by hand",
    });
  };

  return (
    <div className="card overflow-hidden border-blue-200 dark:border-blue-800">
      <div className="px-4 sm:px-5 py-3 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-100 dark:border-blue-800">
        <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">
          {manual ? "Enter remittance by hand" : "Check the remittance"}
        </p>
        <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
          {manual
            ? `Tick the ${clientLabel} invoices it paid, or add lines. Nothing is saved until you press Save.`
            : `Read from ${initial.fileName || "the PDF"}${initial.reader ? ` · ${initial.reader}` : ""} — check every line, correct anything that's wrong, then save.`}
        </p>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Remittance details */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="label mb-1 block">Payment number</span>
            <input
              className="input"
              value={paymentNumber}
              placeholder="Optional"
              onChange={(e) => setPaymentNumber(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="label mb-1 block">Paid into the bank on</span>
            <input
              className="input"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="label mb-1 block">Remittance total (£)</span>
            <input
              className="input"
              type="number"
              step="0.01"
              value={stated}
              placeholder={manual ? "As on the remittance" : ""}
              onChange={(e) => setStated(e.target.value)}
            />
          </label>
        </div>

        {/* Lines */}
        <div>
          <p className="label mb-2">Invoices paid ({lines.length})</p>
          {lines.length === 0 && (
            <p className="text-sm text-gray-400 dark:text-gray-500 mb-2">
              No lines yet.
            </p>
          )}
          <div className="space-y-2">
            {lines.map((l) => {
              const m = matchFor(l);
              return (
                <div
                  key={l.key}
                  className={`rounded-lg border px-3 py-2 ${
                    l.check
                      ? "border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-900/10"
                      : "border-gray-200 dark:border-gray-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-gray-400 text-sm">#</span>
                    <input
                      className="input font-mono text-sm py-1 w-28"
                      value={l.invoiceNumber}
                      placeholder="Invoice"
                      onChange={(e) =>
                        setLine(l.key, "invoiceNumber", e.target.value)
                      }
                    />
                    <span className="text-gray-400 text-sm">£</span>
                    <input
                      className="input text-sm py-1 flex-1 min-w-0 sm:flex-none sm:w-36 text-right"
                      type="number"
                      step="0.01"
                      value={l.amount}
                      placeholder="0.00"
                      onChange={(e) => setLine(l.key, "amount", e.target.value)}
                    />
                    <button
                      className="btn-ghost text-red-500 dark:text-red-400 px-2 sm:ml-auto"
                      title="Remove this line"
                      onClick={() => removeLine(l.key)}
                    >
                      ✕
                    </button>
                  </div>
                  <p className={`text-xs mt-1 ${toneClass[m.tone]}`}>
                    {l.check && (
                      <span className="text-amber-700 dark:text-amber-400">
                        Please check ·{" "}
                      </span>
                    )}
                    {m.text}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
            <button
              className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
              onClick={() => addLine()}
            >
              + Add a line
            </button>
            <button
              className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
              onClick={() => setPicking((p) => !p)}
            >
              {picking ? "Hide unpaid invoices" : "+ Pick from unpaid invoices"}
            </button>
          </div>
        </div>

        {/* Unpaid invoices to tick */}
        {picking && (
          <div className="rounded-lg border border-gray-200 dark:border-gray-700">
            <p className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700">
              Unpaid and part-paid invoices — tick the ones this remittance
              paid. The amount still owed is filled in; change it for a part
              payment.
            </p>
            {unpaid.length === 0 ? (
              <p className="px-3 py-3 text-sm text-gray-400">
                No unpaid invoices.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700">
                {unpaid.map((inv) => (
                  <label
                    key={inv.id}
                    className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50"
                  >
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded"
                      checked={!!lineFor(inv)}
                      onChange={() => togglePick(inv)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100">
                        #{inv.invoiceNumber}
                      </span>{" "}
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {routeLabel(inv)}
                        {inv.invoiceDate ? ` · ${fmtD(inv.invoiceDate)}` : ""}
                      </span>
                    </span>
                    <span className="text-sm font-medium text-gray-900 dark:text-gray-100 flex-shrink-0">
                      {fmt(owedOn(inv))}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {/* The check: lines against the remittance total */}
        <div
          className={`rounded-lg px-3 py-2 text-sm flex flex-wrap items-center justify-between gap-2 ${
            balanced
              ? "bg-green-50 dark:bg-green-900/20 text-green-800 dark:text-green-300"
              : "bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300"
          }`}
        >
          <span>
            Lines add up to <strong>{fmt(linesTotal)}</strong>
            {statedNum != null && (
              <>
                {" "}
                · remittance total <strong>{fmt(statedNum)}</strong>
              </>
            )}
          </span>
          <span className="font-semibold">
            {statedNum == null
              ? "Enter the remittance total to check"
              : balanced
                ? "✓ Matches"
                : diff > 0
                  ? `✕ ${fmt(diff)} missing`
                  : `✕ ${fmt(-diff)} too much`}
          </span>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button className="btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn-primary" onClick={save}>
            ✓ Save &amp; reconcile invoices
          </button>
        </div>
      </div>
    </div>
  );
}
