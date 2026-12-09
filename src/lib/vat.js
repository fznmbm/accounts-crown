// ── VAT ──────────────────────────────────────────────────────────────────────
// Phase 2 (P2-02 to P2-05). One calculation for the VAT page, its pack for
// the accountant and the Dashboard, so the numbers always agree.
//
// Built to explain VAT in plain English first: what you collected, what you
// claim back, what you owe, what is left out and why. The HMRC boxes are
// worked out from the same lines.
//
// Every scheme, for every client (settings.accounts):
//  - standard   sales by invoice date, expenses by expense date
//  - cash       sales by the date the money came in (remittances),
//               expenses by the date paid. Credit notes count through the
//               remittances that net them off, never on their own.
//  - flat       flat-rate % × VAT-inclusive turnover (invoiced or received,
//               flatRateTurnover). Box 4 only for capital assets of £2,000+.
//  - Periods (monthly, quarterly, annual) come from accounts.js.
//
// Lines: every figure is built from lines, so any figure can show what is
// behind it. A line is
//   { key, kind, side: "out"|"in", date, label, sub, net, vat, gross, ref }
// side "out" = VAT you owe (sales), "in" = VAT you claim back (costs).
//
// Filed returns (vat_returns rows) freeze their lines. If anything inside a
// filed period changes later, the difference is carried into the next return
// that hasn't been filed, as a correction.

import { accountsSettings, vatPeriodFor, expenseCategories } from "./accounts";
import { parseDay } from "./money";
import { getAllocTotalCost, invoiceKey, liveInvoiceFor } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pounds = (n) => Math.trunc(Number(n) || 0); // boxes 6–9: whole pounds
const DAY = 86400000;
const STANDARD_RATE = 20;

// Expense categories with no VAT at all (not on the return, not even Box 7).
// Each client can change this per category (Settings → Expenses).
export const NOT_ON_VAT_DEFAULT = [
  "Vehicle tax & MOT",
  "Licensing & badges",
  "Use of home",
  "Mileage allowance",
];

// Flat rate only: categories that count as "goods" for HMRC's limited cost
// business test. A starting point the accountant should confirm.
export const FLAT_RATE_GOODS_DEFAULT = [
  "Fuel",
  "Office & stationery",
  "Uniform & equipment",
];

export const CAPITAL_ASSET_MIN = 2000; // flat rate: single asset, inc. VAT

// HMRC: errors up to £10,000, or 1% of Box 6 up to £50,000, can be corrected
// on the next return; above that they must be reported separately (VAT652).
export const correctionLimit = (box6) =>
  Math.max(10000, Math.min(50000, (Number(box6) || 0) * 0.01));

// "INV-1407" = "1407"; "1407-R1" and "CN-1407" stay separate (B-30)
const invNo = invoiceKey;
const isCredit = (i) => i.type === "credit_note";

/** VAT settings with VAT-page defaults filled in */
export function vatSettings(settings = {}) {
  const acc = accountsSettings(settings);
  const cats = expenseCategories(settings);
  return {
    ...acc,
    scheme: acc.vatScheme || "standard",
    flatRate: Number(acc.flatRatePercent) || 0,
    flatRateTurnover:
      acc.flatRateTurnover === "received" ? "received" : "invoiced",
    staffInBox7: acc.staffInBox7 !== false,
    // First return worked out in the app ("YYYY-MM" of its last month).
    // Earlier returns were filed outside it and are left alone.
    vatStartKey: acc.vatStartKey || "",
    notOnVat: new Set(
      cats
        .filter((c) => c.notOnVat ?? NOT_ON_VAT_DEFAULT.includes(c.name))
        .map((c) => c.name),
    ),
    goods: new Set(
      cats
        .filter(
          (c) => c.flatRateGoods ?? FLAT_RATE_GOODS_DEFAULT.includes(c.name),
        )
        .map((c) => c.name),
    ),
  };
}

// ── Periods ──────────────────────────────────────────────────────────────────

