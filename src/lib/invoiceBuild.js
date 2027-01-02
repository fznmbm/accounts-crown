// ── Working out invoices from attendance ─────────────────────────────────────
// One set of rules, used to generate invoices and to check the ones already
// in the system, so they always agree:
//
//   countDays()    attendance → the days at each price
//   priceInvoice() days → lines, net, VAT and total
//   monthPlan()    every route for a month: to invoice, already invoiced (and
//                  does it match?), on hold, or nothing to invoice

import { routeMonthRecords } from "./allocationCalc";
import { checkedDays, coveredDays, coveredMonth, endsIn } from "./invoiceCheck";
import { invoiceRouteDays, lineKind } from "./invoiceLines";
import { preInvoiceCheck } from "./preInvoiceCheck";
import { cleanNum, routeRunsInMonth } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) =>
  v === "" || v == null || isNaN(Number(v)) ? null : Number(v);

/** Bands that change the contract price (not extras on top, not staff only) */
const priceBands = (route) =>
  (route.rateBands || []).filter(
    (b) =>
      !b.isAdditive && (num(b.wsccRate) != null || num(b.wsccPaRate) != null),
  );
export const extraBands = (route) =>
  (route.rateBands || []).filter((b) => b.isAdditive && num(b.wsccRate) > 0);
/** A price with no start date and no weekdays: its days are typed by hand */
export const handBands = (route) =>
  priceBands(route).filter((b) => !b.effectiveFrom && !b.dayOfWeek?.length);

/** The band whose price a day uses ("std" = the route's own price): the
 *  latest price change in force, else that day's weekday price */
const bandOn = (route, date, weekday) => {
  const bands = priceBands(route);
  const dated = bands
    .filter((b) => b.effectiveFrom && b.effectiveFrom <= date)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
  if (dated) return String(dated.id);
  const wd =
    weekday && weekday !== "none"
      ? bands.find((b) => String(b.id) === String(weekday) && !b.effectiveFrom)
      : null;
  return wd ? String(wd.id) : "std";
};

/** { std: 4, [bandId]: 10 } — a month's run days at each price */
export function countDays({ route, attendance, month, year }) {
  const days = {};
  routeMonthRecords(attendance, route, month, year).forEach((a) => {
    const k = bandOn(route, a.date, a._band ?? a.rateBand);
    days[k] = r2((days[k] || 0) + (Number(a.daysValue ?? 1) || 0));
  });
  return days;
}
const sumDays = (days) => r2(Object.values(days).reduce((s, n) => s + n, 0));

/** Next month's days for a route that ends then, added at the price in force */
export const withCoverDays = (route, days, n) => {
  if (!n) return days;
  const k = bandOn(route, route.lastRunDay);
  return { ...days, [k]: r2((Number(days[k]) || 0) + n) };
};

const shortDate = (d) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });

/**
 * An invoice's lines and amounts. days = { std, [band id] } — extras on top
 * are included by their own id.
 */
export function priceInvoice({ route, days, note = "", month, year, vatRate }) {
  const qty = (id) => Number(days[id]) || 0;
  const monthStart = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const bands = priceBands(route)
    .filter((b) => qty(b.id) > 0)
    .sort((a, b) =>
      (a.effectiveFrom || "").localeCompare(b.effectiveFrom || ""),
    );
  const title = `Route ${cleanNum(route.number)} ${route.name || ""}`.trim();
  const line = (description, q, unitPrice, kind) => ({
    description,
    qty: q,
    unitPrice,
    amount: r2(q * unitPrice),
    kind,
    routeNumber: route.number,
  });
  const join = (...parts) => parts.filter(Boolean).join(" — ");
  const base = Number(route.dailyRate) || 0;
  const lines = [];

  const changed = bands.find((b) => b.effectiveFrom > monthStart);
  if (qty("std") > 0)
    lines.push(
      line(
        join(
          title,
          changed
            ? `before ${shortDate(changed.effectiveFrom)}`
            : bands.length
              ? "standard run"
              : "",
          note,
        ),
        qty("std"),
        base,
        "days",
      ),
    );
  bands.forEach((b) => {
    const from =
      b.effectiveFrom > monthStart ? `from ${shortDate(b.effectiveFrom)}` : "";
    const first = lines.length === 0;
    lines.push(
      line(
        join(title, from, b.description, first ? note : ""),
        qty(b.id),
        num(b.wsccRate) ?? base,
        "days",
      ),
    );
  });
  extraBands(route)
    .filter((b) => qty(b.id) > 0)
    .forEach((b) =>
      lines.push(
        line(b.description || "Extra", qty(b.id), Number(b.wsccRate), "extra"),
      ),
    );

  const daysWorked = r2(qty("std") + bands.reduce((s, b) => s + qty(b.id), 0));
  // The PA: the same days again, at a band's own PA price where it has one
  if (route.primaryPAId) {
    const pa = Number(route.paDailyRate) || 0;
    const own = bands.filter(
      (b) => num(b.wsccPaRate) != null && num(b.wsccPaRate) !== pa,
    );
    const rest = r2(daysWorked - own.reduce((s, b) => s + qty(b.id), 0));
    if (pa > 0 && rest > 0)
      lines.push(line(own.length ? "PA — standard" : "PA", rest, pa, "pa"));
    own
      .filter((b) => num(b.wsccPaRate) > 0)
      .forEach((b) =>
        lines.push(
          line(
            join("PA", b.description || "other price"),
            qty(b.id),
            num(b.wsccPaRate),
            "pa",
          ),
        ),
      );
  }

  const netTotal = r2(lines.reduce((s, l) => s + l.amount, 0));
  const vat = r2(netTotal * ((Number(vatRate) || 0) / 100));
  return {
    lines,
    daysWorked,
    unitPrice:
      lines.length === 1
        ? lines[0].unitPrice
        : daysWorked > 0
          ? r2(netTotal / daysWorked)
          : 0,
    netTotal,
    vat,
    total: r2(netTotal + vat),
  };
}

