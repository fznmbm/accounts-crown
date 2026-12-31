import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import Modal, { ModalFooter } from "../components/Modal";
import MonthPicker from "../components/MonthPicker";
import HolidayForm, {
  HOLIDAY_TYPES,
  daysText,
} from "../components/HolidayForm";
import {
  addHoliday,
  coversRoute,
  holidayPeriods,
  tidyHolidays,
  weekdaysBetween,
} from "../lib/holidays";
import {
  MONTHS,
  MONTHS_SHORT,
  cleanNum,
  currentMonth,
  currentYear,
} from "../lib/utils";

const STYLE = {
  bank_holiday:
    "bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 border-blue-300 dark:border-blue-700",
  school_holiday:
    "bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-300 dark:border-green-700",
  inset_day:
    "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700",
};
const CHIP = {
  bank_holiday: "chip-blue",
  school_holiday: "chip-green",
  inset_day: "chip-amber",
};
const typeLabel = (type) =>
  HOLIDAY_TYPES.find((t) => t.value === type)?.label || type;
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// UK bank holidays 2025-2027 pre-loaded
const UK_BANK_HOLIDAYS = [
  { date: "2025-01-01", label: "New Year's Day" },
  { date: "2025-04-18", label: "Good Friday" },
  { date: "2025-04-21", label: "Easter Monday" },
  { date: "2025-05-05", label: "Early May bank holiday" },
  { date: "2025-05-26", label: "Spring bank holiday" },
  { date: "2025-08-25", label: "Summer bank holiday" },
  { date: "2025-12-25", label: "Christmas Day" },
  { date: "2025-12-26", label: "Boxing Day" },
  { date: "2026-01-01", label: "New Year's Day" },
  { date: "2026-04-03", label: "Good Friday" },
  { date: "2026-04-06", label: "Easter Monday" },
  { date: "2026-05-04", label: "Early May bank holiday" },
  { date: "2026-05-25", label: "Spring bank holiday" },
  { date: "2026-08-31", label: "Summer bank holiday" },
  { date: "2026-12-25", label: "Christmas Day" },
  { date: "2026-12-28", label: "Boxing Day (substitute)" },
  { date: "2027-01-01", label: "New Year's Day" },
  { date: "2027-03-26", label: "Good Friday" },
  { date: "2027-03-29", label: "Easter Monday" },
  { date: "2027-05-03", label: "Early May bank holiday" },
  { date: "2027-05-31", label: "Spring bank holiday" },
  { date: "2027-08-30", label: "Summer bank holiday" },
  { date: "2027-12-27", label: "Christmas Day (substitute)" },
  { date: "2027-12-28", label: "Boxing Day (substitute)" },
];

const monthDays = (month, year) => {
  const start = `${year}-${String(month + 1).padStart(2, "0")}`;
  const last = new Date(year, month + 1, 0).getDate();
  return weekdaysBetween(`${start}-01`, `${start}-${last}`);
};
const read = (key, now) => {
  const s = localStorage.getItem(key);
  return s !== null ? parseInt(s) : now;
};

