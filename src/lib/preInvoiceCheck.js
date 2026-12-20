// ── Pre-invoice check ────────────────────────────────────────────────────────
// Before a WSCC invoice goes out, compare a route's attendance with its
// schedule (the days it runs, less holidays in the calendar). Staff claims
// arrive after invoicing, so this is the last check that can stop a wrong
// invoice: days never marked, no-run days with no reason, runs on a holiday.

import { routeMonthRecords } from "./allocationCalc";
import { routeRunsOn } from "./utils";

const iso = (y, m, d) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const short = (date) => String(Number(date.slice(8, 10)));

/**
 * The check for one route and month.
 * Returns { expected, run, noRun, issues } — expected = scheduled days less
 * holidays; run = days attendance counts for the invoice; issues = [{ kind,
 * text, dates }] with kind "missing" | "no_reason" | "holiday_run" |
 * "off_schedule" | "off_run".
 */
export function preInvoiceCheck({
  route,
  attendance = [],
  holidays = [],
  month,
  year,
}) {
  const opDays = route.operationalDays || [1, 2, 3, 4, 5];
  const isHoliday = (date) =>
    holidays.some(
      (h) => h.date === date && (h.allRoutes || h.routeIds?.includes(route.id)),
    );
  const recs = attendance.filter(
    (a) => a.routeId === route.id && a.month === month && a.year === year,
  );
  const byDate = new Map(recs.map((a) => [a.date, a]));

  const scheduled = [];
  const last = new Date(year, month + 1, 0).getDate();
  for (let d = 1; d <= last; d++) {
    const date = iso(year, month, d);
    // Only between the route's first and last run day
    if (
      opDays.includes(new Date(year, month, d).getDay()) &&
      routeRunsOn(route, date)
    )
      scheduled.push(date);
  }
  const expected = scheduled.filter((d) => !isHoliday(d));
  const run = routeMonthRecords(attendance, route, month, year).reduce(
    (s, a) => s + (a.daysValue ?? 1),
    0,
  );
  const noRun = recs.filter((a) => a.status === "no_run");

  const issues = [];
  const push = (kind, text, dates) =>
    dates.length && issues.push({ kind, text, dates });
  const list = (dates) => dates.map(short).join(", ");

  const missing = expected.filter((d) => !byDate.has(d));
  push(
    "missing",
    `${missing.length} scheduled day${missing.length !== 1 ? "s" : ""} not marked (${list(missing)})`,
    missing,
  );
  const noReason = noRun.filter((a) => !a.noRunReason).map((a) => a.date);
  push(
    "no_reason",
    `${noReason.length} no-run day${noReason.length !== 1 ? "s" : ""} without a reason (${list(noReason)})`,
    noReason,
  );
  const holidayRun = recs
    .filter((a) => a.status !== "no_run" && isHoliday(a.date))
    .map((a) => a.date);
  push(
    "holiday_run",
    `Recorded as run on ${holidayRun.length} holiday${holidayRun.length !== 1 ? "s" : ""} (${list(holidayRun)}) — check it really ran`,
    holidayRun,
  );
  const offRun = recs
    .filter((a) => a.status !== "no_run" && !routeRunsOn(route, a.date))
    .map((a) => a.date);
  push(
    "off_run",
    `Run recorded on ${offRun.length} day${offRun.length !== 1 ? "s" : ""} outside the route's run days (${list(offRun)}) — not counted. Clear them on Attendance, or change the route's first or last run day`,
    offRun,
  );
  const offSchedule = recs
    .filter(
      (a) =>
        a.status !== "no_run" &&
        routeRunsOn(route, a.date) &&
        !opDays.includes(new Date(a.date).getDay()),
    )
    .map((a) => a.date);
  push(
    "off_schedule",
    `Run recorded on ${offSchedule.length} day${offSchedule.length !== 1 ? "s" : ""} the route doesn't operate (${list(offSchedule)}) — not counted`,
    offSchedule,
  );

  return { expected: expected.length, run, noRun: noRun.length, issues };
}
