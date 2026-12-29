// ── Staff claim check ────────────────────────────────────────────────────────
// Compares a staff member's portal claim with attendance, day by day.
// "Recorded" pay for a day uses exactly the allocation rules: it is what the
// month's allocation changes by when that day is taken out, so the two can
// never disagree (rates, rate bands, AM/PM halves, prices recorded on the day).
// Matched by person and date, not route name — staff type route names freely.

import { calcAllocation, routeMonthRecords } from "./allocationCalc";
import { getAllocAmountForStaff, cleanNum, MONTHS_SHORT } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const iso = (y, m, d) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** What the claim says, by date:
 *  { [date]: { amount, labels[], items: [{ label, amount }] } } */
export function claimedByDate(sub) {
  const out = {};
  const add = (date, amount, label) => {
    if (!date) return;
    const a = Number(amount) || 0;
    if (!a) return;
    out[date] = out[date] || { amount: 0, labels: [], items: [] };
    out[date].amount = r2(out[date].amount + a);
    if (label) out[date].labels.push(label);
    out[date].items.push({ label: label || "Claim", amount: r2(a) });
  };
  (sub.routeEntries || []).forEach((r) => {
    (r.days || []).forEach((d) => add(d.date, d.amount, r.routeName));
    (r.weekendDays || []).forEach((d) => add(d.date, d.amount, r.routeName));
  });
  (sub.coverEntries || []).forEach((c) =>
    add(c.date, c.amount, c.description || "Cover"),
  );
  return out;
}

/** Is this person on this day's record at all (any role, either half)? */
const onRecord = (a, id) =>
  !!id &&
  [a.driverId, a.paId, a.amDriverId, a.pmDriverId, a.amPaId, a.pmPaId].includes(
    id,
  );

/** What attendance says the person earned, by date, with the routes */
export function recordedByDate({
  staffId,
  month,
  year,
  attendance,
  routes,
  staff,
}) {
  const out = {};
  routes.forEach((route) => {
    const records = routeMonthRecords(attendance, route, month, year);
    if (!records.some((a) => onRecord(a, staffId))) return;
    const full = calcAllocation({ route, records, staff, month, year });
    const fullAmt = full ? getAllocAmountForStaff(full, staffId) : 0;
    records.forEach((a) => {
      if (!onRecord(a, staffId)) return;
      const rest = records.filter((x) => x !== a);
      const without = rest.length
        ? calcAllocation({ route, records: rest, staff, month, year })
        : null;
      const amt = r2(
        fullAmt - (without ? getAllocAmountForStaff(without, staffId) : 0),
      );
      if (!amt) return;
      out[a.date] = out[a.date] || { amount: 0, routes: [] };
      out[a.date].amount = r2(out[a.date].amount + amt);
      out[a.date].routes.push({
        routeId: route.id,
        number: cleanNum(route.number),
        // With the number — several routes can share a name
        name: route.name
          ? `${cleanNum(route.number)} ${route.name}`
          : `Route ${cleanNum(route.number)}`,
        amount: amt,
        // Only part of the day: a half day, or one half of a split day
        half:
          a.status === "half_day" ||
          (a.isSplitRun &&
            [a.amDriverId, a.amPaId].includes(staffId) !==
              [a.pmDriverId, a.pmPaId].includes(staffId)),
      });
    });
  });
  return out;
}

