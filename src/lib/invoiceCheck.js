// ── Invoices that need revising ──────────────────────────────────────────────
// A WSCC invoice is right when its days match the days attendance records for
// that route and month. When attendance changes after invoicing (a staff claim
// showed a day was wrong, a late cover…), the invoice is flagged until it is
// revised, credited, or marked as checked with a reason.
// Only routes with an attendance register that month are checked — invoices
// from before the app was used (brought forward) have nothing to compare with.

import { calcAllocation, routeMonthRecords } from "./allocationCalc";
import { cleanNum } from "./utils";

// "Mark as checked" is kept in the invoice's notes, tied to the recorded
// days it was accepted for, so a later change to attendance flags it again:
// "[days ok: 15] WSCC agreed to pay the inset day"
const OK_RE = /\[days ok: ([\d.]+)\]/;
const OK_LINE = /^\[days ok: [\d.]+\][^\n]*\n?/m;

/** The recorded days an invoice was accepted for, or null */
export const checkedDays = (inv) => {
  const m = (inv.notes || "").match(OK_RE);
  return m ? Number(m[1]) : null;
};

/** Notes with the "checked" marker set (or replaced) */
export const withChecked = (notes, days, reason) => {
  const rest = (notes || "").replace(OK_LINE, "").trim();
  return `[days ok: ${days}] ${reason}${rest ? `\n${rest}` : ""}`;
};

/**
 * Live invoices whose days differ from attendance.
 * Returns [{ invoice, route, invoiced, recorded }] — invoiced = all live
 * invoices for that route and month together.
 */
export function invoicesToRevise({
  invoices = [],
  routes = [],
  attendance = [],
  staff = [],
  month = null,
  year = null,
}) {
  const live = invoices.filter(
    (i) =>
      !i.isRevised &&
      i.type !== "credit_note" &&
      (month == null || (i.month === month && i.year === year)),
  );
  // One check per route and month (two invoices for one route add up)
  const groups = new Map();
  live.forEach((inv) => {
    const k = `${cleanNum(inv.routeNumber)}|${inv.year}|${inv.month}`;
    groups.set(k, [...(groups.get(k) || []), inv]);
  });
  const out = [];
  groups.forEach((invs) => {
    const first = invs[0];
    const route = routes.find(
      (r) => cleanNum(r.number) === cleanNum(first.routeNumber),
    );
    if (!route) return;
    const records = attendance.filter(
      (a) =>
        a.routeId === route.id &&
        a.month === first.month &&
        a.year === first.year,
    );
    if (!records.length) return; // no register that month — nothing to check
    const calc = calcAllocation({
      route,
      records: routeMonthRecords(attendance, route, first.month, first.year),
      staff,
      month: first.month,
      year: first.year,
    });
    const recorded = calc?.totalDays || 0;
    const invoiced = invs.reduce((s, i) => s + (Number(i.daysWorked) || 0), 0);
    if (Math.abs(invoiced - recorded) < 0.001) return;
    // Checked and accepted for exactly these recorded days
    if (invs.some((i) => checkedDays(i) === recorded)) return;
    out.push({ invoice: first, invoices: invs, route, invoiced, recorded });
  });
  return out.sort(
    (a, b) =>
      a.invoice.year - b.invoice.year ||
      a.invoice.month - b.invoice.month ||
      String(a.invoice.invoiceNumber).localeCompare(
        String(b.invoice.invoiceNumber),
      ),
  );
}
