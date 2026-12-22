// ── Invoice gaps ─────────────────────────────────────────────────────────────
// For each route and month: was it invoiced, paid, on hold, or worked but
// never invoiced? Used by the "Not invoiced" grid on Invoices and by the
// Dashboard alert, so both always agree.
//
// Rules (agreed 28 Nov 2026):
//  - A route needs an invoice for any month attendance shows it ran ≥ 1 day.
//  - Active routes with no attendance for a month are flagged "no register",
//    so a forgotten register doesn't hide a missed invoice. Only from the
//    route's first register onwards (older months pre-date the app), and
//    never August.
//  - A hold (no PO, PO expired, rate change, WSCC query…) stops a month
//    counting as missed until it's released.

import { cleanNum, routeRunsOn, routeRunsInMonth } from "./utils";
import { invoiceRouteDays } from "./invoiceLines";
import { coveredMonth, endsIn } from "./invoiceCheck";

export const HOLD_REASONS = {
  no_po: "No PO yet",
  po_expired: "PO expired / awaiting renewal",
  rate_change: "Rate change awaiting confirmation",
  wscc_query: "Query with {client}", // key kept — it's saved on holds
  other: "Other",
};

/** A hold reason's label, with the client's name, e.g. "Query with WSCC" */
export const holdReasonLabel = (reason, client = "the client") =>
  (HOLD_REASONS[reason] || reason || "").replace("{client}", client);

// The last `count` complete months, oldest first: [{ month, year }]
export const lastMonths = (count = 12, now = new Date()) => {
  const out = [];
  for (let i = count; i >= 1; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ month: d.getMonth(), year: d.getFullYear() });
  }
  return out;
};

const key = (routeNo, year, month) => `${cleanNum(routeNo)}|${year}|${month}`;
const pk = (year, month) => Number(year) * 12 + Number(month);

/**
 * @returns {{
 *   months: Array<{month,year}>,
 *   rows: Array<{ route, cells: Array<Cell> }>,
 *   summary: { missed, missedValue, onHold, holdsOver30, noRegister }
 * }}
 * Cell: { month, year, status, days, estValue, invoice, hold }
 *   status: "paid" | "unpaid" | "hold" | "missed" | "no_register" | "none"
 */
export function getInvoiceGaps({
  routes = [],
  invoices = [],
  attendance = [],
  invoiceHolds = [],
  months = lastMonths(12),
  now = Date.now(),
}) {
  // Real invoices only — not credit notes, not ones replaced by a revision
  const invByKey = new Map();
  invoices
    .filter((i) => i.type !== "credit_note" && !i.isRevised)
    .forEach((i) => invByKey.set(key(i.routeNumber, i.year, i.month), i));
  // An invoice with lines for other routes too (several routes on one
  // invoice) counts as their invoice — unless they have their own
  invoices
    .filter((i) => i.type !== "credit_note" && !i.isRevised)
    .forEach((i) =>
      invoiceRouteDays(i, routes)
        .filter((x) => !x.own)
        .forEach((x) => {
          const k = key(x.routeNumber, i.year, i.month);
          if (!invByKey.has(k))
            invByKey.set(k, { ...i, sharedWith: i.routeNumber });
        }),
    );
  // An invoice that also covers next month's days counts as that month's
  // invoice for each of its routes that ends then — unless it has its own
  invoices
    .filter((i) => i.type !== "credit_note" && !i.isRevised)
    .forEach((i) => {
      const c = coveredMonth(i);
      if (!c) return;
      invoiceRouteDays(i, routes).forEach((x) => {
        const route = routes.find(
          (r) => cleanNum(r.number) === cleanNum(x.routeNumber),
        );
        if (!endsIn(route, c.month, c.year)) return;
        const k = key(x.routeNumber, c.year, c.month);
        if (!invByKey.has(k))
          invByKey.set(k, {
            ...i,
            coveredFrom: { month: i.month, year: i.year },
          });
      });
    });

  // Days run per route per month, and each route's first register month
  const daysByKey = new Map();
  const firstByRoute = new Map();
  const routeById = new Map(routes.map((r) => [r.id, r]));
  attendance.forEach((a) => {
    const p = pk(a.year, a.month);
    if (!firstByRoute.has(a.routeId) || p < firstByRoute.get(a.routeId))
      firstByRoute.set(a.routeId, p);
    if (a.status === "no_run") return;
    // Days outside the route's first/last run day aren't billable
    if (!routeRunsOn(routeById.get(a.routeId), a.date)) return;
    const k = `${a.routeId}|${a.year}|${a.month}`;
    daysByKey.set(k, (daysByKey.get(k) || 0) + (Number(a.daysValue ?? 1) || 0));
  });

  const holdByKey = new Map();
  invoiceHolds.forEach((h) =>
    holdByKey.set(`${h.routeId}|${h.year}|${h.month}`, h),
  );

  // Active routes, plus any inactive route with activity in the window
  const shown = routes.filter(
    (r) =>
      (r.active && !r.suspended) ||
      months.some(
        (x) =>
          invByKey.has(key(r.number, x.year, x.month)) ||
          daysByKey.get(`${r.id}|${x.year}|${x.month}`) > 0 ||
          holdByKey.get(`${r.id}|${x.year}|${x.month}`)?.status === "on_hold",
      ),
  );
  shown.sort(
    (a, b) =>
      (parseInt(cleanNum(a.number)) || 0) - (parseInt(cleanNum(b.number)) || 0),
  );

  const summary = {
    missed: 0,
    missedValue: 0,
    onHold: 0,
    holdsOver30: 0,
    noRegister: 0,
  };
  const DAY = 86400000;

  const rows = shown.map((route) => {
    const dayRate =
      (Number(route.dailyRate) || 0) +
      (route.primaryPAId ? Number(route.paDailyRate) || 0 : 0);
    const first = firstByRoute.get(route.id);
    const cells = months.map(({ month, year }) => {
      const invoice = invByKey.get(key(route.number, year, month)) || null;
      const days = daysByKey.get(`${route.id}|${year}|${month}`) || 0;
      const holdRec = holdByKey.get(`${route.id}|${year}|${month}`);
      const hold = holdRec?.status === "on_hold" ? holdRec : null;
      // A held month is valued at the rate saved with the hold, if any
      const rate =
        hold && hold.dayRate != null
          ? hold.dayRate +
            (route.primaryPAId
              ? Number(hold.paDayRate ?? route.paDailyRate) || 0
              : 0)
          : dayRate;
      const estValue = Math.round(days * rate * 100) / 100;
      let status = "none";
      if (invoice) status = invoice.status === "paid" ? "paid" : "unpaid";
      else if (hold) status = "hold";
      else if (days > 0) status = "missed";
      else if (
        route.active &&
        !route.suspended &&
        month !== 7 &&
        routeRunsInMonth(route, month, year) &&
        first !== undefined &&
        pk(year, month) >= first
      )
        status = "no_register";

      if (status === "missed") {
        summary.missed += 1;
        summary.missedValue += estValue;
      }
      if (status === "hold") {
        summary.onHold += 1;
        if (hold.createdAt && now - hold.createdAt > 30 * DAY)
          summary.holdsOver30 += 1;
      }
      if (status === "no_register") summary.noRegister += 1;
      return { month, year, status, days, estValue, invoice, hold };
    });
    return { route, cells };
  });

  summary.missedValue = Math.round(summary.missedValue * 100) / 100;
  return { months, rows, summary };
}
