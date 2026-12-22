// ── Invoices that need revising ──────────────────────────────────────────────
// A WSCC invoice is right when its days match the days attendance records for
// that route and month. When attendance changes after invoicing (a staff claim
// showed a day was wrong, a late cover…), the invoice is flagged until it is
// revised, credited, or marked as checked with a reason.
// Only routes with an attendance register that month are checked — invoices
// from before the app was used (brought forward) have nothing to compare with.

import { calcAllocation, routeMonthRecords } from "./allocationCalc";
import { cleanNum, routeRunsOn } from "./utils";
import { invoiceRouteDays } from "./invoiceLines";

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

// ── "Days are right" for a multi-line invoice ───────────────────────────────
// An invoice whose days × unit price isn't the net, with no lines saved (it
// was imported before lines were read), is listed for checking. Confirming
// the days without the PDF writes a marker with the figures confirmed:
// "[lines ok: 22|94.35|2737.35] PA line" — it's listed again if any change.
const LINES_RE = /\[lines ok: ([^\]]+)\]/;
const LINES_LINE = /^\[lines ok: [^\]]+\][^\n]*\n?/m;
const linesKey = (inv) =>
  [inv.daysWorked, inv.unitPrice, inv.netTotal]
    .map((n) => Number(n) || 0)
    .join("|");

/** True when this invoice's days were confirmed, and nothing's changed since */
export const linesChecked = (inv) =>
  (inv.notes || "").match(LINES_RE)?.[1] === linesKey(inv);

/** The invoice's notes with "days are right" recorded */
export const withLinesChecked = (inv, reason) => {
  const rest = (inv.notes || "").replace(LINES_LINE, "").trim();
  return `[lines ok: ${linesKey(inv)}] ${reason}${rest ? `\n${rest}` : ""}`;
};

// ── An invoice that also covers next month's days ───────────────────────────
// When the council ends a route part-way through a month, it can be invoiced
// up to its last run day on the month before's invoice (one invoice, not two).
// Kept in the invoice's notes: "[covers: 2026-12] Includes December 2026 days…"
const COVERS_RE = /\[covers: (\d{4})-(\d{2})\]/;
const COVERS_LINE = /^\[covers: \d{4}-\d{2}\][^\n]*\n?/m;
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The month after (month 0–11) */
export const nextMonthOf = (month, year) =>
  Number(month) === 11
    ? { month: 0, year: Number(year) + 1 }
    : { month: Number(month) + 1, year: Number(year) };

/** { month, year } of the next month's days this invoice includes, or null */
export const coveredMonth = (inv) => {
  const m = (inv?.notes || "").match(COVERS_RE);
  return m ? { year: Number(m[1]), month: Number(m[2]) - 1 } : null;
};

/** Notes with the "covers next month" marker set — or removed (cover null) */
export const withCovers = (notes, cover) => {
  const rest = (notes || "").replace(COVERS_LINE, "").trim();
  if (!cover) return rest;
  const tag = `[covers: ${cover.year}-${String(cover.month + 1).padStart(2, "0")}] Includes ${MONTH_NAMES[cover.month]} ${cover.year} days up to the route's last run day`;
  return `${tag}${rest ? `\n${rest}` : ""}`;
};

/** True when the route's last run day falls in that month (month 0–11) */
export const endsIn = (route, month, year) =>
  !!route?.lastRunDay &&
  route.lastRunDay.startsWith(
    `${year}-${String(Number(month) + 1).padStart(2, "0")}`,
  );

/**
 * The days a route runs in a month (up to its last run day): the register's
 * run days once there is one, else its schedule — operational days that
 * aren't holidays. At the end of November, December isn't marked yet.
 */
export function coveredDays({
  route,
  attendance = [],
  holidays = [],
  month,
  year,
}) {
  // Only a route that ends that month has days to cover — one that carries
  // on gets its own invoice
  if (!endsIn(route, month, year)) return 0;
  const marked = attendance.some(
    (a) => a.routeId === route.id && a.month === month && a.year === year,
  );
  if (marked)
    return routeMonthRecords(attendance, route, month, year).reduce(
      (s, a) => s + (Number(a.daysValue ?? 1) || 0),
      0,
    );
  const opDays = route.operationalDays || [1, 2, 3, 4, 5];
  const last = new Date(year, month + 1, 0).getDate();
  let n = 0;
  for (let d = 1; d <= last; d++) {
    const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (!routeRunsOn(route, date)) continue;
    if (!opDays.includes(new Date(year, month, d).getDay())) continue;
    const hol = holidays.some(
      (h) => h.date === date && (h.allRoutes || h.routeIds?.includes(route.id)),
    );
    if (!hol) n += 1;
  }
  return n;
}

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
  holidays = [],
  month = null,
  year = null,
}) {
  const live = invoices.filter(
    (i) =>
      !i.isRevised &&
      i.type !== "credit_note" &&
      (month == null || (i.month === month && i.year === year)),
  );
  // One check per route and month (two invoices for one route add up). An
  // invoice with lines for several routes counts towards each of them.
  const groups = new Map();
  live.forEach((inv) => {
    invoiceRouteDays(inv, routes).forEach(({ routeNumber, days }) => {
      const k = `${cleanNum(routeNumber)}|${inv.year}|${inv.month}`;
      const g = groups.get(k) || { routeNumber, invs: [], days: 0 };
      g.invs.push(inv);
      g.days += days;
      groups.set(k, g);
    });
  });
  const out = [];
  groups.forEach(({ routeNumber, invs, days }) => {
    const first = invs[0];
    const route = routes.find(
      (r) => cleanNum(r.number) === cleanNum(routeNumber),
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
    // Next month's days on this invoice: a route that ends early next month
    // can be invoiced up to its last run day on this month's invoice
    const cover = invs.map(coveredMonth).find(Boolean);
    const recorded =
      (calc?.totalDays || 0) +
      (cover ? coveredDays({ route, attendance, holidays, ...cover }) : 0);
    const invoiced = Math.round(days * 100) / 100;
    if (Math.abs(invoiced - recorded) < 0.001) return;
    // Checked and accepted for exactly these recorded days
    if (invs.some((i) => checkedDays(i) === recorded)) return;
    out.push({ invoice: first, invoices: invs, route, invoiced, recorded });
  };);
  return out.sort(
    (a, b) =>
      a.invoice.year - b.invoice.year ||
      a.invoice.month - b.invoice.month ||
      String(a.invoice.invoiceNumber).localeCompare(
        String(b.invoice.invoiceNumber),
      ),
  );
}