/** Things to look at before invoicing a route: [text] */
const routeWarnings = (route, check) => {
  const out = check.issues.map((i) => i.text);
  if (!String(route.poNumber || "").trim()) out.push("No PO number");
  if (!(Number(route.dailyRate) > 0)) out.push("No contract rate on the route");
  if (Number(route.paDailyRate) > 0 && !route.primaryPAId)
    out.push("Has a PA rate but no regular PA, so no PA is charged");
  handBands(route).forEach((b) =>
    out.push(
      `"${b.description || "Another price"}" has no start date or weekdays. Type its days in`,
    ),
  );
  return out;
};

/**
 * Every route for a month. Returns { ready, noDays, held, checks }:
 *   ready / noDays / held: [{ route, days, run, hold, warnings, coverDays }]
 *   checks: invoices already in, each with the routes it's for:
 *     [{ key, invoices, routes, status, invoiced, worked, notes, lines }]
 *     status "match" | "accepted" | "days" | "price" | "no_register" |
 *            "no_route"
 */
export function monthPlan({
  routes = [],
  invoices = [],
  invoiceHolds = [],
  attendance = [],
  holidays = [],
  month,
  year,
}) {
  const nk = (n) => cleanNum(n);
  const live = invoices.filter((i) => i.type !== "credit_note" && !i.isRevised);
  const ran = new Set(
    attendance
      .filter(
        (a) => a.month === month && a.year === year && a.status !== "no_run",
      )
      .map((a) => a.routeId),
  );
  // A number can be used again after a route ends: take the one that ran
  const routeOf = (n) => {
    const same = routes.filter((r) => nk(r.number) === nk(n));
    return (
      same.find((r) => ran.has(r.id)) || same.find((r) => r.active) || same[0]
    );
  };
  const next = month === 11 ? [0, year + 1] : [month + 1, year];

  // ── Already invoiced: one check for each set of invoices and routes ──────
  const sets = [];
  live
    .filter((i) => i.month === month && i.year === year)
    .forEach((inv) => {
      const mine = invoiceRouteDays(inv, routes);
      const keys = mine.map((x) => nk(x.routeNumber));
      const days = mine.reduce((s, x) => s + x.days, 0);
      const joined = sets.filter((s) => keys.some((k) => s.keys.has(k)));
      const set = { keys: new Set(keys), invoices: [inv], days };
      joined.forEach((s) => {
        s.keys.forEach((k) => set.keys.add(k));
        set.invoices.unshift(...s.invoices);
        set.days += s.days;
        sets.splice(sets.indexOf(s), 1);
      });
      sets.push(set);
    });
  // Days billed on last month's invoice (a route that ended this month)
  const early = new Map();
  live.forEach((inv) => {
    const c = coveredMonth(inv);
    if (c?.month !== month || c?.year !== year) return;
    invoiceRouteDays(inv, routes).forEach((x) => {
      if (endsIn(routeOf(x.routeNumber), month, year))
        early.set(nk(x.routeNumber), inv);
    });
  });

  const checks = sets.map((s) => {
    const mine = [...s.keys].map(routeOf).filter(Boolean);
    const ids = new Set(s.invoices.map((i) => i.id));
    const cover = s.invoices.some(coveredMonth);
    const isExtra = (l) =>
      lineKind(l) === "extra" ||
      mine.some((r) =>
        extraBands(r).some(
          (b) => b.description && b.description === l.description,
        ),
      );
    const extras = r2(
      s.invoices
        .flatMap((i) => (i.lines?.length > 1 ? i.lines : []))
        .filter(isExtra)
        .reduce((t, l) => t + (Number(l.amount) || 0), 0),
    );
    const credited = r2(
      invoices
        .filter((i) => i.type === "credit_note" && ids.has(i.originalInvoiceId))
        .reduce((t, i) => t + Math.abs(Number(i.netTotal) || 0), 0),
    );
    const billed = r2(s.invoices.reduce((t, i) => t + (i.netTotal || 0), 0));
    const worked = { days: 0, net: 0, lines: [] };
    mine.forEach((route) => {
      let days = countDays({ route, attendance, month, year });
      if (early.has(nk(route.number))) days = {};
      if (cover)
        days = withCoverDays(
          route,
          days,
          coveredDays({
            route,
            attendance,
            holidays,
            month: next[0],
            year: next[1],
          }),
        );
      const p = priceInvoice({ route, days, month, year, vatRate: 0 });
      worked.days = r2(worked.days + p.daysWorked);
      worked.net = r2(worked.net + p.netTotal);
      worked.lines.push(...p.lines);
    });
    const invoiced = { days: r2(s.days), net: r2(billed - extras - credited) };
    const marked = attendance.some(
      (a) =>
        a.month === month &&
        a.year === year &&
        mine.some((r) => r.id === a.routeId),
    );
    const sameDays = Math.abs(invoiced.days - worked.days) < 0.001;
    const sameNet = Math.abs(invoiced.net - worked.net) < 0.011;
    const notes = [];
    if (extras) notes.push({ extra: extras });
    if (credited) notes.push({ credited });
    // Each invoice's PO against its own route's
    s.invoices.forEach((i) => {
      const a = String(i.poNumber || "").trim();
      const b = String(routeOf(i.routeNumber)?.poNumber || "").trim();
      if (a && b && a !== b) notes.push({ po: [a, b] });
    });
    return {
      key: s.invoices.map((i) => i.id).join("|"),
      invoices: s.invoices,
      routes: mine,
      routeNumbers: [...s.keys],
      invoiced,
      worked,
      notes,
      status: !mine.length
        ? "no_route"
        : !marked && !(cover && worked.days)
          ? "no_register"
          : sameNet && (sameDays || credited)
            ? "match"
            : s.invoices.some((i) => checkedDays(i) === worked.days)
              ? "accepted"
              : sameDays
                ? "price"
                : "days",
    };
  });

  // ── Everything else ──────────────────────────────────────────────────────
  const done = new Set([...sets.flatMap((s) => [...s.keys]), ...early.keys()]);
  const out = { ready: [], noDays: [], held: [], checks, early: [] };
  routes.forEach((route) => {
    if (done.has(nk(route.number))) return;
    const days = countDays({ route, attendance, month, year });
    const run = sumDays(days);
    const hold = invoiceHolds.find(
      (h) =>
        h.routeId === route.id &&
        h.month === month &&
        h.year === year &&
        h.status === "on_hold",
    );
    // A route that has ended still needs its last invoice
    if (
      !run &&
      !hold &&
      !(
        route.active &&
        !route.suspended &&
        routeRunsInMonth(route, month, year)
      )
    )
      return;
    const check = preInvoiceCheck({ route, attendance, holidays, month, year });
    const row = {
      route,
      days,
      run,
      hold,
      check,
      warnings: routeWarnings(route, check),
      coverDays: coveredDays({
        route,
        attendance,
        holidays,
        month: next[0],
        year: next[1],
      }),
    };
    (hold ? out.held : run ? out.ready : out.noDays).push(row);
  });
  early.forEach((inv, k) => {
    const route = routeOf(k);
    if (route && !sets.some((s) => s.keys.has(k)))
      out.early.push({ route, invoice: inv });
  });
  const order = (a, b) =>
    cleanNum(a.route.number).localeCompare(
      cleanNum(b.route.number),
      undefined,
      {
        numeric: true,
      },
    );
  [out.ready, out.noDays, out.held].forEach((l) => l.sort(order));
  out.checks.sort((a, b) =>
    String(a.invoices[0].invoiceNumber).localeCompare(
      String(b.invoices[0].invoiceNumber),
      undefined,
      { numeric: true },
    ),
  );
  return out;
}