const dayAfter = (d) => new Date(d.getTime() + DAY);
const inPeriod = (d, p) => !!d && d >= p.start && d < dayAfter(p.end);

/** The period after this one */
export const nextPeriod = (p, acc) => {
  const d = dayAfter(p.end);
  return vatPeriodFor(d.getMonth(), d.getFullYear(), acc);
};

/** Where an invoice sits in time: its date, or the 1st after its work month */
const invoiceDay = (i) =>
  parseDay(i.invoiceDate) ||
  (i.year != null && i.month != null ? new Date(i.year, i.month + 1, 1) : null);

// ── Matching remittances to invoices ─────────────────────────────────────────

function invoiceIndex(invoices) {
  const live = invoices.filter((i) => !i.isRevised);
  const inv = new Map();
  const cn = new Map();
  live.forEach((i) => (isCredit(i) ? cn : inv).set(invNo(i.invoiceNumber), i));
  // a remittance naming a replaced invoice pays its live revision (B-30)
  invoices
    .filter((i) => i.isRevised && !isCredit(i))
    .forEach((i) => {
      const n = invNo(i.invoiceNumber);
      if (!inv.has(n)) inv.set(n, liveInvoiceFor(invoices, i.invoiceNumber));
    });
  return {
    find: (number, amount) => {
      // a credit can be listed as "CN-5012" or as "5012" with a minus amount
      const k = String(invNo(number));
      const plain = k.replace(/^CN-/, "");
      const credit = k.startsWith("CN-") || amount < 0;
      const c = cn.get(`CN-${plain}`) || cn.get(plain);
      const i = inv.get(plain);
      return (credit ? c || i : i || c) || null;
    },
  };
}

/** Every remittance line with its date, matched invoice and VAT inside it */
export function receiptLines({ invoices = [], remittances = [] }) {
  const idx = invoiceIndex(invoices);
  const out = [];
  remittances.forEach((r) => {
    const date = parseDay(r.paymentDate);
    (r.items || []).forEach((it, n) => {
      const amount = r2(it.amount);
      const inv = idx.find(it.invoiceNumber, amount);
      const ratio =
        inv && Number(inv.total)
          ? Number(inv.vat) / Number(inv.total)
          : STANDARD_RATE / (100 + STANDARD_RATE);
      const vat = r2(amount * ratio);
      out.push({
        key: `rem:${r.id}:${n}`,
        kind: amount < 0 ? "credit" : "receipt",
        side: "out",
        date,
        label: `#${it.invoiceNumber}${inv?.routeNumber ? ` · Route ${inv.routeNumber}` : ""}`,
        sub: `Remittance ${r.paymentNumber || ""}`.trim(),
        gross: amount,
        vat,
        net: r2(amount - vat),
        invoice: inv,
        matched: !!inv,
        ref: { type: "remittance", id: r.id, invoiceId: inv?.id || null },
      });
    });
  });
  return out;
}

// ── Lines for one period ─────────────────────────────────────────────────────

function saleLine(i) {
  const gross = r2(i.total);
  const vat = r2(i.vat);
  return {
    key: `inv:${i.id}`,
    kind: isCredit(i) ? "credit" : "sale",
    side: "out",
    date: invoiceDay(i),
    label: `${isCredit(i) ? "Credit note" : "Invoice"} #${i.invoiceNumber}`,
    sub: i.routeNumber ? `Route ${i.routeNumber}` : "",
    gross,
    vat,
    net: r2(gross - vat),
    undated: !parseDay(i.invoiceDate),
    ref: { type: "invoice", id: i.id },
  };
}

function expenseLine(e, date) {
  return {
    key: `exp:${e.id}`,
    kind: "expense",
    side: "in",
    date,
    label: e.supplier || e.category,
    sub: e.category,
    gross: r2(e.gross),
    vat: r2(e.vat),
    net: r2(e.net),
    hasReceiptFile: !!e.receiptPath,
    ref: { type: "expense", id: e.id },
  };
}

