import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import { uid, fmt, MONTHS, MONTHS_SHORT } from "../lib/utils";
import { accountsSettings, financialYear } from "../lib/accounts";
import {
  runNet,
  runToHmrc,
  runCost,
  hmrcObligations,
  periodChoices,
  payePeriodFor,
  fmtPayDay,
  isoDay,
  HMRC_KINDS,
} from "../lib/payroll";

// P2-14 payroll register + P2-15 HMRC payments.

const today = () => isoDay(new Date());
const num = (v) => (v === "" || v == null ? "" : String(v));

const EMPTY_RUN = {
  employeeName: "Director",
  month: new Date().getMonth(),
  year: new Date().getFullYear(),
  payDate: "",
  gross: "",
  tax: "",
  employeeNi: "",
  employerNi: "",
  employeePension: "",
  employerPension: "",
  otherDeductions: "",
  notes: "",
};

const STATUS = {
  paid: ["chip-green", "Paid"],
  short: ["chip-red", "Short"],
  over: ["chip-amber", "Over"],
  unpaid: ["chip-red", "Not paid"],
  unknown: ["chip-gray", "Amount not known"],
};

export default function PayrollHmrc() {
  const {
    settings,
    setSettings,
    payrollRuns = [],
    setPayrollRuns,
    hmrcPayments = [],
    setHmrcPayments,
    vatReturns = [],
  } = useApp();
  const showConfirm = useConfirm();
  const acc = accountsSettings(settings);
  const [tab, setTab] = useState("payroll");

  // ── Financial year ────────────────────────────────────────────────────────
  const fyNow = financialYear(new Date(), acc);
  const fyList = [0, 1, 2, 3].map((i) =>
    financialYear(
      new Date(fyNow.end.getFullYear() - i, fyNow.end.getMonth(), 1),
      acc,
    ),
  );
  const [fyIdx, setFyIdx] = useState(0);
  const fy = fyList[fyIdx];
  const inFy = (p) => {
    const d = new Date(p.year, p.month, 15);
    return d >= fy.start && d <= fy.end;
  };
  const runs = payrollRuns
    .filter(inFy)
    .sort((a, b) => a.year - b.year || a.month - b.month);
  const tot = runs.reduce(
    (t, p) => ({
      gross: t.gross + p.gross,
      tax: t.tax + p.tax,
      eeNi: t.eeNi + p.employeeNi,
      erNi: t.erNi + p.employerNi,
      pension: t.pension + p.employeePension + p.employerPension,
      net: t.net + runNet(p),
      hmrc: t.hmrc + runToHmrc(p),
      cost: t.cost + runCost(p),
    }),
    {
      gross: 0,
      tax: 0,
      eeNi: 0,
      erNi: 0,
      pension: 0,
      net: 0,
      hmrc: 0,
      cost: 0,
    },
  );

  // ── Payroll form ──────────────────────────────────────────────────────────
  const [runEditing, setRunEditing] = useState(null); // run or "new"
  const [runForm, setRunForm] = useState(EMPTY_RUN);
  const rf = (k) => (e) => setRunForm((p) => ({ ...p, [k]: e.target.value }));
  const formNums = {
    gross: Number(runForm.gross) || 0,
    tax: Number(runForm.tax) || 0,
    employeeNi: Number(runForm.employeeNi) || 0,
    employerNi: Number(runForm.employerNi) || 0,
    employeePension: Number(runForm.employeePension) || 0,
    employerPension: Number(runForm.employerPension) || 0,
    otherDeductions: Number(runForm.otherDeductions) || 0,
  };

  const openRun = (p) => {
    setRunForm(
      p
        ? Object.fromEntries(
            Object.entries({ ...EMPTY_RUN, ...p }).map(([k, v]) => [
              k,
              typeof v === "number" && !["month", "year"].includes(k)
                ? num(v)
                : v,
            ]),
          )
        : EMPTY_RUN,
    );
    setRunEditing(p || "new");
  };

  // Next month with the same figures — nothing saved until Save
  const copyLast = () => {
    const last = [...payrollRuns].sort(
      (a, b) => b.year - a.year || b.month - a.month,
    )[0];
    if (!last) return openRun(null);
    const next = new Date(last.year, last.month + 1, 1);
    const { id: _id, createdAt: _c, payDate: _d, ...rest } = last;
    setRunForm({
      ...Object.fromEntries(
        Object.entries({ ...EMPTY_RUN, ...rest }).map(([k, v]) => [
          k,
          typeof v === "number" && !["month", "year"].includes(k) ? num(v) : v,
        ]),
      ),
      month: next.getMonth(),
      year: next.getFullYear(),
      payDate: "",
    });
    setRunEditing("new");
  };

  const saveRun = async () => {
    const month = Number(runForm.month);
    const year = Number(runForm.year);
    const name = (runForm.employeeName || "Director").trim();
    const clash = payrollRuns.find(
      (p) =>
        p.month === month &&
        p.year === year &&
        p.employeeName === name &&
        p.id !== runEditing?.id,
    );
    if (clash) {
      toast.error(
        `${name} already has a payroll entry for ${MONTHS[month]} ${year}.`,
      );
      return;
    }
    if (!formNums.gross) {
      toast.error("Please fill in the gross pay.");
      return;
    }
    const record = {
      ...runForm,
      ...formNums,
      employeeName: name,
      month,
      year,
      id: runEditing === "new" ? uid() : runEditing.id,
      createdAt: runEditing === "new" ? Date.now() : runEditing.createdAt,
    };
    const label = `${name} — ${MONTHS[month]} ${year}`;
    const saved = await setPayrollRuns(
      runEditing === "new"
        ? [...payrollRuns, record]
        : payrollRuns.map((p) => (p.id === record.id ? record : p)),
      {
        action: runEditing === "new" ? "create" : "update",
        id: record.id,
        label,
      },
    );
    if (!saved) return; // save failed — keep the form open
    toast.success(runEditing === "new" ? "Payroll added." : "Payroll updated.");
    setRunEditing(null);
  };

  const deleteRun = async () => {
    const r = runEditing;
    const yes = await showConfirm({
      title: `Delete payroll for ${MONTHS[r.month]} ${r.year}?`,
      message: `${r.employeeName} — gross ${fmt(r.gross)}.`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const saved = await setPayrollRuns(
      payrollRuns.filter((p) => p.id !== r.id),
      {
        action: "delete",
        id: r.id,
        label: `${r.employeeName} — ${MONTHS[r.month]} ${r.year}`,
      },
    );
    if (!saved) return;
    toast.success("Payroll deleted.");
    setRunEditing(null);
  };

  // ── HMRC ──────────────────────────────────────────────────────────────────
  const obligations = useMemo(
    () => hmrcObligations({ settings, payrollRuns, vatReturns, hmrcPayments }),
    [settings, payrollRuns, vatReturns, hmrcPayments],
  );
  const fyPaid = hmrcPayments
    .filter((h) => {
      const d = new Date(h.paidDate);
      return d >= fy.start && d <= fy.end;
    })
    .reduce((s, h) => s + h.amount, 0);

  const [payEditing, setPayEditing] = useState(null); // payment or "new"
  const [payForm, setPayForm] = useState({});
  const pf = (k) => (e) => setPayForm((p) => ({ ...p, [k]: e.target.value }));
  const choices = periodChoices(payForm.kind, settings);

  const openPay = (p, preset) => {
    setPayForm(
      p
        ? { ...p, amount: num(p.amount) }
        : {
            paidDate: today(),
            kind: "paye",
            periodKey: "",
            amount: "",
            reference: "",
            notes: "",
            ...preset,
          },
    );
    setPayEditing(p || "new");
  };

  const periodLabel = (h) => {
    if (!h.periodKey) return "";
    const o = obligations.find(
      (x) => x.kind === h.kind && x.key === h.periodKey,
    );
    if (o) return o.label.replace(/^(PAYE|VAT) /, "");
    if (h.kind === "paye")
      return payePeriodFor(
        new Date(h.periodKey),
        acc.payeFrequency === "quarterly",
      ).label;
    return h.periodKey;
  };

  const savePay = async () => {
    if (!payForm.paidDate || !(Number(payForm.amount) > 0)) {
      toast.error("Please fill in the date and the amount.");
      return;
    }
    if (["paye", "vat", "ct"].includes(payForm.kind) && !payForm.periodKey) {
      toast.error("Please choose which period this payment is for.");
      return;
    }
    const record = {
      ...payForm,
      amount: Number(payForm.amount),
      id: payEditing === "new" ? uid() : payEditing.id,
      createdAt: payEditing === "new" ? Date.now() : payEditing.createdAt,
    };
    const label = `${HMRC_KINDS[record.kind]} ${fmt(record.amount)} on ${record.paidDate}`;
    const saved = await setHmrcPayments(
      payEditing === "new"
        ? [...hmrcPayments, record]
        : hmrcPayments.map((h) => (h.id === record.id ? record : h)),
      {
        action: payEditing === "new" ? "create" : "update",
        id: record.id,
        label,
      },
    );
    if (!saved) return; // save failed — keep the form open
    toast.success(
      payEditing === "new" ? "Payment recorded." : "Payment updated.",
    );
    setPayEditing(null);
  };

  const deletePay = async () => {
    const h = payEditing;
    const yes = await showConfirm({
      title: "Delete this payment?",
      message: `${HMRC_KINDS[h.kind]} ${fmt(h.amount)} on ${h.paidDate}.`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const saved = await setHmrcPayments(
      hmrcPayments.filter((x) => x.id !== h.id),
      {
        action: "delete",
        id: h.id,
        label: `${HMRC_KINDS[h.kind]} ${fmt(h.amount)} on ${h.paidDate}`,
      },
    );
    if (!saved) return;
    toast.success("Payment deleted.");
    setPayEditing(null);
  };

  // Corporation Tax amounts from the accountant (kept with deadlines)
  const ctExpected = settings?.deadlines?.ctExpected || {};
  const ctYears = periodChoices("ct", settings).slice(0, 3);
  const saveCt = (key, value) =>
    setSettings({
      ...settings,
      deadlines: {
        ...(settings?.deadlines || {}),
        ctExpected: { ...ctExpected, [key]: value },
      },
    });

  const cell = "px-3 py-2 text-right whitespace-nowrap";
  const head =
    "px-3 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Payroll & HMRC"
        subtitle="Salary from the payslip, and every payment to HMRC"
        actions={
          <select
            className="input w-auto"
            value={fyIdx}
            onChange={(e) => setFyIdx(Number(e.target.value))}
            aria-label="Financial year"
          >
            {fyList.map((f, i) => (
              <option key={i} value={i}>
                {f.label}
              </option>
            ))}
          </select>
        }
      />
      <div className="page-body space-y-4">
        <div className="flex gap-1">
          {[
            ["payroll", "Payroll"],
            ["hmrc", "HMRC payments"],
          ].map(([k, label]) => (
            <button
              key={k}
              className={
                tab === k ? "btn-primary text-sm" : "btn-ghost text-sm"
              }
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "payroll" && (
          <>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => openRun(null)}>
                + Add month
              </button>
              {payrollRuns.length > 0 && (
                <button className="btn-secondary" onClick={copyLast}>
                  Copy last month
                </button>
              )}
            </div>
            {acc.payeFrequency === "none" && (
              <div className="alert-warn text-sm">
                Settings says there's no payroll. Set "PAYE paid to HMRC" in
                Settings → Accounts so PAYE deadlines and totals show.
              </div>
            )}
            <div className="card overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800/60">
                  <tr>
                    <th className={`${head} text-left`}>Month</th>
                    <th className={head}>Gross</th>
                    <th className={head}>Tax</th>
                    <th className={head}>Employee NI</th>
                    <th className={head}>Employer NI</th>
                    <th className={head}>Pension</th>
                    <th className={head}>Net pay</th>
                    <th className={head}>Owed to HMRC</th>
                    <th className={head}>Cost to company</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {runs.length === 0 && (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-3 py-6 text-center text-gray-500 dark:text-gray-400"
                      >
                        No payroll entered for this year yet.
                      </td>
                    </tr>
                  )}
                  {runs.map((p) => (
                    <tr
                      key={p.id}
                      className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/60"
                      onClick={() => openRun(p)}
                    >
                      <td className="px-3 py-2 whitespace-nowrap font-medium">
                        {MONTHS_SHORT[p.month]} {p.year}
                        {p.employeeName !== "Director" && (
                          <span className="text-xs text-gray-500">
                            {" "}
                            · {p.employeeName}
                          </span>
                        )}
                      </td>
                      <td className={cell}>{fmt(p.gross)}</td>
                      <td className={cell}>{fmt(p.tax)}</td>
                      <td className={cell}>{fmt(p.employeeNi)}</td>
                      <td className={cell}>{fmt(p.employerNi)}</td>
                      <td className={cell}>
                        {fmt(p.employeePension + p.employerPension)}
                      </td>
                      <td className={`${cell} font-medium`}>
                        {fmt(runNet(p))}
                      </td>
                      <td className={cell}>{fmt(runToHmrc(p))}</td>
                      <td className={cell}>{fmt(runCost(p))}</td>
                    </tr>
                  ))}
                </tbody>
                {runs.length > 0 && (
                  <tfoot className="bg-gray-50 dark:bg-gray-800/60 font-semibold">
                    <tr>
                      <td className="px-3 py-2">Total</td>
                      <td className={cell}>{fmt(tot.gross)}</td>
                      <td className={cell}>{fmt(tot.tax)}</td>
                      <td className={cell}>{fmt(tot.eeNi)}</td>
                      <td className={cell}>{fmt(tot.erNi)}</td>
                      <td className={cell}>{fmt(tot.pension)}</td>
                      <td className={cell}>{fmt(tot.net)}</td>
                      <td className={cell}>{fmt(tot.hmrc)}</td>
                      <td className={cell}>{fmt(tot.cost)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Owed to HMRC = tax + employee NI + employer NI. Cost to company =
              gross + employer NI + employer pension — this goes into Reports as
              Payroll. Tap a month to change it.
            </p>
          </>
        )}

        {tab === "hmrc" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-primary" onClick={() => openPay(null)}>
                + Record a payment
              </button>
              <span className="text-sm text-gray-600 dark:text-gray-400">
                Paid to HMRC in this financial year: <b>{fmt(fyPaid)}</b>
              </span>
            </div>

            <div className="card px-4 py-1">
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 pt-3">
                Due and paid
              </div>
              {obligations.length === 0 && (
                <p className="py-4 text-sm text-gray-500 dark:text-gray-400">
                  Nothing yet. PAYE comes from the payroll register, VAT from
                  returns marked filed on the VAT page, and Corporation Tax from
                  the amount below.
                </p>
              )}
              {obligations.map((o) => {
                const [cls, text] = STATUS[o.status];
                const left =
                  o.amountDue != null ? Math.max(0, o.amountDue - o.paid) : "";
                return (
                  <div
                    key={`${o.kind}:${o.key}`}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 border-b border-gray-100 dark:border-gray-700 last:border-0"
                  >
                    <div className="flex-1 min-w-[12rem]">
                      <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {o.label}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        Due {fmtPayDay(o.due)}
                        {o.amountDue != null && <> · owed {fmt(o.amountDue)}</>}
                        {o.paid > 0 && <> · paid {fmt(o.paid)}</>}
                      </div>
                    </div>
                    <span className={cls}>
                      {text}
                      {(o.status === "short" || o.status === "over") &&
                        ` ${fmt(Math.abs(o.diff))}`}
                    </span>
                    {o.status !== "paid" && o.status !== "over" && (
                      <button
                        className="btn-secondary text-xs py-1"
                        onClick={() =>
                          openPay(null, {
                            kind: o.kind,
                            periodKey: o.key,
                            amount: left
                              ? String(Math.round(left * 100) / 100)
                              : "",
                          })
                        }
                      >
                        Record payment
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="card p-4 space-y-2">
              <div className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Corporation Tax your accountant has worked out
              </div>
              {ctYears.map((c) => (
                <label
                  key={c.key}
                  className="flex flex-wrap items-center gap-2 text-sm"
                >
                  <span className="w-44">{c.label}</span>
                  <input
                    className="input w-32"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="£ amount"
                    defaultValue={ctExpected[c.key] ?? ""}
                    onBlur={(e) => {
                      const v = e.target.value;
                      if (String(ctExpected[c.key] ?? "") !== v)
                        saveCt(c.key, v);
                    }}
                  />
                </label>
              ))}
            </div>

            <div className="card px-4 py-1">
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 pt-3">
                Payments
              </div>
              {hmrcPayments.length === 0 && (
                <p className="py-4 text-sm text-gray-500 dark:text-gray-400">
                  No payments recorded yet.
                </p>
              )}
              {hmrcPayments.map((h) => (
                <button
                  key={h.id}
                  className="w-full text-left flex items-center gap-3 py-3 border-b border-gray-100 dark:border-gray-700 last:border-0"
                  onClick={() => openPay(h)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                      {HMRC_KINDS[h.kind]}
                      {periodLabel(h) && (
                        <span className="font-normal text-gray-500">
                          {" "}
                          · {periodLabel(h)}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      {fmtPayDay(new Date(h.paidDate))}
                      {h.reference && ` · ref ${h.reference}`}
                      {h.notes && ` · ${h.notes}`}
                    </div>
                  </div>
                  <div className="text-sm font-semibold">{fmt(h.amount)}</div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Payroll month */}
      {runEditing && (
        <Modal
          title={
            runEditing === "new"
              ? "Add payroll"
              : `Payroll — ${MONTHS[runEditing.month]} ${runEditing.year}`
          }
          onClose={() => setRunEditing(null)}
        >
          <div className="space-y-4">
            <FormGrid cols={3}>
              <FormField label="Employee">
                <input
                  className="input"
                  value={runForm.employeeName}
                  onChange={rf("employeeName")}
                />
              </FormField>
              <FormField label="Pay month">
                <div className="flex gap-2">
                  <select
                    className="input"
                    value={runForm.month}
                    onChange={rf("month")}
                  >
                    {MONTHS.map((m, i) => (
                      <option key={m} value={i}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input w-24"
                    type="number"
                    inputMode="numeric"
                    value={runForm.year}
                    onChange={rf("year")}
                  />
                </div>
              </FormField>
              <FormField
                label="Pay date (optional)"
                hint="Sets which PAYE period it's in"
              >
                <input
                  className="input"
                  type="date"
                  value={runForm.payDate}
                  onChange={rf("payDate")}
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={3}>
              {[
                ["gross", "Gross pay"],
                ["tax", "Income Tax"],
                ["employeeNi", "Employee NI"],
                ["employerNi", "Employer NI"],
                ["employeePension", "Employee pension"],
                ["employerPension", "Employer pension"],
                ["otherDeductions", "Other deductions"],
              ].map(([k, label]) => (
                <FormField key={k} label={label}>
                  <input
                    className="input"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={runForm[k]}
                    onChange={rf(k)}
                  />
                </FormField>
              ))}
            </FormGrid>
            <div className="metric grid grid-cols-3 gap-2 text-center text-sm">
              <div>
                <div className="text-xs text-gray-500">Net pay</div>
                <b>{fmt(runNet(formNums))}</b>
              </div>
              <div>
                <div className="text-xs text-gray-500">Owed to HMRC</div>
                <b>{fmt(runToHmrc(formNums))}</b>
              </div>
              <div>
                <div className="text-xs text-gray-500">Cost to company</div>
                <b>{fmt(runCost(formNums))}</b>
              </div>
            </div>
            <FormField label="Notes (optional)">
              <input
                className="input"
                value={runForm.notes}
                onChange={rf("notes")}
              />
            </FormField>
          </div>
          <ModalFooter>
            {runEditing !== "new" && (
              <button
                className="btn-ghost text-red-600 dark:text-red-400 mr-auto"
                onClick={deleteRun}
              >
                Delete
              </button>
            )}
            <button
              className="btn-secondary"
              onClick={() => setRunEditing(null)}
            >
              Cancel
            </button>
            <button className="btn-primary" onClick={saveRun}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* HMRC payment */}
      {payEditing && (
        <Modal
          title={
            payEditing === "new" ? "Record a payment to HMRC" : "HMRC payment"
          }
          onClose={() => setPayEditing(null)}
          size="sm"
        >
          <div className="space-y-4">
            <FormGrid cols={2}>
              <FormField label="Paid on">
                <input
                  className="input"
                  type="date"
                  value={payForm.paidDate}
                  onChange={pf("paidDate")}
                />
              </FormField>
              <FormField label="Amount">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={payForm.amount}
                  onChange={pf("amount")}
                />
              </FormField>
              <FormField label="What for">
                <select
                  className="input"
                  value={payForm.kind}
                  onChange={(e) =>
                    setPayForm((p) => ({
                      ...p,
                      kind: e.target.value,
                      periodKey: "",
                    }))
                  }
                >
                  {Object.entries(HMRC_KINDS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </FormField>
              {choices.length > 0 && (
                <FormField label="Period">
                  <select
                    className="input"
                    value={payForm.periodKey}
                    onChange={pf("periodKey")}
                  >
                    <option value="">Choose…</option>
                    {/* keep a period that's no longer in the list */}
                    {payForm.periodKey &&
                      !choices.some((c) => c.key === payForm.periodKey) && (
                        <option value={payForm.periodKey}>
                          {periodLabel(payForm)}
                        </option>
                      )}
                    {choices.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </FormGrid>
            <FormField label="Payment reference (optional)">
              <input
                className="input"
                value={payForm.reference}
                onChange={pf("reference")}
              />
            </FormField>
            <FormField label="Notes (optional)">
              <input
                className="input"
                value={payForm.notes}
                onChange={pf("notes")}
              />
            </FormField>
          </div>
          <ModalFooter>
            {payEditing !== "new" && (
              <button
                className="btn-ghost text-red-600 dark:text-red-400 mr-auto"
                onClick={deletePay}
              >
                Delete
              </button>
            )}
            <button
              className="btn-secondary"
              onClick={() => setPayEditing(null)}
            >
              Cancel
            </button>
            <button className="btn-primary" onClick={savePay}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