const money = (n) =>
  `£${Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "Farney close £100.00 + Atelier 21 £75.00" */
export const itemsText = (items, key = "name") =>
  (items || []).map((i) => `${i[key]} ${money(i.amount)}`).join(" + ");

/** Why a day differs, from what attendance shows on that date */
function reasonFor(date, kind, { staffId, attendance, routes, staff, rec }) {
  const name = (id) => staff.find((s) => s.id === id)?.name || "someone else";
  if (kind === "not_claimed")
    return `Not claimed — attendance shows ${itemsText(rec?.routes)}`;
  if (kind === "amount") {
    if (rec?.routes?.some((r) => r.half))
      return `Recorded as a half (AM or PM only): ${itemsText(rec.routes)}`;
    return `Attendance shows ${itemsText(rec?.routes)}`;
  }
  // Claimed, not recorded: look at the routes this person usually does
  const theirs = routes.filter((r) =>
    [r.primaryDriverId, r.primaryPAId, r.pmDriverId, r.pmPaId].includes(
      staffId,
    ),
  );
  for (const r of theirs) {
    const a = attendance.find((x) => x.routeId === r.id && x.date === date);
    if (!a) continue;
    const num = cleanNum(r.number);
    if (a.status === "no_run")
      return `Route ${num}: no run${a.noRunReason ? ` (${a.noRunReason.replace(/_/g, " ")})` : ""}`;
    const who = a.isSplitRun ? a.amDriverId || a.pmDriverId : a.driverId;
    if (who && who !== staffId) return `Route ${num}: ${name(who)} recorded`;
  }
  return "Not recorded in attendance";
}

/**
 * The check for one submission.
 * Returns { rows, claimed, recorded, diff, matches } — rows are the
 * differing days only: { date, claimed, recorded, kind, reason, routes,
 * labels, outside } with kind "not_recorded" | "not_claimed" | "amount".
 */
export function checkClaim({ submission: sub, attendance, routes, staff }) {
  const { staffId, month, year } = sub;
  const claimed = claimedByDate(sub);
  const recorded = staffId
    ? recordedByDate({ staffId, month, year, attendance, routes, staff })
    : {};
  const dates = [
    ...new Set([...Object.keys(claimed), ...Object.keys(recorded)]),
  ].sort();
  const monthStart = iso(year, month, 1);
  const monthEnd = iso(year, month, new Date(year, month + 1, 0).getDate());
  const rows = [];
  const claimedItems = (date) => claimed[date]?.items || [];
  dates.forEach((date) => {
    const c = claimed[date]?.amount || 0;
    const r = recorded[date]?.amount || 0;
    if (Math.abs(c - r) < 0.01) return;
    const kind = !r ? "not_recorded" : !c ? "not_claimed" : "amount";
    rows.push({
      date,
      claimed: c,
      recorded: r,
      kind,
      reason: reasonFor(date, kind, {
        staffId,
        attendance,
        routes,
        staff,
        rec: recorded[date],
      }),
      routes: recorded[date]?.routes || [],
      labels: claimed[date]?.labels || [],
      claimedItems: claimedItems(date),
      outside: date < monthStart || date > monthEnd,
    });
  });

  // A day claimed on the wrong date: one date short by exactly what another
  // is over. Pair them (nearest date first) and say which route moved.
  const short = rows.filter((r) => r.recorded - r.claimed > 0.009);
  const over = rows.filter((r) => r.claimed - r.recorded > 0.009);
  const gap = (a, b) => Math.abs(new Date(a.date) - new Date(b.date));
  short.forEach((a) => {
    const amt = r2(a.recorded - a.claimed);
    const b = over
      .filter(
        (o) => !o.moved && Math.abs(r2(o.claimed - o.recorded) - amt) < 0.01,
      )
      .sort((x, y) => gap(a, x) - gap(a, y))[0];
    if (!b) return;
    const what =
      a.routes.find((r) => Math.abs(r.amount - amt) < 0.01)?.name ||
      b.claimedItems.find((i) => Math.abs(i.amount - amt) < 0.01)?.label;
    // Only when a whole route's day matches — not two unrelated differences
    if (!what) return;
    a.moved = { date: b.date, amount: amt, what };
    b.moved = { date: a.date, amount: amt, what };
    a.reason = `${what} ${money(amt)} is recorded on ${dayLabel(a.date)} — you claimed it on ${dayLabel(b.date)}`;
    b.reason = `${what} ${money(amt)} claimed on ${dayLabel(b.date)} — attendance has it on ${dayLabel(a.date)}`;
  });
  const tot = (o) => r2(Object.values(o).reduce((s, x) => s + x.amount, 0));
  // Money in their total that isn't on any day, so no day above shows it
  const datedTotal = tot(claimed);
  const claimedTotal =
    sub.invoiceAmount == null ? datedTotal : r2(sub.invoiceAmount);
  const noDay = r2(claimedTotal - datedTotal);
  if (Math.abs(noDay) >= 0.01) {
    const items = (sub.routeEntries || []).flatMap((e) =>
      [...(e.days || []), ...(e.weekendDays || [])]
        .filter((d) => !d.date && Number(d.amount))
        .map((d) => ({ label: e.routeName, amount: r2(d.amount) })),
    );
    rows.push({
      date: "",
      claimed: noDay,
      recorded: 0,
      kind: "no_date",
      reason: items.length
        ? `${itemsText(items, "label")} was added without a date. Add the date you worked, or remove it.`
        : "The total doesn't match the days entered. Please check it.",
      routes: [],
      labels: items.map((i) => i.label),
      claimedItems: items,
      outside: false,
    });
  }
  const recordedTotal = tot(recorded);
  return {
    rows,
    claimed: claimedTotal,
    recorded: recordedTotal,
    diff: r2(claimedTotal - recordedTotal),
    matches: rows.length === 0,
  };
}

/** Short date label, e.g. "Tue 12 Sep" */
export const dayLabel = (date) => {
  if (!date) return "No date given";
  const d = new Date(date);
  return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
};