/**
 * The lines that make up one period, before adjustments and corrections.
 * Returns { out, in, excluded, receipts } — excluded lines say why they're
 * left out: next_period · no_vat_receipt · not_on_vat · flat_rate.
 */
export function periodLines(period, data, vs) {
  const {
    invoices = [],
    remittances = [],
    expenses = [],
    payments = [],
    allocations = [],
    staff = [],
  } = data;
  const scheme = vs.scheme;
  const out = [];
  const inn = [];
  const excluded = [];
  const live = invoices.filter((i) => !i.isRevised);
  const receipts = receiptLines({ invoices, remittances });

  // ── Sales ──
  const byReceipt =
    scheme === "cash" ||
    (scheme === "flat" && vs.flatRateTurnover === "received");
  if (byReceipt) {
    receipts
      .filter((l) => inPeriod(l.date, period))
      .forEach((l) => out.push(l));
  } else {
    live
      .map(saleLine)
      .filter((l) => inPeriod(l.date, period))
      .forEach((l) => out.push(l));
  }

  if (scheme === "flat") {
    // Flat rate: VAT owed is a % of the VAT-inclusive amount
    out.forEach((l) => {
      l.flatVat = r2((l.gross * vs.flatRate) / 100);
    });
  }

  // ── Expenses ──
  expenses.forEach((e) => {
    const spent = parseDay(e.date);
    const paid = parseDay(e.paidDate) || spent;
    const date = scheme === "cash" ? paid : spent;
    const line = expenseLine(e, date);
    if (!inPeriod(date, period)) {
      // cash: dated in the period but paid after it → next period
      if (scheme === "cash" && inPeriod(spent, period) && paid > period.end)
        excluded.push({ ...line, reason: "next_period", date: paid });
      return;
    }
    if (vs.notOnVat.has(e.category)) {
      excluded.push({ ...line, reason: "not_on_vat" });
      return;
    }
    if (scheme === "flat") {
      const capital = e.isCapitalAsset && line.gross >= CAPITAL_ASSET_MIN;
      if (capital && e.hasVatReceipt && line.vat > 0)
        inn.push({ ...line, capital });
      else
        excluded.push({
          ...line,
          reason: "flat_rate",
          goods: vs.goods.has(e.category),
        });
      return;
    }
    if (line.vat > 0 && !e.hasVatReceipt) {
      // still a cost in Box 7; the VAT needs a proper VAT receipt
      inn.push({ ...line, vat: 0, vatMissing: line.vat });
      excluded.push({ ...line, reason: "no_vat_receipt" });
      return;
    }
    inn.push(line);
  });

  // ── Drivers and PAs (no VAT, Box 7 only) ──
  if (scheme !== "flat" && vs.staffInBox7) {
    const name = (id) => staff.find((s) => s.id === id)?.name || "Staff";
    if (scheme === "cash") {
      payments.forEach((p) => {
        const date = parseDay(p.date);
        if (!inPeriod(date, period)) return;
        const amount = r2(p.amount);
        inn.push({
          key: `pay:${p.id}`,
          kind: "staff",
          side: "in",
          date,
          label: p.isExternal ? p.externalName || "External" : name(p.staffId),
          sub: "Staff payment",
          gross: amount,
          vat: 0,
          net: amount,
          ref: { type: "payment", id: p.id },
        });
      });
    } else {
      // standard: what staff earned for the work month, dated its last day
      allocations.forEach((a) => {
        const date = new Date(a.year, a.month + 1, 0);
        if (!inPeriod(date, period)) return;
        const cost = r2(getAllocTotalCost(a));
        if (!cost) return;
        inn.push({
          key: `alloc:${a.id}`,
          kind: "staff",
          side: "in",
          date,
          label: `Route ${a.routeNumber || ""}`.trim(),
          sub: "Driver/PA cost",
          gross: cost,
          vat: 0,
          net: cost,
          ref: { type: "allocation", id: a.id },
        });
      });
    }
  }

  return { out, in: inn, excluded, receipts };
}

