import { useState } from "react";
import DayCell from "./DayCell";

// Attendance, one day at a time: routes run down the screen, with the ones
// that need something first and the usual ones folded away. Made for phones,
// and handy anywhere with a lot of routes.
//
// items: [{ route, group, label, lines, hasNote, style, onOpen, noDriver }]
// group: fix | mark | different | closed | usual | off
const SECTIONS = [
  ["fix", "To fix"],
  ["mark", "To mark"],
  ["different", "Different today"],
  ["closed", "Closed or didn't run"],
  ["usual", "Ran as usual", true],
  ["off", "Not a running day", true],
];

const Row = ({ item }) => {
  const { route, label, lines, hasNote, style, onOpen } = item;
  return (
    <button
      type="button"
      disabled={!onOpen}
      onClick={onOpen}
      className="w-full flex items-center gap-3 px-3 py-1.5 text-left border-t border-gray-100 dark:border-gray-800 enabled:hover:bg-gray-50 dark:enabled:hover:bg-gray-800/60 disabled:cursor-default"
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
  const [open, setOpen] = useState({});
  const by = (g) => items.filter((i) => i.group === g);
  const due = items.filter((i) => i.group !== "off").length;
  const left = by("mark").length;
  const usualReady = by("mark").filter((i) => !i.noDriver);
  const arrow =
    "w-11 h-11 flex-shrink-0 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-lg hover:bg-gray-50 dark:hover:bg-gray-800";

  return (
    <div className="pb-6">
      <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 px-3 py-2">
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
                {d.toMark > 0 ? ` · ${d.toMark} to mark` : ""}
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
        {!searching && due > 0 && (
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5">
            {left === 0
              ? `All ${due} routes marked.`
              : `${due - left} of ${due} routes marked.`}
          </p>
        )}
      </div>

      {items.length === 0 && (
        <p className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">
          No route matches your search.
        </p>
      )}

      {SECTIONS.map(([key, title, folds]) => {
        const list = by(key);
        if (!list.length) return null;
        const shown = !folds || searching || open[key];
        return (
          <section key={key} className="mt-3">
            <div className="flex items-center justify-between gap-2 px-3 min-h-10">
              {folds && !searching ? (
                <button
                  type="button"
                  aria-expanded={!!shown}
                  onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}
                  className="w-full flex items-center justify-between py-2 text-sm font-semibold text-gray-600 dark:text-gray-300"
                >
                  <span>
                    {title} ({list.length})
                  </span>
                  <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    {shown ? "Hide" : "Show"}
                  </span>
                </button>
              ) : (
                <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {title} ({list.length})
                </h2>
              )}
              {key === "mark" && usualReady.length > 0 && (
                <button
                  type="button"
                  className="btn-primary text-sm flex-shrink-0"
                  onClick={() => onMarkUsual(usualReady.map((i) => i.route))}
                >
                  Mark {usualReady.length} as usual
                </button>
              )}
            </div>
            {shown && (
              <div className="grid grid-cols-1 xl:grid-cols-2 xl:gap-x-4">
                {list.map((i) => (
                  <Row key={i.route.id} item={i} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
