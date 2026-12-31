// ── Holiday Calendar ─────────────────────────────────────────────────────────
// Kept as one entry per day and type: { date, label, type, allRoutes,
// routeIds }. Different routes can be off on the same day. When every route
// running that day has the same type of holiday, it's one entry for all routes.

import { routeRunsOn, uid } from "./utils";

/** Does this entry give this route the day off? */
export const coversRoute = (h, routeId) =>
  !!(h.allRoutes || h.routeIds?.includes(routeId));

/** The entry for a route on a day: its own one before an all-routes one */
export const holidayOn = (holidays, date, routeId) => {
  const day = holidays.filter(
    (h) => h.date === date && coversRoute(h, routeId),
  );
  return day.find((h) => !h.allRoutes) || day[0];
};

// Midday, so a clock change can't move the date
const at = (date) => new Date(`${date}T12:00:00`);
const iso = (d) => d.toLocaleDateString("en-CA");
const next = (date) => {
  const d = at(date);
  d.setDate(d.getDate() + 1);
  return iso(d);
};
export const isWeekend = (date) => [0, 6].includes(at(date).getDay());

/** Monday to Friday from one date to another, both included */
export function weekdaysBetween(from, to) {
  const out = [];
  for (let d = from; d && d <= to; d = next(d)) if (!isWeekend(d)) out.push(d);
  return out;
}

/** The routes that run on a day, with ones that have stopped since */
export const runningOn = (routes, date) =>
  routes.filter(
    (r) =>
      ((r.active && !r.suspended) || (r.lastRunDay && date <= r.lastRunDay)) &&
      routeRunsOn(r, date) &&
      (r.operationalDays || [1, 2, 3, 4, 5]).includes(at(date).getDay()),
  );

const most = (list) =>
  list.reduce((a, b) => (b.routeIds.length > a.routeIds.length ? b : a));

/** One day's entries, joined up. `label` names a joined one, if given. */
function tidyDay(entries, running, label) {
  // On a bank holiday nobody runs, and it keeps its own name
  const bank = entries.find((h) => h.allRoutes && h.type === "bank_holiday");
  if (bank) return [bank];
  const out = [];
  [...new Set(entries.map((h) => h.type))].forEach((type) => {
    const same = entries.filter((h) => h.type === type);
    const all = same.find((h) => h.allRoutes);
    if (all) {
      out.push(all);
      return;
    }
    const seen = new Set();
    const byLabel = new Map();
    same.forEach((h) => {
      const ids = (h.routeIds || []).filter((id) => !seen.has(id));
      ids.forEach((id) => seen.add(id));
      const had = byLabel.get(h.label);
      if (had) had.routeIds = [...had.routeIds, ...ids];
      else if (ids.length) byLabel.set(h.label, { ...h, routeIds: ids });
    });
    const merged = [...byLabel.values()];
    if (!merged.length) return;
    // One route on its own isn't "all routes"
    if (running.length > 1 && running.every((r) => seen.has(r.id))) {
      const main = most(merged);
      out.push({
        ...main,
        label: label || main.label,
        allRoutes: true,
        routeIds: [],
      });
    } else out.push(...merged);
  });
  return out;
}

const plain = (h) =>
  JSON.stringify([
    h.id,
    h.label,
    h.type,
    !!h.allRoutes,
    [...(h.routeIds || [])].sort(),
  ]);

/** The calendar with these days joined up (every day if none are given) */
export function tidyHolidays(holidays, routes, dates, label) {
  const todo = new Set(dates || holidays.map((h) => h.date));
  const out = holidays.filter((h) => !todo.has(h.date));
  todo.forEach((date) => {
    const before = holidays.filter((h) => h.date === date);
    tidyDay(before, runningOn(routes, date), label).forEach((h) => {
      // Untouched entries stay the same object, so they aren't saved again
      const was = before.find((b) => b.id === h.id);
      out.push(was && plain(was) === plain(h) ? was : h);
    });
  });
  return out;
}

const entry = (date, h) => ({
  id: uid(),
  date,
  label: h.label,
  type: h.type,
  allRoutes: h.allRoutes,
  routeIds: h.allRoutes ? [] : h.routeIds,
  month: Number(date.slice(5, 7)) - 1,
  year: Number(date.slice(0, 4)),
  createdAt: Date.now(),
});

/**
 * Adds a holiday to days, for all routes or some of them.
 *   → { list, days: [{ date, result, already }] }
 * `result` is "added", "joined" (it became one for all routes) or "skipped"
 * (they were all off already). `already` = chosen routes that were off.
 */
export function addHoliday(holidays, routes, { dates, ...h }) {
  let list = holidays;
  const days = dates.map((date) => {
    const day = list.filter((x) => x.date === date);
    const isBank = h.type === "bank_holiday";
    const all = day.find((x) => x.allRoutes);
    const ids = h.allRoutes ? [] : h.routeIds;
    const fresh = ids.filter((id) => !day.some((x) => coversRoute(x, id)));
    // A bank holiday for everyone replaces a school holiday
    const nothingNew = h.allRoutes
      ? all && (!isBank || all.type === "bank_holiday")
      : !fresh.length;
    if (nothingNew) return { date, result: "skipped", already: ids };
    list = tidyHolidays(
      [...list, entry(date, { ...h, routeIds: fresh })],
      routes,
      [date],
      h.label,
    );
    const joined =
      !h.allRoutes &&
      list.some((x) => x.date === date && x.allRoutes && x.type === h.type);
    return {
      date,
      result: joined ? "joined" : "added",
      already: ids.filter((id) => !fresh.includes(id)),
    };
  });
  return { list, days };
}

/**
 * Days in a row with the same holiday for the same routes, as one line:
 *   [{ key, from, to, items, label, type, allRoutes, routeIds }]
 * Weekends, and days everyone is off anyway, don't break the row.
 */
export function holidayPeriods(holidays) {
  const allOff = new Set(
    holidays.filter((h) => h.allRoutes).map((h) => h.date),
  );
  const groups = new Map();
  holidays.forEach((h) => {
    const k = JSON.stringify([
      h.type,
      h.label,
      !!h.allRoutes,
      h.allRoutes ? [] : [...(h.routeIds || [])].sort(),
    ]);
    groups.set(k, [...(groups.get(k) || []), h]);
  });
  const out = [];
  groups.forEach((items) => {
    let row = null;
    [...items]
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach((h) => {
        let d = row && next(row.to);
        while (row && d < h.date && (isWeekend(d) || allOff.has(d)))
          d = next(d);
        if (row && d >= h.date) {
          row.items.push(h);
          row.to = h.date;
        } else {
          row = { ...h, key: h.id, from: h.date, to: h.date, items: [h] };
          out.push(row);
        }
      });
  });
  return out.sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
}