/** What a line adds to the VAT owed (+) or claimed back (+) */
const vatOf = (l) => (l.flatVat != null ? l.flatVat : l.vat);

/** A filed return's lines, kept as they stood when it was filed */
export function freezeLines(lines) {
  return [...lines.out, ...lines.in].map((l) => ({
    key: l.key,
    side: l.side,
    vat: r2(vatOf(l)),
    label: l.label,
    date: l.date ? l.date.toISOString().slice(0, 10) : null,
  }));
}

// ── Corrections carried from filed returns ───────────────────────────────────

const isFiled = (row) =>
  row && (row.status === "filed" || row.status === "paid");

/**
 * Changes since filing, for every filed return before `period`, that land in
 * `period` (the first return after them that hasn't been filed).
 * Each: { fromKey, fromLabel, key, side, vat, label, date }
 * vat is the change: + means more owed (side out) or more back (side in).
 */
export function correctionsFor(period, data, vs, rows) {
  const byKey = new Map(rows.map((r) => [r.periodKey, r]));
  if (isFiled(byKey.get(period.key))) return [];

  // already carried into a later filed return
  const settled = new Map();
  rows.filter(isFiled).forEach((r) =>
    (r.frozen?.corrections || []).forEach((c) => {
      const k = `${c.fromKey}|${c.key}`;
      settled.set(k, r2((settled.get(k) || 0) + c.vat));
    }),
  );

  const out = [];
  rows
    .filter(
      (r) =>
        isFiled(r) &&
        r.frozen?.lines &&
        r.periodKey < period.key &&
        (!vs.vatStartKey || r.periodKey >= vs.vatStartKey),
    )
    .forEach((r) => {
      // does this correction land here? Only if every period in between is filed
      const [y, m] = r.periodKey.split("-").map(Number);
      let p = nextPeriod(vatPeriodFor(m - 1, y, vs), vs);
      let guard = 0;
      while (p.key < period.key && isFiled(byKey.get(p.key)) && guard++ < 60)
        p = nextPeriod(p, vs);
      if (p.key !== period.key) return;

      const filedP = vatPeriodFor(m - 1, y, vs);
      const now = periodLines(filedP, data, vs);
      const nowMap = new Map(
        [...now.out, ...now.in].map((l) => [
          l.key,
          { ...l, vat: r2(vatOf(l)) },
        ]),
      );
      const thenMap = new Map(r.frozen.lines.map((l) => [l.key, l]));
      const keys = new Set([...nowMap.keys(), ...thenMap.keys()]);
      keys.forEach((key) => {
        const a = nowMap.get(key);
        const b = thenMap.get(key);
        const diff = r2(
          (a?.vat || 0) -
            (b?.vat || 0) -
            (settled.get(`${r.periodKey}|${key}`) || 0),
        );
        if (Math.abs(diff) < 0.01) return;
        out.push({
          fromKey: r.periodKey,
          fromLabel: filedP.label,
          key,
          side: (a || b).side,
          vat: diff,
          label: (a || b).label,
          date: a?.date || (b?.date ? parseDay(b.date) : null),
          change: !b ? "added" : !a ? "removed" : "changed",
        });
      });
    });
  return out;
}

// ── Status ───────────────────────────────────────────────────────────────────

/**
 * { key, label, daysLeft } — key: outside · open · ready · pack_sent ·
 * overdue · filed · paid. Overdue = past the due date and not filed.
 */
export function vatStatus(period, row, now = new Date(), startKey = "") {
  const daysLeft = Math.ceil((period.dueDate - now) / DAY);
  if (startKey && period.key < startKey && !row)
    return { key: "outside", label: "Filed outside the app", daysLeft };
  if (row?.status === "paid") return { key: "paid", label: "Paid", daysLeft };
  if (row?.status === "filed")
    return { key: "filed", label: "Filed", daysLeft, unpaid: true };
  if (now < dayAfter(period.end))
    return { key: "open", label: "Open", daysLeft };
  if (daysLeft < 0)
    return { key: "overdue", label: `Overdue ${-daysLeft} days`, daysLeft };
  if (row?.status === "pack_sent")
    return { key: "pack_sent", label: "Pack sent", daysLeft };
  return { key: "ready", label: `Due in ${daysLeft} days`, daysLeft };
}

