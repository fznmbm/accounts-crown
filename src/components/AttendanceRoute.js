import { useState } from "react";
import DayCell from "./DayCell";

// Attendance, one route at a time: its month as a calendar, with who worked
// it and for how many days. For checking a claim or an invoice: tap a name
// to pick out just their days.
//
// days: [{ key, dow, num, item }] — item as in AttendanceDay (dayItem)
// people: [{ key, name, role, days, dates }]
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const col = (dow) => (dow + 6) % 7; // Monday first
const dayCount = (n) => `${n} day${n === 1 ? "" : "s"}`;

export default function AttendanceRoute({
  routes, // the routes to choose from
  route,
  onRoute,
  days,
  todayKey,
  total,
  toMark,
  people,
  onBulk,
}) {
  const [picked, setPicked] = useState(null); // { route, key }
  const who = picked?.route === route?.id ? picked.key : null;
  const person = people.find((p) => p.key === who);

  if (!route)
    return (
      <p className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">
        No route matches your search.
      </p>
    );

  const at = routes.findIndex((r) => r.id === route.id);
  const step = (by) =>
    onRoute(routes[(at + by + routes.length) % routes.length].id);
  // Weekend columns only when the route has weekend days
  const cols = [...new Set([0, 1, 2, 3, 4, ...days.map((d) => col(d.dow))])]
    .sort()
    .map((c) => DOW[c]);
  const arrow =
    "w-11 h-11 flex-shrink-0 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-lg hover:bg-gray-50 dark:hover:bg-gray-800";

  return (
    <div className="pb-6">
      <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-3 py-2">
        <div className="flex items-center gap-2 sm:max-w-md">
          <button
            type="button"
            className={arrow}
            aria-label="Previous route"
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <select
            className="input flex-1 min-w-0 h-11 font-semibold"
            aria-label="Route"
            value={route.id}
            onChange={(e) => onRoute(e.target.value)}
          >
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.number} — {r.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={arrow}
            aria-label="Next route"
            onClick={() => step(1)}
          >
            ›
          </button>
        </div>
      </div>

      <div className="px-3 pt-3 max-w-3xl">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            <span className="font-semibold text-gray-900 dark:text-gray-100">
              Ran {dayCount(total)}
            </span>
            {toMark > 0 && ` · ${dayCount(toMark)} to mark`}
          </p>
          <button
            type="button"
            className="btn-secondary text-sm flex-shrink-0"
            onClick={onBulk}
          >
            Bulk assign
          </button>
        </div>

        {people.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {people.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-pressed={p.key === who}
                onClick={() =>
                  setPicked(
                    p.key === who ? null : { route: route.id, key: p.key },
                  )
                }
                className={`px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold border ${
                  p.key === who
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"
                }`}
              >
                {p.role === "pa" ? "PA " : ""}
                {p.name} · {dayCount(p.days)}
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5 min-h-4">
          {person
            ? `Showing ${person.name}'s days. Tap the name again to see everyone.`
            : people.length > 1
              ? "Tap a name to see just their days."
              : ""}
        </p>

        <div
          className="grid gap-1 mt-2"
          style={{
            gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))`,
          }}
        >
          {cols.map((c) => (
            <div
              key={c}
              className="text-center text-xs font-semibold text-gray-500 dark:text-gray-400 pb-1"
            >
              {c}
            </div>
          ))}
          {days.map((d, i) => (
            <div
              key={d.key}
              className={`min-w-0 flex flex-col ${person && !person.dates.has(d.key) ? "opacity-25" : ""}`}
              style={i === 0 ? { gridColumnStart: col(d.dow) + 1 } : undefined}
            >
              <span
                className={`text-[11px] text-center leading-4 ${
                  d.key === todayKey
                    ? "font-bold text-blue-600 dark:text-blue-400"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                {d.num}
              </span>
              <button
                type="button"
                disabled={!d.item.onOpen}
                onClick={d.item.onOpen}
                className={`relative overflow-hidden w-full flex-1 min-h-12 px-0.5 py-1 rounded-lg border text-xs font-semibold text-center disabled:cursor-default ${d.item.style}`}
              >
                <DayCell
                  label={d.item.label}
                  lines={d.item.lines}
                  hasNote={d.item.hasNote}
                />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
