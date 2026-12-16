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

/** What the claim says, by date: { [date]: { amount, labels[] } } */
export function claimedByDate(sub) {
  const out = {};
  const add = (date, amount, label) => {
    if (!date) return;
    const a = Number(amount) || 0;
    if (!a) return;
    out[date] = out[date] || { amount: 0, labels: [] };
    out[date].amount = r2(out[date].amount + a);
    if (label) out[date].labels.push(label);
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

/** Why a day differs, from what attendance shows on that date */
function reasonFor(date, kind, { staffId, attendance, routes, staff, rec }) {
  const name = (id) => staff.find((s) => s.id === id)?.name || "someone else";
  if (kind === "not_claimed") return "Recorded in attendance but not claimed";
  if (kind === "amount") {
    if (rec?.routes?.some((r) => r.half))
      return "Recorded as a half (AM or PM only)";
    return "Different amount from attendance";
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
      outside: date < monthStart || date > monthEnd,
    });
  });
  const tot = (o) => r2(Object.values(o).reduce((s, x) => s + x.amount, 0));
  const claimedTotal = tot(claimed);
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
  const d = new Date(date);
  return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
};