// ── One period, everything ───────────────────────────────────────────────────

const sum = (list, f) => r2(list.reduce((s, x) => s + (Number(f(x)) || 0), 0));

/**
 * Everything the VAT page shows for one period.
 * data: { settings, invoices, remittances, expenses, payments, allocations,
 *         staff, monthCloses, vatReturns, now }
 */
export function buildVatPeriod(period, data) {
  const vs = vatSettings(data.settings);
  const now = data.now || new Date();
  const rows = data.vatReturns || [];
  const row = rows.find((r) => r.periodKey === period.key) || null;
  const lines = periodLines(period, data, vs);
  const scheme = vs.scheme;

  // ── Adjustments typed in on the return (fuel scale charge, other income…)
  const adj = (row?.adjustments || []).map((a) => ({
    key: `adj:${a.id}`,
    kind: "adjustment",
    box: Number(a.box),
    side: Number(a.box) === 4 ? "in" : "out",
    date: parseDay(a.date),
    label: a.note || "Adjustment",
    sub: `Box ${a.box}`,
    amount: r2(a.amount),
    ref: { type: "adjustment", id: a.id },
  }));
  const adjBox = (b) =>
    sum(
      adj.filter((a) => a.box === b),
      (a) => a.amount,
    );

  // ── Corrections from filed returns
  const corrections = correctionsFor(period, data, vs, rows);
  const corrOut = sum(
    corrections.filter((c) => c.side === "out"),
    (c) => c.vat,
  );
  const corrIn = sum(
    corrections.filter((c) => c.side === "in"),
    (c) => c.vat,
  );

  // ── The plain-English figures
  const collected = sum(lines.out, vatOf);
  const claimed = sum(lines.in, (l) => l.vat);

  // ── Boxes
  const box1 = r2(collected + adjBox(1) + corrOut);
  const box2 = r2(adjBox(2));
  const box3 = r2(box1 + box2);
  const box4 = r2(claimed + adjBox(4) + corrIn);
  const owed = r2(box3 - box4); // + pay HMRC · − HMRC pays you
  const box6 = pounds(
    (scheme === "flat"
      ? sum(lines.out, (l) => l.gross)
      : sum(lines.out, (l) => l.net)) + adjBox(6),
  );
  const box7 = pounds(sum(lines.in, (l) => l.net) + adjBox(7));
  const boxes = {
    1: box1,
    2: box2,
    3: box3,
    4: box4,
    5: r2(Math.abs(owed)),
    6: box6,
    7: box7,
    8: pounds(adjBox(8)),
    9: pounds(adjBox(9)),
  };

  // ── Left out of this period, and why
  const excluded = [...lines.excluded];
  if (scheme === "cash") {
    // unpaid part of invoices that were partly paid in this period → later
    const paidHere = new Map();
    lines.out.forEach((l) => {
      if (l.invoice)
        paidHere.set(l.invoice.id, (paidHere.get(l.invoice.id) || 0) + l.gross);
    });
    const receivedBy = receivedToDate(lines.receipts, period.end);
    paidHere.forEach((_, id) => {
      const inv = data.invoices.find((i) => i.id === id);
      const left = r2((Number(inv?.total) || 0) - (receivedBy.get(id) || 0));
      if (inv && !isCredit(inv) && left > 0.01) {
        const vat = r2(left * (Number(inv.vat) / Number(inv.total)));
        excluded.push({
          ...saleLine(inv),
          key: `left:${id}`,
          gross: left,
          vat,
          net: r2(left - vat),
          reason: "not_paid_yet",
        });
      }
    });
  }

  // ── Coming next: VAT that will land in a later period
  const coming = comingNext(period, data, vs, lines.receipts);

  // ── VAT on invoices issued in the period, beside VAT owed
  const invoiced = (data.invoices || [])
    .filter((i) => !i.isRevised)
    .map(saleLine)
    .filter((l) => inPeriod(l.date, period));
  const invoicedVat = sum(invoiced, (l) => l.vat);

  // ── Month by month
  const months = period.months.map(({ month, year }) => {
    const inM = (l) =>
      l.date && l.date.getMonth() === month && l.date.getFullYear() === year;
    const o = sum(lines.out.filter(inM), vatOf);
    const i = sum(lines.in.filter(inM), (l) => l.vat);
    return { month, year, collected: o, claimed: i, owed: r2(o - i) };
  });

  // ── Checks before filing
  const checks = buildChecks({
    period,
    data,
    vs,
    lines,
    boxes,
    corrections,
    now,
  });

  const status = vatStatus(period, row, now, vs.vatStartKey);
  const filed = isFiled(row) ? row.filedFigures || null : null;

  return {
    period,
    scheme,
    flatRate: vs.flatRate,
    row,
    status,
    lines,
    adjustments: adj,
    corrections,
    correctionTotal: r2(corrOut - corrIn),
    correctionLimit: correctionLimit(box6),
    collected,
    claimed,
    owed,
    boxes,
    filed,
    // the accountant's figures win once filed
    finalOwed: filed
      ? r2((Number(filed[3]) || 0) - (Number(filed[4]) || 0))
      : owed,
    excluded,
    coming,
    invoiced: {
      lines: invoiced,
      vat: invoicedVat,
      difference: r2(invoicedVat - box1),
    },
    months,
    checks,
    interim: interimSummary(row),
  };
}

