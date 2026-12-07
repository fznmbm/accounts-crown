// ── Money for a month ────────────────────────────────────────────────────────
// One calculation for the Dashboard, Reports and (later) Month Close, so the
// numbers always agree (P1-05, agreed in the audit plan).
//
// Two views of a month:
//  - EARNED, for the work month: what we invoiced WSCC for it, what staff
//    earned for it, the profit, and how much has actually come in / gone out.
//  - CASH, for the calendar month: money into and out of the bank during it,
//    whichever work month it was for.
//
// Rules:
//  - Invoices count in their work month (month/year). Replaced invoices
//    (isRevised) are left out; credit notes are taken off.
//  - Staff cost earned = the month's allocations (drivers, PAs, cover,
//    extras). Staff paid = payments for that work month.
//  - "Still to come" is expected by: invoice date + WSCC's usual days to pay
//    (the median over the last 12 months of remittances).

import { getAllocTotalCost, invoiceKey, liveInvoiceFor } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const DAY = 86400000;

// Accepts "2026-10-31", "31/10/2026" or a timestamp
export function parseDay(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return new Date(v);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return new Date(y, +m[2] - 1, +m[1]);
  }
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

// "INV-1407" = "1407"; "1407-R1" and "CN-1407" stay separate (B-30)
const invNo = invoiceKey;

const isCredit = (i) => i.type === "credit_note";

/**
 * WSCC's usual days to pay: the median gap between invoice date and the
 * remittance that paid it, over remittances in the last 12 months.
 * Returns { days, sample } — days is null when there's nothing to go on.
 */
export function daysToPay({
  invoices = [],
  remittances = [],
  now = new Date(),
}) {
  const byNo = new Map();
  invoices
    .filter((i) => !isCredit(i) && !i.isRevised)
    .forEach((i) => byNo.set(invNo(i.invoiceNumber), i));
  const since = now.getTime() - 365 * DAY;
  const gaps = [];
  remittances.forEach((r) => {
    const paid = parseDay(r.paymentDate);
    if (!paid || paid.getTime() < since) return;
    (r.items || []).forEach((it) => {
      const inv =
        byNo.get(invNo(it.invoiceNumber)) ||
        liveInvoiceFor(invoices, it.invoiceNumber);
      const sent = inv && parseDay(inv.invoiceDate);
      if (!sent) return;
      const d = Math.round((paid - sent) / DAY);
      if (d >= 0 && d <= 200) gaps.push(d);
    });
  });
  if (gaps.length === 0) return { days: null, sample: 0 };
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const days =
    gaps.length % 2 ? gaps[mid] : Math.round((gaps[mid - 1] + gaps[mid]) / 2);
  return { days, sample: gaps.length };
}

/**
 * Everything about one month's money.
 * month is 0-11. Pass the arrays straight from useApp().
 */
export function getMonthMoney({
  month,
  year,
  invoices = [],
  remittances = [],
  allocations = [],
  payments = [],
  now = new Date(),
}) {
  const m = Number(month);
  const y = Number(year);

  // ── Earned (work month) ────────────────────────────────────────────────
  const monthInv = invoices.filter(
    (i) => i.month === m && i.year === y && !i.isRevised,
  );
  const real = monthInv.filter((i) => !isCredit(i));
  const credits = monthInv.filter(isCredit);

  const sum = (list, f) =>
    r2(list.reduce((s, x) => s + (Number(f(x)) || 0), 0));
  // Credit notes are stored negative, so adding them takes them off
  const invoicedGross = r2(
    sum(real, (i) => i.total) + sum(credits, (i) => i.total),
  );
  const vatInvoiced = r2(sum(real, (i) => i.vat) + sum(credits, (i) => i.vat));
  const netIncome = r2(invoicedGross - vatInvoiced);
  const creditTotal = r2(-sum(credits, (i) => i.total));

  const received = sum(real, (i) => i.paidAmount);
  // VAT inside what's been received, invoice by invoice
  const vatReceived = sum(real, (i) =>
    Number(i.total)
      ? (Number(i.paidAmount) || 0) * (Number(i.vat) / Number(i.total))
      : 0,
  );
  const stillToCome = r2(Math.max(0, invoicedGross - received));

  // When the rest should arrive
  const { days: usualDays, sample } = daysToPay({ invoices, remittances, now });
  let expectedBy = null;
  if (stillToCome > 0.01 && usualDays != null) {
    real
      .filter(
        (i) => (Number(i.total) || 0) - (Number(i.paidAmount) || 0) > 0.01,
      )
      .forEach((i) => {
        const sent = parseDay(i.invoiceDate) || new Date(y, m + 1, 1);
        const due = new Date(sent.getTime() + usualDays * DAY);
        if (!expectedBy || due > expectedBy) expectedBy = due;
      });
  }

  const monthAlloc = allocations.filter((a) => a.month === m && a.year === y);
  const staffCost = sum(monthAlloc, getAllocTotalCost);
  const earnedProfit = r2(netIncome - staffCost);
  const margin =
    netIncome > 0 ? Math.round((earnedProfit / netIncome) * 1000) / 10 : null;

  const workPayments = payments.filter(
    (p) => (p.periodMonth ?? p.month) === m && (p.periodYear ?? p.year) === y,
  );
  const staffPaid = sum(workPayments, (p) => p.amount);
  const staffStillOwed = r2(Math.max(0, staffCost - staffPaid));

  // What we keep: received without its VAT, minus staff paid for the month
  const keptSoFar = r2(received - vatReceived - staffPaid);

  // ── Cash (calendar month) ───────────────────────────────────────────────
  const inMonth = (v) => {
    const d = parseDay(v);
    return d && d.getMonth() === m && d.getFullYear() === y;
  };
  const cashIn = sum(
    remittances.filter((r) => inMonth(r.paymentDate)),
    (r) => r.total,
  );
  const cashOut = sum(
    payments.filter((p) => inMonth(p.date)),
    (p) => p.amount,
  );

  return {
    month: m,
    year: y,
    // earned
    invoiceCount: real.length,
    invoicedGross,
    creditTotal,
    vatInvoiced,
    netIncome,
    received,
    vatReceived,
    stillToCome,
    expectedBy,
    // The usual time to pay has passed and money is still to come
    overdue: !!expectedBy && expectedBy < now,
    usualDaysToPay: usualDays,
    daysToPaySample: sample,
    staffCost,
    staffPaid,
    staffStillOwed,
    earnedProfit,
    margin,
    keptSoFar,
    complete: stillToCome <= 0.01 && staffStillOwed <= 0.01,
    // cash
    cashIn,
    cashOut,
    cashNet: r2(cashIn - cashOut),
  };
}
