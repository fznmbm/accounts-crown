import { useEffect, useRef, useState } from "react";
import { MONTHS, MONTHS_SHORT, YEARS } from "../lib/utils";

const MIN = YEARS[0];
const MAX = YEARS[YEARS.length - 1];
const isSet = (v) => v !== "" && v != null;

/**
 * ‹ December 2026 ›  One press for the next or last month, across the year
 * end. Press the name to jump to any month. month is 0 to 11.
 *
 *   allowAll   lists can also show a whole year, or everything: month is then
 *              "all", and year a number or "all"
 *   clearLabel the month can be left empty (null), shown with these words
 */
export default function MonthPicker({
  month: monthIn,
  year: yearIn,
  onChange,
  allowAll = false,
  clearLabel = "",
  disabled = false,
}) {
  const now = new Date();
  const allMonths = monthIn === "all";
  const allYears = yearIn === "all";
  const empty = !allMonths && !isSet(monthIn);
  const month = allMonths || empty ? now.getMonth() : Number(monthIn);
  const year = allYears || !isSet(yearIn) ? now.getFullYear() : Number(yearIn);
  const whole = allMonths || allYears || empty; // not one single month

  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(year); // the year in the open list
  const [toRight, setToRight] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (
        e.type === "keydown"
          ? e.key === "Escape"
          : !box.current?.contains(e.target)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", away);
    };
  }, [open]);

  const go = (m, y) => {
    // So a form in a pop-up knows something was changed
    box.current?.dispatchEvent(new Event("input", { bubbles: true }));
    onChange(m, y);
    setOpen(false);
  };
  // A whole year steps by a year
  const step = (by) => {
    if (allMonths) return go("all", year + by);
    const d = new Date(year, month + by, 1);
    go(d.getMonth(), d.getFullYear());
  };
  const noStep = disabled || allYears || empty;
  const label = empty
    ? clearLabel || "Choose a month"
    : allYears
      ? allMonths
        ? "All months"
        : `${MONTHS[month]}, all years`
      : allMonths
        ? `All of ${year}`
        : `${MONTHS[month]} ${year}`;

  const arrow =
    "w-11 h-11 sm:w-9 sm:h-9 flex-shrink-0 flex items-center justify-center text-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 transition";
  const link =
    "flex-1 py-2.5 sm:py-1.5 text-sm text-blue-600 dark:text-blue-400 hover:underline";

  return (
    <div ref={box} className="relative w-full sm:w-auto">
      <div className="flex items-center rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 overflow-hidden">
        <button
          type="button"
          className={arrow}
          aria-label={allMonths ? "Previous year" : "Previous month"}
          disabled={noStep || (year <= MIN && (allMonths || month === 0))}
          onClick={() => step(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => {
            setShown(year);
            const left = box.current?.getBoundingClientRect().left || 0;
            setToRight(left + 250 > window.innerWidth);
            setOpen((o) => !o);
          }}
          className="flex-1 sm:flex-auto sm:w-40 min-w-0 h-11 sm:h-9 px-1 text-sm font-medium whitespace-nowrap text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-60 transition"
        >
          {label}
        </button>
        <button
          type="button"
          className={arrow}
          aria-label={allMonths ? "Next year" : "Next month"}
          disabled={noStep || (year >= MAX && (allMonths || month === 11))}
          onClick={() => step(1)}
        >
          ›
        </button>
      </div>

      {open && (
        <div
          className={`absolute z-30 mt-1 ${toRight ? "right-0" : "left-0"} w-full min-w-[15rem] rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-lg p-2`}
        >
          <div className="flex items-center justify-between mb-1">
            <button
              type="button"
              className={arrow}
              aria-label="Previous year"
              disabled={shown <= MIN}
              onClick={() => setShown((y) => y - 1)}
            >
              ‹
            </button>
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {shown}
            </span>
            <button
              type="button"
              className={arrow}
              aria-label="Next year"
              disabled={shown >= MAX}
              onClick={() => setShown((y) => y + 1)}
            >
              ›
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MONTHS_SHORT.map((m, i) => {
              const on = !whole && i === month && shown === year;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  onClick={() => go(i, shown)}
                  className={`py-2.5 sm:py-1.5 rounded-md text-sm transition ${
                    on
                      ? "bg-blue-600 text-white"
                      : "text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap mt-1">
            {allowAll && (
              <button
                type="button"
                className={link}
                onClick={() => go("all", shown)}
              >
                All of {shown}
              </button>
            )}
            {allowAll === "years" && (
              <button
                type="button"
                className={link}
                onClick={() => go("all", "all")}
              >
                All years
              </button>
            )}
            <button
              type="button"
              className={link}
              onClick={() => go(now.getMonth(), now.getFullYear())}
            >
              This month
            </button>
            {clearLabel && (
              <button
                type="button"
                className={link}
                onClick={() => go(null, null)}
              >
                {clearLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