/** Money received per invoice up to and including a day (cash basis) */
function receivedToDate(receipts, day) {
  const m = new Map();
  receipts.forEach((l) => {
    if (l.invoice && l.date && l.date < dayAfter(day))
      m.set(l.invoice.id, r2((m.get(l.invoice.id) || 0) + l.gross));
  });
  return m;
}

/**
 * VAT already known that belongs to a later period.
 * cash: VAT inside invoices not yet paid, and costs not yet paid.
 * flat (received): % of unpaid invoices. standard: nothing waits.
 */
function comingNext(period, data, vs, receipts) {
  const scheme = vs.scheme;
  const byReceipt =
    scheme === "cash" ||
    (scheme === "flat" && vs.flatRateTurnover === "received");
  if (!byReceipt) return { owed: 0, back: 0, lines: [] };
  const got = receivedToDate(receipts, period.end);
  const lines = [];
  (data.invoices || [])
    .filter((i) => !i.isRevised && !isCredit(i))
    .forEach((i) => {
      const d = invoiceDay(i);
      if (!d || d >= dayAfter(period.end)) return;
      const left = r2((Number(i.total) || 0) - (got.get(i.id) || 0));
      if (left <= 0.01) return;
      const vat =
        scheme === "flat"
          ? r2((left * vs.flatRate) / 100)
          : r2(left * (Number(i.vat) / Number(i.total) || 0));
      lines.push({
        ...saleLine(i),
        key: `due:${i.id}`,
        gross: left,
        vat,
        side: "out",
      });
    });
  if (scheme === "cash") {
    (data.expenses || []).forEach((e) => {
      const spent = parseDay(e.date);
      const paid = parseDay(e.paidDate) || spent;
      if (
        !spent ||
        spent >= dayAfter(period.end) ||
        paid < dayAfter(period.end)
      )
        return;
      if (vs.notOnVat.has(e.category) || !e.hasVatReceipt || !(e.vat > 0))
        return;
      lines.push({ ...expenseLine(e, paid), key: `due:${e.id}` });
    });
  }
  return {
    owed: sum(
      lines.filter((l) => l.side === "out"),
      (l) => l.vat,
    ),
    back: sum(
      lines.filter((l) => l.side === "in"),
      (l) => l.vat,
    ),
    lines,
  };
}