export default function HolidayCalendar() {
  const { holidays, setHolidays, routes, attendance = [] } = useApp();
  const showConfirm = useConfirm();
  const [month, setMonth] = useState(() => read("hol_month", currentMonth()));
  const [year, setYear] = useState(() => read("hol_year", currentYear()));
  const [form, setForm] = useState(null); // { period } or { start }
  const [day, setDay] = useState(null); // the day being looked at

  const goTo = (m, y) => {
    setMonth(m);
    setYear(y);
    localStorage.setItem("hol_month", m);
    localStorage.setItem("hol_year", y);
  };

  const byDate = useMemo(() => {
    const idx = {};
    holidays.forEach((h) => (idx[h.date] ||= []).push(h));
    return idx;
  }, [holidays]);
  const allOff = (date) => (byDate[date] || []).some((h) => h.allRoutes);

  const days = monthDays(month, year);
  const periods = useMemo(() => holidayPeriods(holidays), [holidays]);
  const inMonth = periods.filter((p) =>
    p.items.some((h) => h.month === month && h.year === year),
  );
  const full = days.filter(allOff).length;
  const some = days.filter((d) => byDate[d]?.length && !allOff(d)).length;

  const routesText = (h) => {
    if (h.allRoutes) return "All routes";
    const nums = (h.routeIds || [])
      .map((id) => routes.find((r) => r.id === id))
      .filter(Boolean)
      .map((r) => cleanNum(r.number))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return nums.length
      ? `${count(nums.length, "route")}: ${nums.join(", ")}`
      : "No routes";
  };

  // B-25: days the register already has that no longer agree with the
  // calendar. Attendance then offers the fix
  const registerNote = (before, after) => {
    const off = (list, a) =>
      list.some((h) => h.date === a.date && coversRoute(h, a.routeId));
    const dates = new Set([...before, ...after].map((h) => h.date));
    const seen = attendance.filter((a) => dates.has(a.date));
    const ran = seen.filter(
      (a) => a.status !== "no_run" && !off(before, a) && off(after, a),
    );
    const lost = seen.filter(
      (a) =>
        a.status === "no_run" &&
        HOLIDAY_TYPES.some((t) => t.value === a.noRunReason) &&
        off(before, a) &&
        !off(after, a),
    );
    [
      [ran, "marked as run on this holiday"],
      [lost, "marked as holiday, but the holiday has gone"],
    ].forEach(([hits, what]) => {
      if (!hits.length) return;
      const nums = [
        ...new Set(
          hits.map((a) =>
            cleanNum(routes.find((r) => r.id === a.routeId)?.number || "?"),
          ),
        ),
      ];
      toast.warning(
        `Attendance has ${count(hits.length, "day")} ${what} (route ${nums.join(", ")}). Open Attendance to put ${hits.length === 1 ? "it" : "them"} right.`,
        {
          duration: 10000,
          action: {
            label: "Open Attendance",
            onClick: () => {
              localStorage.setItem("att_month", String(hits[0].month));
              localStorage.setItem("att_year", String(hits[0].year));
              window.location.assign("/attendance");
            },
          },
        },
      );
    });
  };

  const save = async (list, message) => {
    const before = holidays;
    if (!(await setHolidays(list))) return false; // message already shown
    toast.success(message);
    registerNote(before, list);
    return true;
  };

  const remove = async (items, title, what) => {
    const ok = await showConfirm({
      title,
      message: `${what} will be working days again.`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    const ids = new Set(items.map((h) => h.id));
    if (
      await save(
        holidays.filter((h) => !ids.has(h.id)),
        "Holiday deleted.",
      )
    )
      setDay(null);
  };
  const removePeriod = (p) =>
    remove(
      p.items,
      `Delete ${p.label}?`,
      `${daysText(p.from, p.to)} (${count(p.items.length, "day")}, ${p.allRoutes ? "all routes" : count(p.routeIds.length, "route")})`,
    );

  const importBankHolidays = () => {
    const known = UK_BANK_HOLIDAYS.filter((b) => b.date.startsWith(`${year}-`));
    if (!known.length) {
      toast.info(`The ${year} bank holidays aren't in the app yet.`);
      return;
    }
    let list = holidays;
    known.forEach((b) => {
      list = addHoliday(list, routes, {
        dates: [b.date],
        label: b.label,
        type: "bank_holiday",
        allRoutes: true,
      }).list;
    });
    if (list === holidays) {
      toast.info(`All ${year} bank holidays are already in.`);
      return;
    }
    save(list, `${year} bank holidays added.`);
  };

  // Separate entries that could be one holiday
  const tidyList = useMemo(() => {
    // Not a day when a route ran: it wasn't a holiday for everyone
    const ran = new Set(
      attendance
        .filter(
          (a) =>
            a.status !== "no_run" &&
            !(byDate[a.date] || []).some((h) => coversRoute(h, a.routeId)),
        )
        .map((a) => a.date),
    );
    return tidyHolidays(
      holidays,
      routes,
      Object.keys(byDate).filter((d) => !ran.has(d)),
    );
  }, [holidays, routes, attendance, byDate]);
  const tidied = useMemo(() => holidayPeriods(tidyList), [tidyList]);
  const canTidy = tidied.length < periods.length;
  const tidyUp = async () => {
    const list = tidyList;
    const was = new Set(holidays);
    const joined = holidayPeriods(
      list.filter((h) => !was.has(h) && h.allRoutes),
    );
    const ok = await showConfirm({
      title: "Tidy up holidays?",
      message: `${periods.length} lines become ${tidied.length}. ${
        joined.length
          ? `One holiday for all routes: ${joined
              .slice(0, 5)
              .map((p) => `${p.label}, ${daysText(p.from, p.to)}`)
              .join(
                "; ",
              )}${joined.length > 5 ? ` and ${joined.length - 5} more` : ""}. `
          : ""
      }No route gains or loses a day off.`,
      type: "info",
      confirmLabel: "Tidy up",
    });
    if (ok) save(list, "Holidays tidied up.");
  };

  const openDay = (date) =>
    byDate[date]?.length ? setDay(date) : setForm({ start: { from: date } });
  const periodOf = (h) => periods.find((p) => p.items.includes(h));

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Holiday Calendar"
        subtitle="Days routes don't run. Used by Attendance and invoices"
        actions={
          <>
            <MonthPicker month={month} year={year} onChange={goTo} />
            <button className="btn-secondary" onClick={importBankHolidays}>
              Add {year} bank holidays
            </button>
            <button
              className="btn-primary"
              onClick={() => setForm({ start: {} })}
            >
              + Add holiday
            </button>
          </>
        }
      />

      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5">
          {canTidy && (
            <div className="alert-info flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                Some holidays are saved separately but could be one line.
              </p>
              <button type="button" className="btn-secondary" onClick={tidyUp}>
                Tidy up
              </button>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            {[
              [
                "Working days",
                days.length - full,
                "text-gray-900 dark:text-gray-100",
              ],
              ["All routes off", full, "text-green-700 dark:text-green-400"],
              ["Some routes off", some, "text-amber-600 dark:text-amber-400"],
            ].map(([label, n, tone]) => (
              <div key={label} className="metric">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">
                  {label}
                </p>
                <p className={`text-2xl font-semibold ${tone}`}>{n}</p>
              </div>
            ))}
          </div>

          <div className="card overflow-hidden">
            <div className="p-2 sm:p-4 grid grid-cols-5 gap-1 sm:gap-2">
              {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => (
                <div
                  key={d}
                  className="text-center text-xs font-semibold text-gray-400 dark:text-gray-500 pb-1"
                >
                  {d}
                </div>
              ))}
              {Array.from({
                length: new Date(`${days[0]}T12:00:00`).getDay() - 1,
              }).map((_, i) => (
                <div key={`gap-${i}`} />
              ))}
              {days.map((d) => {
                const list = byDate[d] || [];
                const all = list.find((h) => h.allRoutes);
                const top = all || list[0];
                const off = new Set(list.flatMap((h) => h.routeIds || []));
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => openDay(d)}
                    aria-label={`${daysText(d)}: ${
                      top
                        ? list
                            .map((h) => `${h.label}, ${routesText(h)}`)
                            .join("; ")
                        : "working day, add a holiday"
                    }`}
                    className={`p-1 sm:p-2 min-w-0 rounded-lg sm:rounded-xl border-2 text-center transition hover:opacity-80 ${
                      top
                        ? `${STYLE[top.type] || STYLE.school_holiday} ${all ? "" : "border-dashed !bg-transparent"}`
                        : "bg-gray-50 dark:bg-gray-800 border-gray-100 dark:border-gray-700 text-gray-900 dark:text-gray-100 hover:border-blue-300 dark:hover:border-blue-600"
                    }`}
                  >
                    <span className="block text-base sm:text-lg font-bold">
                      {Number(d.slice(8))}
                    </span>
                    <span className="block text-[10px] sm:text-xs font-medium truncate">
                      {all
                        ? all.label
                        : top
                          ? count(off.size, "route")
                          : "\u00a0"}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="px-4 pb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-500 dark:text-gray-400">
              {HOLIDAY_TYPES.map((t) => (
                <span key={t.value} className="flex items-center gap-1.5">
                  <span
                    className={`w-3 h-3 rounded border ${STYLE[t.value]}`}
                  />
                  {t.label}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded border-2 border-dashed border-gray-400 dark:border-gray-500" />
                Some routes only
              </span>
            </div>
          </div>

          {inMonth.length === 0 ? (
            <EmptyState
              icon="📅"
              title={`No holidays in ${MONTHS[month]} ${year}`}
              description="Press a day in the calendar to add one."
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="card-section">
                <h2 className="section-title">
                  Holidays in {MONTHS[month]} {year}
                </h2>
              </div>
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {inMonth.map((p) => (
                  <Line
                    key={p.key}
                    h={p}
                    title={`${daysText(p.from, p.to)}, ${p.label}`}
                    text={`${count(p.items.length, "day")}. ${routesText(p)}`}
                  >
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setForm({ period: p })}
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      className="btn-delete"
                      onClick={() => removePeriod(p)}
                    >
                      Delete
                    </button>
                  </Line>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* The year at a glance, on a computer */}
        <div className="hidden lg:block w-52 flex-shrink-0 border-l border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-y-auto p-4">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-3">
            Working days in {year}
          </p>
          <div className="space-y-1.5">
            {MONTHS_SHORT.map((m, i) => {
              const list = monthDays(i, year);
              const off = list.filter(allOff).length;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => goTo(i, year)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                    i === month
                      ? "bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400"
                      : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
                  }`}
                >
                  <span className="font-medium">{m}</span>
                  <span className="font-semibold">{list.length - off}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {day && byDate[day]?.length > 0 && (
        <Modal title={daysText(day)} onClose={() => setDay(null)}>
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {byDate[day].map((h) => {
              const p = periodOf(h);
              return (
                <Line
                  key={h.id}
                  h={h}
                  flush
                  title={h.label}
                  text={`${routesText(h)}${p.items.length > 1 ? `. Part of ${daysText(p.from, p.to)}` : ""}`}
                >
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      setDay(null);
                      setForm({ period: p });
                    }}
                  >
                    {p.items.length > 1 ? "Change all days" : "Change"}
                  </button>
                  <button
                    type="button"
                    className="btn-delete"
                    onClick={() =>
                      remove([h], `Delete ${h.label}?`, `${daysText(day)} only`)
                    }
                  >
                    {p.items.length > 1 ? "Delete this day" : "Delete"}
                  </button>
                </Line>
              );
            })}
          </ul>
          <ModalFooter>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setDay(null)}
            >
              Close
            </button>
            {!allOff(day) && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  setForm({ start: { from: day, routeIds: [] } });
                  setDay(null);
                }}
              >
                + Add for other routes
              </button>
            )}
          </ModalFooter>
        </Modal>
      )}

      {form && (
        <HolidayForm
          period={form.period}
          start={form.start}
          onClose={() => setForm(null)}
          onSaved={registerNote}
        />
      )}
    </div>
  );
}

function Line({ h, title, text, flush, children }) {
  return (
    <li
      className={`py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${flush ? "" : "px-4"}`}
    >
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {title}{" "}
          <span className={`${CHIP[h.type] || CHIP.school_holiday} ml-1`}>
            {typeLabel(h.type)}
          </span>
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          {text}
        </p>
      </div>
      <div className="flex gap-1">{children}</div>
    </li>
  );
}
