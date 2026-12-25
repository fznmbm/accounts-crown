import { useState } from "react";
import DayCell from "./DayCell";

// Attendance, one day at a time: every route down the screen, in the same
// order as the month grid, so a route is always in the same place. Filters
// on top narrow the list. Made for phones, handy with a lot of routes.
//
// items: [{ route, group, label, lines, hasNote, style, onOpen, noDriver }]
// group: fix | mark | different | closed | usual | off
const FILTERS = [
  ["mark", "To mark"],
  ["fix", "To fix"],
  ["different", "Different"],
  ["closed", "Closed"],
];

const Row = ({ item }) => {
  const { route, group, label, lines, hasNote, style, onOpen } = item;
  return (
    <button
      type="button"
      disabled={!onOpen}
      onClick={onOpen}
      className={`w-full flex items-center gap-3 px-3 py-1.5 text-left border-b border-gray-100 dark:border-gray-800 enabled:hover:bg-gray-50 dark:enabled:hover:bg-gray-800/60 disabled:cursor-default ${group === "off" ? "opacity-50" : ""}`}
    >
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
          {route.number}
        </span>
        <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">
          {route.name}
        </span>
      </span>
      <span
        className={`relative overflow-hidden flex-shrink-0 w-40 min-h-11 px-1 py-1 rounded-lg border text-xs font-semibold text-center flex flex-col items-center justify-center ${style}`}
      >
        <DayCell label={label} lines={lines} hasNote={hasNote} />
      </span>
    </button>
  );
};

export default function AttendanceDay({
  days, // [{ key, label, toMark }]
  dayKey,
  todayKey,
  onDay,
  onStep,
  items,
  searching = false,
  onMarkUsual,
}) {
  // { key, day, ids } — keeps the routes it found when it was picked, so a
  // route doesn't vanish while you're marking it. A new day starts on All
  const [picked, setPicked] = useState(null);
  const filter = picked?.day === dayKey ? picked : null;
  const by = (g) => items.filter((i) => i.group === g);
  const list = filter
    ? items.filter((i) => filter.ids.includes(i.route.id))
    : items;
  const due = items.filter((i) => i.group !== "off").length;
  const left = by("mark").length;
  // Only what's on screen gets marked
  const usualReady = list.filter((i) => i.group === "mark" && !i.noDriver);
  const arrow =
    "w-11 h-11 flex-shrink-0 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-lg hover:bg-gray-50 dark:hover:bg-gray-800";

  return (
    <div className="pb-6">
      <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-3 py-2 space-y-2">
        <div className="flex items-center gap-2 sm:max-w-md">
          <button
            type="button"
            className={arrow}
            aria-label="Previous day"
            onClick={() => onStep(-1)}
          >
            ‹
          </button>
          <select
            className="input flex-1 min-w-0 h-11 font-semibold"
            aria-label="Day"
            value={dayKey}
            onChange={(e) => onDay(e.target.value)}
          >
            {days.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
                {d.key === todayKey ? " (today)" : ""}
                {d.toMark > 0 ? ` · ${d.toMark} left` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={arrow}
            aria-label="Next day"
            onClick={() => onStep(1)}
          >
            ›
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto">
          {[["", "All"], ...FILTERS].map(([key, label]) => {
            const on = (filter?.key || "") === key;
            const found = key ? by(key) : items;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setPicked(
                    key && !on
                      ? { key, day: dayKey, ids: found.map((i) => i.route.id) }
                      : null,
                  )
                }
                className={`flex-shrink-0 px-2.5 py-2 sm:py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  on
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                }`}
              >
                {label} {found.length}
              </button>
            );
          })}
        </div>

        {(usualReady.length > 0 || (!searching && due > 0)) && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {searching
                ? ""
                : left === 0
                  ? `All ${due} routes marked.`
                  : `${due - left} of ${due} routes marked.`}
            </p>
            {usualReady.length > 0 && (
              <button
                type="button"
                className="btn-primary text-sm flex-shrink-0"
                onClick={() => onMarkUsual(usualReady.map((i) => i.route))}
              >
                Mark {usualReady.length} as usual
              </button>
            )}
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <p className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">
          {searching
            ? "No route matches your search."
            : "No routes here on this day."}
        </p>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 xl:gap-x-4">
          {list.map((i) => (
            <Row key={i.route.id} item={i} />
          ))}
        </div>
      )}
    </div>
  );
}