function interimSummary(row) {
  const list = row?.interimPayments || [];
  if (!list.length) return null;
  const due = sum(list, (p) => p.amount);
  const paid = sum(
    list.filter((p) => p.paidAt),
    (p) => p.amount,
  );
  return { list, due, paid };
}

// ── Before you file ──────────────────────────────────────────────────────────

/** { id, level: "warn"|"info", text, amount?, lines? } */
function buildChecks({ period, data, vs, lines, boxes, corrections, now }) {
  const checks = [];
  const scheme = vs.scheme;
  const byReceipt =
    scheme === "cash" ||
    (scheme === "flat" && vs.flatRateTurnover === "received");

  if (now < dayAfter(period.end))
    checks.push({
      id: "running",
      level: "info",
      text: "This period hasn't ended yet — figures will change.",
    });

  if (byReceipt) {
    const unmatched = lines.out.filter((l) => !l.matched);
    if (unmatched.length)
      checks.push({
        id: "unmatched",
        level: "warn",
        text: `${unmatched.length} remittance line${unmatched.length > 1 ? "s don't" : " doesn't"} match an invoice — VAT taken as 1/6 of the amount`,
        amount: sum(unmatched, (l) => l.gross),
        lines: unmatched,
      });

    // money marked received on an invoice with no remittance (no date)
    const remitted = new Map();
    lines.receipts.forEach((l) => {
      if (l.invoice)
        remitted.set(
          l.invoice.id,
          r2((remitted.get(l.invoice.id) || 0) + l.gross),
        );
    });
    const undated = (data.invoices || [])
      .filter((i) => !i.isRevised && !isCredit(i))
      .map((i) => ({
        i,
        extra: r2((Number(i.paidAmount) || 0) - (remitted.get(i.id) || 0)),
      }))
      .filter((x) => x.extra > 0.01);
    if (undated.length)
      checks.push({
        id: "undated",
        level: "warn",
        text: `${undated.length} invoice${undated.length > 1 ? "s have" : " has"} money received with no date (entered by hand) — not counted until it has a date`,
        amount: sum(undated, (x) => x.extra),
        lines: undated.map((x) => ({ ...saleLine(x.i), gross: x.extra })),
      });
  } else {
    const noDate = lines.out.filter((l) => l.undated);
    if (noDate.length)
      checks.push({
        id: "no_invoice_date",
        level: "warn",
        text: `${noDate.length} invoice${noDate.length > 1 ? "s have" : " has"} no invoice date — placed by work month`,
        lines: noDate,
      });
  }

  const noVatReceipt = lines.excluded.filter(
    (l) => l.reason === "no_vat_receipt",
  );
  if (noVatReceipt.length)
    checks.push({
      id: "no_vat_receipt",
      level: "warn",
      text: `You could claim ${fmtGBP(sum(noVatReceipt, (l) => l.vat))} more: ${noVatReceipt.length} expense${noVatReceipt.length > 1 ? "s have" : " has"} VAT but no VAT receipt ticked`,
      amount: sum(noVatReceipt, (l) => l.vat),
      lines: noVatReceipt,
    });

  const noFile = lines.in.filter(
    (l) => l.kind === "expense" && !l.hasReceiptFile,
  );
  if (noFile.length)
    checks.push({
      id: "no_receipt_file",
      level: "warn",
      text: `${noFile.length} expense${noFile.length > 1 ? "s have" : " has"} no receipt photo or PDF`,
      lines: noFile,
    });

  const closed = new Set(
    (data.monthCloses || [])
      .filter((c) => c.status === "closed")
      .map((c) => `${c.year}-${c.month}`),
  );
  const open = period.months.filter(
    (m) =>
      new Date(m.year, m.month + 1, 1) <= now &&
      !closed.has(`${m.year}-${m.month}`),
  );
  if (open.length)
    checks.push({
      id: "months_open",
      level: "info",
      text: `${open.length} month${open.length > 1 ? "s" : ""} in this period not closed in Month Close`,
      months: open,
    });

  if (scheme === "standard") {
    // unpaid for 6+ months: VAT can be claimed back as bad debt relief
    const sixMonthsAgo = new Date(
      period.end.getFullYear(),
      period.end.getMonth() - 6,
      period.end.getDate(),
    );
    const old = (data.invoices || [])
      .filter((i) => !i.isRevised && !isCredit(i))
      .filter((i) => {
        const d = invoiceDay(i);
        return (
          d &&
          d <= sixMonthsAgo &&
          (Number(i.total) || 0) - (Number(i.paidAmount) || 0) > 0.01
        );
      });
    if (old.length)
      checks.push({
        id: "bad_debt",
        level: "info",
        text: `${old.length} invoice${old.length > 1 ? "s" : ""} unpaid for over 6 months — if written off, the VAT can be claimed back (add a Box 4 adjustment)`,
        amount: sum(
          old,
          (i) =>
            ((Number(i.total) - Number(i.paidAmount || 0)) * Number(i.vat)) /
            Number(i.total || 1),
        ),
        lines: old.map(saleLine),
      });
  }

  if (scheme === "flat") {
    if (!vs.flatRate)
      checks.push({
        id: "no_flat_rate",
        level: "warn",
        text: "No flat rate % in Settings — Box 1 is £0",
      });
    const goods = sum(
      lines.excluded.filter((l) => l.goods),
      (l) => l.gross,
    );
    const turnover = sum(lines.out, (l) => l.gross);
    const monthsLong = period.months.length;
    const floor = (1000 * monthsLong) / 12;
    if (
      turnover > 0 &&
      vs.flatRate !== 16.5 &&
      (goods < turnover * 0.02 || goods < floor)
    )
      checks.push({
        id: "limited_cost",
        level: "warn",
        text: `Goods bought ${fmtGBP(goods)} is under 2% of turnover or ${fmtGBP(floor)} — HMRC may class you as a limited cost business (16.5%). Check with your accountant`,
      });
  }

  const corrNet = Math.abs(
    sum(corrections, (c) => (c.side === "out" ? c.vat : -c.vat)),
  );
  if (corrNet > correctionLimit(boxes[6]))
    checks.push({
      id: "correction_limit",
      level: "warn",
      text: `Corrections of ${fmtGBP(corrNet)} are over HMRC's limit for fixing on the next return — they must be reported separately (form VAT652). Speak to your accountant`,
    });

  return checks;
}

