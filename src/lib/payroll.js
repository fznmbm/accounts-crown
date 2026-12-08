// ── Payroll and HMRC payments (P2-14, P2-15) ─────────────────────────────────
// Payroll figures are copied from the payslip / payroll report each month.
// From them: net pay, what's owed to HMRC per PAYE period, and the cost to
// the company (for Reports). HMRC payments are matched against what was due:
// PAYE from the register, VAT from the filed return, Corporation Tax from the
// amount the accountant gives (settings.deadlines.ctExpected).

import { accountsSettings, vatPeriodFor } from "./accounts";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const lastDay = (y, m) => new Date(y, m + 1, 0);
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s) => {
  const [y, m, d] = String(s || "")
    .slice(0, 10)
    .split("-")
    .map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
};
const fmtDay = (d) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const HMRC_KINDS = {
  paye: "PAYE (tax and NI)",
  vat: "VAT",
  ct: "Corporation Tax",
  penalty: "Penalty or interest",
  other: "Other",
};

// ── One payroll run ──────────────────────────────────────────────────────────
export const runNet = (p) =>
  r2(
    p.gross -
      p.tax -
      p.employeeNi -
      p.employeePension -
      (Number(p.otherDeductions) || 0),
  );
export const runToHmrc = (p) => r2(p.tax + p.employeeNi + p.employerNi);
export const runCost = (p) => r2(p.gross + p.employerNi + p.employerPension);

/** The date a run was paid: pay date, or the last day of its month */
const runDate = (p) => fromIso(p.payDate) || lastDay(p.year, p.month);

/**
 * The PAYE period a pay date falls in. Tax months run 6th–5th.
 * Returns { end: Date (the 5th), key: "YYYY-MM-05", label, due: Date (22nd) }
 */
export function payePeriodFor(date, quarterly) {
  const d = new Date(date);
  // the 5th that ends this tax month
  let end = new Date(
    d.getFullYear(),
    d.getMonth() + (d.getDate() >= 6 ? 1 : 0),
    5,
  );
  if (quarterly) {
    // quarters end 5 Jan, 5 Apr, 5 Jul, 5 Oct
    while (![0, 3, 6, 9].includes(end.getMonth()))
      end = new Date(end.getFullYear(), end.getMonth() + 1, 5);
  }
  const start = new Date(
    end.getFullYear(),
    end.getMonth() - (quarterly ? 3 : 1),
    6,
  );
  const short = (x) =>
    `${x.getDate()} ${x.toLocaleDateString("en-GB", { month: "short" })}`;
  return {
    end,
    key: iso(end),
    label: `${short(start)} – ${short(end)} ${end.getFullYear()}`,
    due: new Date(end.getFullYear(), end.getMonth(), 22),
  };
}

// ── What's due to HMRC, and what was paid ────────────────────────────────────

/**
 * Every HMRC obligation the app knows the amount of (or that has a payment),
 * with what was paid against it.
 * Each: { kind, key, label, due (Date), amountDue (number|null), paid,
 *   payments: [...], status: "paid"|"short"|"over"|"unpaid"|"unknown", diff }
 */