const fmtGBP = (n) =>
  `£${(Number(n) || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── Year view and headline ───────────────────────────────────────────────────

/** The last `count` periods, newest first, with their headline figures */
export function vatHistory(data, count = 4) {
  const vs = vatSettings(data.settings);
  const now = data.now || new Date();
  const list = [];
  let p = vatPeriodFor(now.getMonth(), now.getFullYear(), vs);
  for (let i = 0; i < count; i++) {
    const v = buildVatPeriod(p, data);
    list.push({
      period: p,
      status: v.status,
      owed: v.finalOwed,
      collected: v.collected,
      claimed: v.claimed,
      paidAt: v.row?.paidAt || null,
      paidAmount: v.row?.paidAmount ?? null,
    });
    const before = new Date(p.start.getFullYear(), p.start.getMonth() - 1, 1);
    p = vatPeriodFor(before.getMonth(), before.getFullYear(), vs);
  }
  return list;
}

/**
 * The snapshot saved when a return is marked as filed: the app's boxes, its
 * lines, and the corrections it carried (so they're never carried twice).
 */
export function freezeVatPeriod(v) {
  return {
    scheme: v.scheme,
    flatRate: v.flatRate,
    boxes: v.boxes,
    lines: freezeLines(v.lines),
    corrections: v.corrections.map((c) => ({
      fromKey: c.fromKey,
      key: c.key,
      side: c.side,
      vat: c.vat,
    })),
    frozenAt: new Date().toISOString(),
  };
}