export function hmrcObligations({
  settings,
  payrollRuns = [],
  vatReturns = [],
  hmrcPayments = [],
}) {
  const acc = accountsSettings(settings);
  const quarterly = acc.payeFrequency === "quarterly";
  const map = new Map();
  const get = (kind, key, make) => {
    const id = `${kind}:${key}`;
    if (!map.has(id))
      map.set(id, { kind, key, payments: [], paid: 0, ...make() });
    return map.get(id);
  };

  // PAYE — from the register
  if (acc.payeFrequency !== "none")
    payrollRuns.forEach((p) => {
      const per = payePeriodFor(runDate(p), quarterly);
      const o = get("paye", per.key, () => ({
        label: `PAYE ${per.label}`,
        due: per.due,
        amountDue: 0,
      }));
      o.amountDue = r2(o.amountDue + runToHmrc(p));
    });

  // VAT — the box 5 figure from returns marked filed or paid
  vatReturns.forEach((v) => {
    const box5 = v.filedFigures?.[5] ?? v.filedFigures?.["5"];
    if (box5 == null || box5 === "") return;
    const [y, m] = v.periodKey.split("-").map(Number);
    const per = vatPeriodFor(m - 1, y, acc);
    get("vat", v.periodKey, () => ({
      label: `VAT ${per.label}`,
      due: per.dueDate,
      amountDue: r2(box5),
    }));
  });

  // Corporation Tax — amount the accountant gave, per year end
  const ct = settings?.deadlines?.ctExpected || {};
  Object.entries(ct).forEach(([fyIso, amount]) => {
    if (amount === "" || amount == null) return;
    const fy = fromIso(fyIso);
    const due = new Date(
      lastDay(fy.getFullYear(), fy.getMonth() + 9).getTime() + 86400000,
    );
    get("ct", fyIso, () => ({
      label: `Corporation Tax — year to ${fmtDay(fy)}`,
      due,
      amountDue: r2(amount),
    }));
  });

  // Payments
  hmrcPayments.forEach((h) => {
    if (!["paye", "vat", "ct"].includes(h.kind) || !h.periodKey) return;
    const o = get(h.kind, h.periodKey, () => {
      // a payment for something the app has no amount for
      if (h.kind === "vat") {
        const [y, m] = h.periodKey.split("-").map(Number);
        const per = vatPeriodFor(m - 1, y, acc);
        return { label: `VAT ${per.label}`, due: per.dueDate, amountDue: null };
      }
      if (h.kind === "paye") {
        const per = payePeriodFor(fromIso(h.periodKey), quarterly);
        return { label: `PAYE ${per.label}`, due: per.due, amountDue: null };
      }
      const fy = fromIso(h.periodKey);
      return {
        label: `Corporation Tax — year to ${fmtDay(fy)}`,
        due: new Date(
          lastDay(fy.getFullYear(), fy.getMonth() + 9).getTime() + 86400000,
        ),
        amountDue: null,
      };
    });
    o.payments.push(h);
    o.paid = r2(o.paid + h.amount);
  });

  // VAT marked paid on the VAT page counts too, unless it's also recorded here
  vatReturns.forEach((v) => {
    if (v.status !== "paid" || v.paidAmount == null) return;
    const o = map.get(`vat:${v.periodKey}`);
    if (!o || o.payments.length) return;
    o.payments.push({
      id: `vatpage:${v.id}`,
      paidDate: v.paidAt || "",
      kind: "vat",
      periodKey: v.periodKey,
      amount: Number(v.paidAmount) || 0,
      reference: v.hmrcReference || "",
      fromVatPage: true,
    });
    o.paid = r2(o.paid + (Number(v.paidAmount) || 0));
  });

  return [...map.values()]
    .map((o) => {
      const diff = o.amountDue == null ? null : r2(o.paid - o.amountDue);
      const status =
        o.amountDue == null
          ? "unknown"
          : o.paid === 0
            ? o.amountDue === 0
              ? "paid"
              : "unpaid"
            : Math.abs(diff) < 0.01
              ? "paid"
              : diff < 0
                ? "short"
                : "over";
      return { ...o, diff, status };
    })
    .sort((a, b) => b.due - a.due);
}

/** Choices for "which period" when recording a payment, newest first */
export function periodChoices(kind, settings, now = new Date()) {
  const acc = accountsSettings(settings);
  const out = [];
  if (kind === "paye") {
    const q = acc.payeFrequency === "quarterly";
    let per = payePeriodFor(now, q);
    for (let i = 0; i < (q ? 8 : 24); i++) {
      out.push({ key: per.key, label: per.label });
      const before = new Date(
        per.end.getFullYear(),
        per.end.getMonth() - (q ? 3 : 1),
        5,
      );
      per = payePeriodFor(before, q);
    }
  } else if (kind === "vat") {
    let p = vatPeriodFor(now.getMonth(), now.getFullYear(), acc);
    for (let i = 0; i < 12; i++) {
      out.push({ key: p.key, label: p.label });
      const before = new Date(p.start.getFullYear(), p.start.getMonth() - 1, 1);
      p = vatPeriodFor(before.getMonth(), before.getFullYear(), acc);
    }
  } else if (kind === "ct") {
    const endM = Number(acc.yearEndMonth);
    let y = now.getFullYear() + (now.getMonth() > endM ? 0 : -1);
    for (let i = 0; i < 6; i++, y--) {
      const fy = lastDay(y, endM);
      out.push({ key: iso(fy), label: `Year to ${fmtDay(fy)}` });
    }
  }
  return out;
}

// ── Company costs for Reports ────────────────────────────────────────────────

/** What an expense costs the company: net if the VAT can be claimed back */
export const expenseCost = (e, acc) =>
  acc.vatRegistered &&
  e.hasVatReceipt &&
  (acc.vatScheme !== "flat" || e.isCapitalAsset)
    ? Number(e.net) || 0
    : Number(e.gross) || 0;

/** Expenses and payroll cost in one month (by expense date / pay month) */
export function monthCosts({
  month,
  year,
  expenses = [],
  payrollRuns = [],
  settings,
}) {
  const acc = accountsSettings(settings);
  const exp = r2(
    expenses
      .filter((e) => {
        const d = fromIso(e.date);
        return d && d.getMonth() === month && d.getFullYear() === year;
      })
      .reduce((s, e) => s + expenseCost(e, acc), 0),
  );
  const pay = r2(
    payrollRuns
      .filter((p) => p.month === month && p.year === year)
      .reduce((s, p) => s + runCost(p), 0),
  );
  return { expenses: exp, payroll: pay };
}

export { fmtDay as fmtPayDay, iso as isoDay };
