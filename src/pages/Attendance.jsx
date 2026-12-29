import { useState, useMemo, useRef, useEffect, Fragment } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import EmptyState from "../components/EmptyState";
import DayCell from "../components/DayCell";
import AttendanceDay from "../components/AttendanceDay";
import AttendanceRoute from "../components/AttendanceRoute";
import { Choices } from "../components/PoolFields";
import { isMonthClosed } from "../lib/monthClose";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import {
  uid,
  MONTHS,
  MONTHS_SHORT,
  YEARS,
  currentMonth,
  currentYear,
  paDaysFromAttendance,
  getAllocTotalCost,
  cleanNum,
  fmt,
  pickStaff,
  staffLabel,
  clientLabelOf,
  routeRunsOn,
  routeRunsInMonth,
} from "../lib/utils";
import {
  calcAllocation,
  routeMonthRecords,
  allocationDrift,
  updateAllocation,
  holidayRuns,
  lostHolidayDays,
  HOLIDAY_NO_RUN,
  rateOn,
  legRateOn,
  weekdayBands,
  withBandDays,
  dayUnits,
} from "../lib/allocationCalc";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const NO_RUN_REASONS = [
  { value: "inset_day", label: "INSET day", color: "orange" },
  { value: "bank_holiday", label: "Bank holiday", color: "yellow" },
  { value: "school_holiday", label: "School holiday", color: "yellow" },
  { value: "all_children_absent", label: "All children absent", color: "red" },
  { value: "vehicle_issue", label: "Vehicle issue", color: "red" },
  {
    value: "driver_absent",
    label: "Driver absent — no cover arranged",
    color: "red",
  },
  {
    value: "non_operational",
    label: "Non-operational day (route doesn't run today)",
    color: "dark",
  },
  { value: "other", label: "Other", color: "red" },
];

// Get all Mon–Fri dates for a given month/year
function getAllDays(month, year) {
  const days = [];
  const d = new Date(year, month, 1);
  while (d.getMonth() === month) {
    days.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return days;
}

function getWorkingDays(month, year, activeRoutes) {
  const all = getAllDays(month, year);
  // Collect all days of week any route operates on
  const neededDows = new Set();
  activeRoutes.forEach((r) => {
    const opDays = r.operationalDays || [1, 2, 3, 4, 5];
    opDays.forEach((d) => neededDows.add(d));
  });
  // Always include Mon-Fri minimum
  [1, 2, 3, 4, 5].forEach((d) => neededDows.add(d));
  return all.filter((d) => neededDows.has(d.getDay()));
}
function dateKey(d) {
  return d instanceof Date
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : d;
}

function fmtDate(d) {
  return new Date(d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

const STATUS_STYLE = {
  ran: "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800",
  half_day:
    "bg-blue-100  dark:bg-blue-900/30  text-blue-700  dark:text-blue-400  border-blue-200  dark:border-blue-800",
  no_run:
    "bg-red-100   dark:bg-red-900/30   text-red-700   dark:text-red-400   border-red-200   dark:border-red-800",
  cover:
    "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800",
  split:
    "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800",
  empty:
    "bg-gray-50   dark:bg-gray-800/50  text-gray-300  dark:text-gray-600  border-gray-100  dark:border-gray-700",
  no_run_orange:
    "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-800",
  no_run_yellow:
    "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 border-yellow-200 dark:border-yellow-800",
  no_run_red:
    "bg-red-100    dark:bg-red-900/30    text-red-700    dark:text-red-400    border-red-200    dark:border-red-800",
  no_run_dark:
    "bg-gray-200   dark:bg-gray-700      text-gray-500   dark:text-gray-400   border-gray-300   dark:border-gray-600",
};

const NO_RUN_STYLE = {
  orange:
    "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-800",
  yellow:
    "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 border-yellow-200 dark:border-yellow-800",
  red: "bg-red-100    dark:bg-red-900/30    text-red-700    dark:text-red-400    border-red-200    dark:border-red-800",
  dark: "bg-gray-200   dark:bg-gray-700      text-gray-500   dark:text-gray-400   border-gray-300   dark:border-gray-600",
};

export default function Attendance() {
  const {
    routes,
    staff,
    pupils,
    attendance,
    setAttendance,
    deleteAttendanceRecords,
    holidays,
    setHolidays,
    allocations,
    setAllocations,
    invoices = [],
    submissions = [],
    billingRecipients = [],
    monthCloses = [],
  } = useApp();

  // const [month, setMonth] = useState(currentMonth());
  // const [year, setYear] = useState(currentYear());
  const [month, setMonth] = useState(() => {
    const saved = localStorage.getItem("att_month");
    return saved !== null ? parseInt(saved) : currentMonth();
  });
  const [year, setYear] = useState(() => {
    const saved = localStorage.getItem("att_year");
    return saved !== null ? parseInt(saved) : currentYear();
  });

  // Which routes the grid shows: words typed in the search box, and a
  // filter ({ key, period, ids }) that keeps the routes it found when it was
  // picked, so a route doesn't vanish while you're marking it
  const [routeSearch, setRouteSearch] = useState("");
  const [routeFilter, setRouteFilter] = useState(null);
  // "day" lists one day's routes, "month" is the grid. Phones start on day
  const [view, setViewState] = useState(
    () =>
      localStorage.getItem("att_view") ||
      (window.innerWidth < 640 ? "day" : "month"),
  );
  const setView = (v) => {
    setViewState(v);
    // A route is something you look up, so it isn't where the page opens
    if (v !== "route") localStorage.setItem("att_view", v);
  };
  const [routePick, setRoutePick] = useState(null); // route id, route view
  const [dayPick, setDayPick] = useState(null); // { period, key }
  const dayEdge = useRef(null); // "first" / "last" after stepping months
  const [showTools, setShowTools] = useState(false); // phones: month buttons

  const [editing, setEditing] = useState(null); // { date, routeId }
  const [form, setForm] = useState(null);

  const [showBulkAssign, setShowBulkAssign] = useState(false);
  const [bulkRoute, setBulkRoute] = useState(null);
  const [bulkDriverId, setBulkDriverId] = useState("");
  const [bulkStatus, setBulkStatus] = useState("ran");
  const [bulkDates, setBulkDates] = useState([]);
  const [bulkPaId, setBulkPaId] = useState("__keep");
  const [bulkReason, setBulkReason] = useState("inset_day");
  const [bulkHolToCal, setBulkHolToCal] = useState(true);
  const [bulkFrozen, setBulkFrozen] = useState(null);
  const [noRunOtherText, setNoRunOtherText] = useState("");
  // Day form: also put a holiday marked here into the Holiday Calendar
  const [holToCalendar, setHolToCalendar] = useState(true);

  const [clipboard, setClipboard] = useState(null); // { status, driverId, driverName, ... }
  const [contextMenu, setContextMenu] = useState(null); // { x, y, date, route }
  const [showSummary, setShowSummary] = useState(false); // phones: driver days panel

  // Touch screens: press and hold a cell to open the copy/paste menu
  // (iPhones never send a right-click)
  const longPress = useRef(null);
  const startLongPress = (e, payload) => {
    const t = e.touches?.[0];
    if (!t) return;
    longPress.current = setTimeout(() => {
      longPress.current = "fired";
      setContextMenu({ x: t.clientX, y: t.clientY, ...payload });
    }, 500);
  };
  const cancelLongPress = () => {
    if (longPress.current && longPress.current !== "fired")
      clearTimeout(longPress.current);
  };

  const showConfirm = useConfirm();

  // Routes that run in this month — one that starts later or has ended
  // doesn't get a column
  const activeRoutes = routes.filter(
    (r) => r.active && !r.suspended && routeRunsInMonth(r, month, year),
  );
  const workingDays = getWorkingDays(month, year, activeRoutes);
  const drivers = staff.filter(
    (s) => s.type === "driver" || s.type === "driver_pa",
  );
  const pas = staff.filter((s) => s.type === "pa" || s.type === "driver_pa");

  // Index attendance by date+routeId for fast lookup
  const attIndex = useMemo(() => {
    const idx = {};
    attendance
      .filter((a) => a.month === month && a.year === year)
      .forEach((a) => {
        idx[`${a.date}_${a.routeId}`] = a;
      });
    return idx;
  }, [attendance, month, year]);

  // Get attendance record or null
  const getAtt = (date, routeId) =>
    attIndex[`${dateKey(date)}_${routeId}`] || null;

  const isHoliday = (date, routeId) => {
    const key = dateKey(date);
    return holidays.some(
      (h) => h.date === key && (h.allRoutes || h.routeIds?.includes(routeId)),
    );
  };

  const isNonOperational = (date, routeId) => {
    const route = activeRoutes.find((r) => r.id === routeId);
    if (!route) return false;
    const opDays = route.operationalDays || [1, 2, 3, 4, 5];
    const dow = (date instanceof Date ? date : new Date(date)).getDay();
    // Days before the first run day or after the last count as not running
    return !opDays.includes(dow) || !routeRunsOn(route, dateKey(date));
  };
  // Outside the route's first/last run days: "Not started" or "Ended"
  const offRun = (date, route) =>
    routeRunsOn(route, dateKey(date))
      ? null
      : route.firstRunDay && dateKey(date) < route.firstRunDay
        ? "Not started"
        : "Ended";
  const runDay = (k) =>
    new Date(k).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const offRunText = (route) =>
    route.firstRunDay && route.lastRunDay
      ? `Route ${route.number} runs ${runDay(route.firstRunDay)} – ${runDay(route.lastRunDay)}.`
      : route.firstRunDay
        ? `Route ${route.number} starts on ${runDay(route.firstRunDay)}.`
        : `Route ${route.number} ended on ${runDay(route.lastRunDay)}.`;

  const getHolidayLabel = (date) => {
    const key = dateKey(date);
    return holidays.find((h) => h.date === key)?.label || "";
  };

  const getHolidayType = (date, routeId) => {
    const key = dateKey(date);
    return (
      holidays.find(
        (h) => h.date === key && (h.allRoutes || h.routeIds?.includes(routeId)),
      )?.type || "school_holiday"
    );
  };

  const HOL_LABEL = {
    bank_holiday: "BH",
    school_holiday: "SH",
    inset_day: "INSET",
  };

  const HOL_STYLE = {
    bank_holiday: STATUS_STYLE.no_run_yellow,
    school_holiday: STATUS_STYLE.no_run_yellow,
    inset_day: STATUS_STYLE.no_run_orange,
  };

  // Cell display
  const getCellStatus = (att) => {
    if (!att) return "empty";
    if (att.status === "no_run") {
      const reason = NO_RUN_REASONS.find((r) => r.value === att.noRunReason);
      return reason ? `no_run_${reason.color}` : "no_run";
    }
    if (att.status === "half_day") return "half_day";
    if (att.isSplitRun) return "split";
    if (att.isCoverDriver) return "cover";
    return "ran";
  };

  // Name in a cell: the staff member's short name, else their first name
  const cellName = (id, name) => {
    const s = id ? staff.find((x) => x.id === id) : null;
    return s?.shortName?.trim() || (s?.name || name || "").split(" ")[0];
  };
  const getCellLabel = (att, route) => {
    if (!att) return "";
    if (att.status === "no_run") {
      const reason = NO_RUN_REASONS.find((r) => r.value === att.noRunReason);
      if (att.noRunReason === "inset_day") return "INSET";
      if (att.noRunReason === "bank_holiday") return "BH";
      if (att.noRunReason === "school_holiday") return "SH";
      if (att.noRunReason === "non_operational") return "—";
      return "✕";
    }
    if (att.status === "half_day")
      return `½ ${getCellLabel({ ...att, status: "ran" }, route)}`;
    if (att.isSplitRun) {
      const am = cellName(att.amDriverId, att.amDriverName) || "?";
      const pm =
        cellName(att.pmDriverId, att.pmDriverName) ||
        cellName(att.amDriverId, att.amDriverName) ||
        "?";
      return `${am}/${pm}`;
    }
    if (att.isExternalDriver)
      return `EXT:${att.externalDriverName?.split(" ")[0] || "?"}`;
    if (att.isCoverDriver) return cellName(att.driverId, att.driverName) || "~";
    return cellName(att.driverId, "") || "✓";
  };
  /**
   * The PA on a day that ran: { text, usual } — "PA Mary", "Cover PA Uma",
   * "Ext PA Jo", "PA Mary/Uma" on a split day — or null when nobody is marked
   */
  const dayPA = (att, route) => {
    if (!att || att.status === "no_run") return null;
    const first = (n) => (n || "").trim().split(" ")[0];
    if (
      att.isSplitRun &&
      (att.amPaId || att.amPaName || att.pmPaId || att.pmPaName)
    ) {
      const am = cellName(att.amPaId, att.amPaName);
      const pm = cellName(att.pmPaId, att.pmPaName);
      const names =
        am && pm
          ? am === pm
            ? am
            : `${am}/${pm}`
          : am
            ? `${am} AM`
            : `${pm} PM`;
      const ext = (!att.amPaId && am) || (!att.pmPaId && pm);
      const usual = [route.primaryPAId, route.pmPaId].filter(Boolean);
      const cover =
        usual.length > 0 &&
        [att.amPaId, att.pmPaId].some((id) => id && !usual.includes(id));
      return {
        text: `${ext ? "Ext PA" : cover ? "Cover PA" : "PA"} ${names}`,
        usual: !ext && !cover,
      };
    }
    if (att.isExternalPA || att.externalPAName)
      return {
        text: `Ext PA ${first(att.externalPAName) || "?"}`,
        usual: false,
      };
    if (!att.paId) return null;
    const cover = !!route.primaryPAId && att.isCoverPA;
    return {
      text: `${cover ? "Cover PA" : "PA"} ${cellName(att.paId, att.paName) || "?"}`,
      usual: !cover,
    };
  };

  // ── Different PM staff (route.splitStaff): every run day is a split day ──
  const splitFor = (r) => {
    if (!r?.splitStaff) return {};
    const nm = (id) => staff.find((s) => s.id === id)?.name || null;
    const amD = r.primaryDriverId || null;
    const pmD = r.pmDriverId || r.primaryDriverId || null;
    const amP = r.primaryPAId || null;
    const pmP = r.pmPaId || r.primaryPAId || null;
    return {
      isSplitRun: true,
      amDriverId: amD,
      amDriverName: nm(amD),
      pmDriverId: pmD,
      pmDriverName: nm(pmD),
      amPaId: amP,
      amPaName: nm(amP),
      pmPaId: pmP,
      pmPaName: nm(pmP),
    };
  };

  // ── Pay recorded on the day for covers and external staff ──
  // Keys: driver / pa (whole day), amDriver / pmDriver / amPa / pmPa (halves)
  const numOrNull = (v) =>
    v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const whoFor = (a, key) =>
    ({
      driver: a.isExternalDriver
        ? `x:${(a.externalDriverName || "").trim().toLowerCase()}`
        : a.driverId,
      pa: a.isExternalPA
        ? `x:${(a.externalPAName || "").trim().toLowerCase()}`
        : a.paId,
      amDriver:
        a.amDriverId ||
        (a.amDriverName ? `x:${a.amDriverName.trim().toLowerCase()}` : ""),
      pmDriver:
        a.pmDriverId ||
        (a.pmDriverName ? `x:${a.pmDriverName.trim().toLowerCase()}` : ""),
      amPa:
        a.amPaId || (a.amPaName ? `x:${a.amPaName.trim().toLowerCase()}` : ""),
      pmPa:
        a.pmPaId || (a.pmPaName ? `x:${a.pmPaName.trim().toLowerCase()}` : ""),
    })[key] || "";
  const nameFor = (a, key) =>
    ({
      driver: a.isExternalDriver ? a.externalDriverName : a.driverName,
      pa: a.isExternalPA ? a.externalPAName : a.paName,
      amDriver: a.amDriverName,
      pmDriver: a.pmDriverName,
      amPa: a.amPaName,
      pmPa: a.pmPaName,
    })[key] || "";
  // The last price this person got on this route for this kind of shift —
  // only from a day on the same rate (not from before a rate band, or from
  // a weekday with its own band)
  // A half day is half the price, so it's scaled to the day being priced
  const lastPrice = (route, key, who, day) => {
    const date = day.date;
    const part = (a) =>
      (key === "driver" || key === "pa") && a.status === "half_day" ? 0.5 : 1;
    const role = /pa/i.test(key) ? "pa" : "driver";
    const rateNow = rateOn(route, date, role);
    const prev = attendance
      .filter(
        (a) =>
          a.routeId === route.id &&
          a.date < date &&
          // a £0 isn't a price to copy forward
          numOrNull(a.payRates?.[key]) > 0 &&
          whoFor(a, key) === who &&
          rateOn(route, a.date, role) === rateNow,
      )
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    return prev
      ? r2((Number(prev.payRates[key]) / part(prev)) * part(day))
      : null;
  };
  /**
   * A day with the weekday band it really uses (_band, _moved) — a band
   * moves to the nearest running day when its own day doesn't run. Uses
   * the given values for that day, the register for the rest of the week.
   */
  const bandDay = (r, f, list = attendance) => {
    if (!weekdayBands(r).length) return f;
    const week = list.filter(
      (a) =>
        a.routeId === r.id &&
        a.date !== f.date &&
        Math.abs(new Date(a.date) - new Date(f.date)) < 7 * 864e5,
    );
    return (
      withBandDays(r, [...week, { ...f, routeId: r.id }]).find(
        (a) => a.date === f.date,
      ) || f
    );
  };
  const bandName = (r, id) =>
    id === "none"
      ? "Standard rate"
      : weekdayBands(r).find((b) => String(b.id) === id)?.description ||
        "Rate band";
  const dayLabel = (d) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  /**
   * The route-rate price for each pay key on a day (driver / pa whole-day,
   * amDriver / pmDriver / amPa / pmPa halves) — rate bands included, a
   * moved one too
   */
  const dayDefaults = (r, f) => {
    const day = bandDay(r, f);
    const dRate = rateOn(r, day, "driver");
    const pRate = rateOn(r, day, "pa");
    const leg = {
      amDriver: legRateOn(r, day, "driver", "am"),
      pmDriver: legRateOn(r, day, "driver", "pm"),
      amPa: legRateOn(r, day, "pa", "am"),
      pmPa: legRateOn(r, day, "pa", "pm"),
    };
    // Days from the status, as saving works it out — not the day's old
    // value (a day that was "No run" still holds 0 until it's saved)
    const dayDays = f.status === "half_day" ? 0.5 : 1;
    return {
      driver: (r.splitStaff ? leg.amDriver + leg.pmDriver : dRate) * dayDays,
      pa: (r.splitStaff ? leg.amPa + leg.pmPa : pRate) * dayDays,
      ...leg,
    };
  };
  /**
   * The covers / external people on a day: [key, label, who] — or, with
   * regulars = true, the route's own staff instead
   */
  const payPeople = (r, f, regulars = false) => {
    const pmDrv = r.splitStaff
      ? r.pmDriverId || r.primaryDriverId
      : r.primaryDriverId;
    const pmPa = r.splitStaff ? r.pmPaId || r.primaryPAId : r.primaryPAId;
    const hasPA = r.splitStaff
      ? !!(r.primaryPAId || r.pmPaId)
      : !!r.primaryPAId;
    const cand = f.isSplitRun
      ? [
          ["amDriver", "AM driver", r.primaryDriverId],
          ["pmDriver", "PM driver", pmDrv],
          ...(hasPA
            ? [
                ["amPa", "AM PA", r.primaryPAId],
                ["pmPa", "PM PA", pmPa],
              ]
            : []),
        ]
      : [
          ["driver", "Driver", r.primaryDriverId],
          ...(hasPA ? [["pa", "PA", r.primaryPAId]] : []),
        ];
    return cand
      .map(([key, label, regId]) => [key, label, whoFor(f, key), regId])
      .filter(
        ([, , who, regId]) =>
          who && who !== "x:" && (regulars ? who === regId : who !== regId),
      );
  };
  /** Regular staff with no price of their own on the day being edited */
  const canPrice = (f) => {
    const r = routes.find((x) => x.id === f.routeId) || {};
    if (f.status === "no_run") return [];
    return payPeople(r, f, true).filter(
      ([key, , who]) => !ownPrice(f, key, who),
    );
  };
  const ownPrice = (f, key, who) =>
    f._payWho?.[key] === who && f.payRates?.[key] !== undefined;
  /**
   * The same people with the pay to suggest for them, plus regular staff
   * given a different price on this day
   */
  const payItems = (f) => {
    if (!f || f.status === "no_run") return [];
    const r = routes.find((x) => x.id === f.routeId) || {};
    const def = dayDefaults(r, f);
    const own = payPeople(r, f, true)
      .filter(([key, , who]) => ownPrice(f, key, who))
      .map(([key, label, who]) => ({
        key,
        label,
        who,
        regular: true,
        name: nameFor(f, key) || cellName(who, ""),
        suggested: r2(def[key]),
        from: `usually ${money(def[key])}`,
      }));
    const covers = payPeople(r, f).map(([key, label, who]) => {
      const last = lastPrice(r, key, who, f);
      return {
        key,
        label,
        who,
        name: nameFor(f, key),
        suggested: last ?? r2(def[key]),
        from: last != null ? "their last price" : "route rate",
      };
    });
    return [...covers, ...own];
  };
  const payValue = (f, it) =>
    f._payWho?.[it.key] === it.who && f.payRates?.[it.key] !== undefined
      ? f.payRates[it.key]
      : it.suggested;

  // ── What's different on a day ─────────────────────────────────────────────
  // Things worth knowing when marking a day, in full in the day form and as
  // a few words on its cell (short): rate changes (a band starts, a weekday
  // band moved or set by hand), a price that differs from the rate or from
  // the person's last one, the route starting / ending / splitting, and
  // things to fix (no PA, no price). Notes and absent children (no short)
  // show as the cell's white corner.
  const KEY_LABEL = {
    driver: "",
    pa: " (PA)",
    amDriver: " AM",
    pmDriver: " PM",
    amPa: " AM PA",
    pmPa: " PM PA",
  };
  const KEY_SHORT = {
    driver: "",
    pa: "PA ",
    amDriver: "AM ",
    pmDriver: "PM ",
    amPa: "PA AM ",
    pmPa: "PA PM ",
  };
  const money = (n) => `£${r2(n).toFixed(2).replace(/\.00$/, "")}`;
  const bandText = (b) => {
    const parts = [
      b.wsccRate !== "" &&
        b.wsccRate != null &&
        `contract ${money(b.wsccRate)}`,
      b.driverRate !== "" &&
        b.driverRate != null &&
        `driver pay ${money(b.driverRate)}`,
      b.wsccPaRate !== "" &&
        b.wsccPaRate != null &&
        `PA contract ${money(b.wsccPaRate)}`,
      b.paRate !== "" && b.paRate != null && `PA pay ${money(b.paRate)}`,
    ].filter(Boolean);
    return `${b.isAdditive ? "Extra" : "New rate"} from today${b.description ? ` — ${b.description}` : ""}${parts.length ? `: ${parts.join(", ")}` : ""}`;
  };
  const dayNotes = useMemo(() => {
    const out = {};
    const add = (date, routeId, kind, text, short = "") => {
      const k = `${date}_${routeId}`;
      (out[k] = out[k] || []).push({ kind, text, short });
    };
    // A closed month is settled — nothing to fix there
    const closed = isMonthClosed(monthCloses, month, year);
    const ym = `${year}-${String(month + 1).padStart(2, "0")}`;
    const inMonth = (d) => !!d && String(d).slice(0, 7) === ym;
    activeRoutes.forEach((r) => {
      // The route starting, ending or splitting
      if (inMonth(r.firstRunDay))
        add(r.firstRunDay, r.id, "route", "First run day", "First day");
      if (inMonth(r.lastRunDay))
        add(r.lastRunDay, r.id, "route", "Last run day", "Last day");
      if (r.splitFromId && inMonth(r.splitDate)) {
        const from = routes.find((x) => x.id === r.splitFromId);
        add(
          r.splitDate,
          r.id,
          "route",
          `Split from Route ${from ? cleanNum(from.number) : "?"} from today`,
          "Split",
        );
      }
      routes
        .filter((x) => x.splitFromId === r.id && inMonth(x.splitDate))
        .forEach((x) =>
          add(
            x.splitDate,
            r.id,
            "route",
            `Route ${cleanNum(x.number)} split off from today`,
            "Split",
          ),
        );
      // Rate bands that start this month
      (r.rateBands || [])
        .filter((b) => inMonth(b.effectiveFrom))
        .forEach((b) =>
          add(
            b.effectiveFrom,
            r.id,
            "rate",
            bandText(b),
            b.isAdditive
              ? "Extra starts"
              : numOrNull(b.driverRate) != null
                ? `New rate ${money(b.driverRate)}`
                : "New rate",
          ),
        );
      const recs = attendance.filter((a) => a.routeId === r.id);
      const days = withBandDays(r, recs) || [];
      days
        .filter((a) => a.month === month && a.year === year)
        .forEach((a) => {
          // Weekday bands moved or set by hand
          if (a._moved)
            add(
              a.date,
              r.id,
              "rate",
              `${bandName(r, a._band)} rate — moved here from ${dayLabel(a._moved)}, which didn't run`,
              bandName(r, a._band),
            );
          else if (a.rateBand)
            add(
              a.date,
              r.id,
              "rate",
              `Rate set by hand: ${bandName(r, a.rateBand)}`,
              bandName(r, a.rateBand),
            );
          if (a.status === "no_run") {
            const to = days.find((x) => x._moved === a.date);
            if (to)
              add(
                a.date,
                r.id,
                "rate",
                `${bandName(r, to._band)} rate moved to ${dayLabel(to.date)}`,
                `Rate to ${dayLabel(to.date).split(/[ ,]/)[0]}`,
              );
          }
          // Prices that differ from the rate, or from their last price
          if (a.status !== "no_run" && a.payRates) {
            const def = dayDefaults(r, a);
            // A regular's one-off is compared with their usual rate
            const regulars = payPeople(r, a, true).map(([key]) => key);
            Object.entries(a.payRates).forEach(([key, v]) => {
              const price = numOrNull(v);
              const who = whoFor(a, key);
              if (price == null || !who || who === "x:") return;
              const last = regulars.includes(key)
                ? null
                : lastPrice(r, key, who, a);
              const was = last ?? r2(def[key]);
              if (Math.abs(price - was) < 0.005) return;
              add(
                a.date,
                r.id,
                "price",
                `${nameFor(a, key) || "Someone"}${KEY_LABEL[key] || ""} ${money(price)} — ${last != null ? "was" : "route rate"} ${money(was)}`,
                `${KEY_SHORT[key] || ""}${money(price)}`,
              );
            });
          }
          // Things to fix
          if (a.status !== "no_run" && !closed) {
            if ((r.primaryPAId || r.pmPaId) && !dayPA(a, r))
              add(
                a.date,
                r.id,
                "alert",
                "No PA marked — this route has a PA",
                "No PA",
              );
            const unpriced = payPeople(r, a).filter(
              ([key]) => numOrNull(a.payRates?.[key]) == null,
            );
            if (unpriced.length)
              add(
                a.date,
                r.id,
                "alert",
                `No price saved for ${[...new Set(unpriced.map(([key]) => nameFor(a, key) || "a cover"))].join(" and ")} — the route rate is used until you save one`,
                "No price",
              );
          }
          if (a.status !== "no_run")
            (a.childrenAttendance || [])
              .filter((c) => c.attended === false)
              .forEach((c) =>
                add(
                  a.date,
                  r.id,
                  "child",
                  `${c.name || "A child"} absent${c.absenceReason ? ` — ${c.absenceReason}` : ""}`,
                ),
              );
          if (a.notes?.trim())
            add(a.date, r.id, "note", `Note: ${a.notes.trim()}`);
        });
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendance, routes, staff, holidays, month, year, monthCloses]);
  const NO_RUN_SHORT = {
    all_children_absent: "All absent",
    vehicle_issue: "Vehicle issue",
    driver_absent: "Driver absent",
  };
  /** The small lines under the name on a day, and whether it has a note */
  const cellDetail = (day, route, att) => {
    const notes = dayNotes[`${dateKey(day)}_${route.id}`] || [];
    const pa = dayPA(att, route);
    const reason =
      att?.status === "no_run"
        ? NO_RUN_SHORT[att.noRunReason] ||
          (att.noRunReason || "").match(/^other: (.+)/)?.[1]
        : "";
    const lines = [
      ...(reason ? [{ text: reason, tone: "quiet" }] : []),
      ...(pa ? [{ text: pa.text, tone: pa.usual ? "quiet" : "info" }] : []),
      ...notes
        .filter((n) => n.short)
        .map((n) => ({
          text: n.short,
          tone: n.kind === "alert" ? "alert" : "info",
        })),
    ].filter((l, i, all) => all.findIndex((x) => x.text === l.text) === i);
    return {
      lines,
      hasNote: notes.some((n) => n.kind === "note" || n.kind === "child"),
      title: notesTitle(notes),
    };
  };

  const notesTitle = (notes) =>
    notes?.length ? notes.map((n) => `• ${n.text}`).join("\n") : undefined;

  // ── Finding routes in the grid ────────────────────────────────────────────
  const period = `${year}-${month}`;
  const needsMark = (d, r) =>
    !getAtt(d, r.id) && !isHoliday(d, r.id) && !isNonOperational(d, r.id);
  /** Route ids for each filter, and the words each route is found by */
  const routeFinder = useMemo(() => {
    const today = dateKey(new Date());
    const past = workingDays.filter((d) => dateKey(d) <= today);
    const found = { mark: [], fix: [], different: [] };
    const words = {};
    const byId = new Map(staff.map((x) => [x.id, x]));
    const STAFF_IDS =
      "primaryDriverId pmDriverId primaryPAId pmPaId driverId paId amDriverId amPaId".split(
        " ",
      );
    const STAFF_NAMES =
      "driverName externalDriverName paName externalPAName amDriverName pmDriverName amPaName pmPaName".split(
        " ",
      );
    const byRoute = {};
    attendance.forEach((a) => {
      if (a.month === month && a.year === year)
        (byRoute[a.routeId] = byRoute[a.routeId] || []).push(a);
    });
    // The first day to look at for a filter, so the grid can go to it
    const first = {};
    const firstDay = (key, d) => {
      if (!first[key] || d < first[key]) first[key] = d;
    };
    const kinds = {};
    Object.entries(dayNotes).forEach(([k, list]) => {
      // Keys are "YYYY-MM-DD_routeId"
      const id = k.slice(11);
      kinds[id] = kinds[id] || new Set();
      list.forEach((n) => kinds[id].add(n.kind));
      if (list.some((n) => n.kind === "alert")) firstDay("fix", k.slice(0, 10));
    });
    activeRoutes.forEach((r) => {
      const recs = byRoute[r.id] || [];
      const k = [...(kinds[r.id] || [])];
      const blank = past.find((d) => needsMark(d, r));
      if (blank) {
        found.mark.push(r.id);
        firstDay("mark", dateKey(blank));
      }
      if (k.includes("alert")) found.fix.push(r.id);
      if (
        k.some((x) => x !== "alert") ||
        recs.some((a) => dayPA(a, r)?.usual === false)
      )
        found.different.push(r.id);
      // The regular staff and everyone who worked it this month
      const people = [r, ...recs].flatMap((x) => [
        ...STAFF_IDS.flatMap((k) => [
          byId.get(x[k])?.name,
          byId.get(x[k])?.shortName,
        ]),
        ...STAFF_NAMES.map((k) => x[k]),
      ]);
      words[r.id] = [
        ...new Set([
          r.number,
          String(r.number || "").replace(/[^a-z0-9]/gi, ""),
          r.name,
          ...people,
        ]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    });
    return { found, words, first };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendance, routes, staff, holidays, month, year, dayNotes]);
  const activeFilter = routeFilter?.period === period ? routeFilter : null;
  const searchWords = routeSearch.trim().toLowerCase().split(/\s+/);
  const matchesSearch = (r) =>
    searchWords.every((w) => routeFinder.words[r.id]?.includes(w));
  const shownRoutes = activeRoutes.filter(
    (r) =>
      (!activeFilter || activeFilter.ids.includes(r.id)) && matchesSearch(r),
  );
  const isFiltered = !!activeFilter || !!routeSearch.trim();
  // Picking "To mark" or "To fix" goes to the first day that needs it
  useEffect(() => {
    if (!routeFilter?.goTo) return;
    document
      .getElementById(`att-day-${routeFilter.goTo}`)
      ?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [routeFilter]);
  const showAllRoutes = () => {
    setRouteSearch("");
    setRouteFilter(null);
  };

  // ── Day view ──────────────────────────────────────────────────────────────
  const todayKey = dateKey(new Date());
  const dayKeys = workingDays.map((d) => dateKey(d));
  // This month opens on today (or the last working day); a past month on
  // the first day still to mark
  const startDay = () => {
    const past = dayKeys.filter((k) => k <= todayKey);
    if (past.length === 0) return dayKeys[0];
    if (past.length < dayKeys.length || past.includes(todayKey))
      return past[past.length - 1];
    return routeFinder.first.mark || dayKeys[0];
  };
  const dayShown = dayKeys.includes(dayPick?.key) ? dayPick.key : startDay();
  // Kept when picked, so marking a day doesn't move you to another one
  useEffect(() => {
    const edge = dayEdge.current;
    dayEdge.current = null;
    setDayPick({
      period,
      key:
        edge === "first"
          ? dayKeys[0]
          : edge === "last"
            ? dayKeys[dayKeys.length - 1]
            : startDay(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);
  const stepDay = (by) => {
    const next = dayKeys[dayKeys.indexOf(dayShown) + by];
    if (next) {
      setDayPick({ period, key: next });
      return;
    }
    // Past the end of the month: on to the next one, or back
    const d = new Date(year, month + by, 1);
    if (!YEARS.includes(d.getFullYear())) return;
    dayEdge.current = by > 0 ? "first" : "last";
    setMonth(d.getMonth());
    setYear(d.getFullYear());
    localStorage.setItem("att_month", d.getMonth());
    localStorage.setItem("att_year", d.getFullYear());
  };
  /** One route on the day shown, and which part of the list it goes in */
  const dayItem = (day, r) => {
    const recorded = getAtt(day, r.id);
    const base = { route: r, lines: [], hasNote: false };
    if (isHoliday(day, r.id)) {
      const type = getHolidayType(day, r.id);
      return {
        ...base,
        group: "closed",
        label: HOL_LABEL[type] || "Holiday",
        lines: [holidayFor(dateKey(day), r.id)?.label]
          .filter(Boolean)
          .map((text) => ({ text, tone: "quiet" })),
        style: HOL_STYLE[type] || STATUS_STYLE.no_run_yellow,
      };
    }
    if (isNonOperational(day, r.id)) {
      if (recorded && offRun(day, r))
        return {
          ...base,
          group: "fix",
          label: `⚠ ${getCellLabel(recorded, r)}`,
          lines: [{ text: "Outside run days", tone: "alert" }],
          style: STATUS_STYLE.no_run_red,
          onOpen: () => openCell(day, r),
        };
      return {
        ...base,
        group: "off",
        label: offRun(day, r) || "—",
        style: STATUS_STYLE.no_run_dark,
      };
    }
    const onOpen = () => openCell(day, r);
    if (!recorded) {
      const am = cellName(r.primaryDriverId, "");
      const pm = r.splitStaff ? cellName(r.pmDriverId, "") : "";
      return {
        ...base,
        group: "mark",
        noDriver: !am,
        label: am
          ? `${pm && pm !== am ? `${am}/${pm}` : am}?`
          : "No regular driver",
        style:
          "border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400",
        onOpen,
      };
    }
    const d = cellDetail(day, r, recorded);
    const group =
      recorded.status === "no_run"
        ? "closed"
        : d.lines.some((l) => l.tone === "alert")
          ? "fix"
          : d.hasNote ||
              recorded.status === "half_day" ||
              d.lines.some((l) => l.tone !== "quiet") ||
              payPeople(r, recorded).length > 0
            ? "different"
            : "usual";
    return {
      ...base,
      group,
      label: getCellLabel(recorded, r),
      lines: d.lines,
      hasNote: d.hasNote,
      style: STATUS_STYLE[getCellStatus(recorded)],
      onOpen,
    };
  };
  // ── Route view ────────────────────────────────────────────────────────────
  const routeChoices = activeRoutes.filter(matchesSearch);
  const routeShown =
    routeChoices.find((r) => r.id === routePick) || routeChoices[0] || null;
  /** The route's month as calendar days, and who worked it */
  const routeMonth = (r) => {
    const recs = routeMonthRecords(attendance, r, month, year);
    const ops = r.operationalDays || [1, 2, 3, 4, 5];
    const days = getAllDays(month, year)
      .filter((d) => {
        const dow = d.getDay();
        return (dow > 0 && dow < 6) || ops.includes(dow);
      })
      .map((d) => {
        const key = dateKey(d);
        const item = dayItem(d, r);
        // A day still to come has nobody to chase yet
        if (item.group === "mark" && key > todayKey) item.label = "";
        // Narrow columns: "EXT:" goes on its own line
        if (item.label.includes("EXT:")) {
          item.label = item.label.replace("EXT:", "");
          item.lines = [{ text: "External", tone: "quiet" }, ...item.lines];
        }
        return { key, dow: d.getDay(), num: d.getDate(), item };
      });
    const people = {};
    // The same split of each day that pay uses (halves on a split run)
    recs.flatMap(dayUnits).forEach((u) => {
      if (!u.staffId && !u.name) return;
      const key = `${u.role}:${u.staffId || u.name.trim().toLowerCase()}`;
      const p = (people[key] = people[key] || {
        key,
        role: u.role,
        name: cellName(u.staffId, u.name) || "?",
        days: 0,
        dates: new Set(),
      });
      p.days += u.days;
      p.dates.add(u.date);
    });
    return {
      days,
      total: recs.reduce((t, a) => t + (a.daysValue ?? 1), 0),
      toMark: days.filter((d) => d.item.group === "mark" && d.key <= todayKey)
        .length,
      people: Object.values(people).sort(
        (a, b) => a.role.localeCompare(b.role) || b.days - a.days,
      ),
    };
  };
  const markUsual = async (day, list) => {
    const ok = await showConfirm({
      title: `Mark ${list.length} route${list.length !== 1 ? "s" : ""} as usual?`,
      message: `${fmtDate(day)}: ran with ${list.length !== 1 ? "their" : "its"} regular driver and PA.`,
      type: "info",
      confirmLabel: "Mark as usual",
    });
    if (ok) bulkFillDay(day, list);
  };

  // Open cell editor
  const openCell = (date, route) => {
    const existing = getAtt(date, route.id);
    // Nothing new before a route starts or after it ends — a day already
    // marked there can still be opened to fix it
    if (
      !existing &&
      offRun(date, route) &&
      !attendance.some(
        (a) => a.routeId === route.id && a.date === dateKey(date),
      )
    ) {
      toast.info(offRunText(route));
      return;
    }
    const routePupils = pupils.filter(
      (p) => p.routeId === route.id && p.status === "active",
    );
    const primaryDriver = staff.find((s) => s.id === route.primaryDriverId);
    const primaryPA = staff.find((s) => s.id === route.primaryPAId);

    setForm({
      id: existing?.id || uid(),
      date: dateKey(date),
      routeId: route.id,
      routeNumber: route.number,
      routeName: route.name,
      status: existing?.status || "ran",
      daysValue: existing?.daysValue ?? 1,
      driverId: existing?.driverId || route.primaryDriverId || "",
      driverName: existing?.driverName || primaryDriver?.name || "",
      isCoverDriver: existing?.isCoverDriver || false,
      isSplitRun: existing ? existing.isSplitRun || false : !!route.splitStaff,
      isExternalDriver: existing?.isExternalDriver || false,
      externalDriverName: existing?.externalDriverName || "",
      isExternalPA: existing?.isExternalPA || false,
      externalPAName: existing?.externalPAName || "",
      amDriverId: existing?.amDriverId || route.primaryDriverId || "",
      amDriverName: existing?.amDriverName || primaryDriver?.name || "",
      pmDriverId: existing
        ? existing.pmDriverId || ""
        : splitFor(route).pmDriverId || "",
      pmDriverName: existing
        ? existing.pmDriverName || ""
        : splitFor(route).pmDriverName || "",
      isExternalAmDriver:
        existing?.isSplitRun &&
        !existing?.amDriverId &&
        !!existing?.amDriverName
          ? true
          : false,
      isExternalPmDriver:
        existing?.isSplitRun &&
        !existing?.pmDriverId &&
        !!existing?.pmDriverName
          ? true
          : false,
      isExternalAmPA:
        existing?.isSplitRun && !existing?.amPaId && !!existing?.amPaName
          ? true
          : false,
      isExternalPmPA:
        existing?.isSplitRun && !existing?.pmPaId && !!existing?.pmPaName
          ? true
          : false,
      amPaId: existing?.amPaId || route.primaryPAId || "",
      amPaName: existing?.amPaName || primaryPA?.name || "",
      pmPaId: existing ? existing.pmPaId || "" : splitFor(route).pmPaId || "",
      pmPaName: existing
        ? existing.pmPaName || ""
        : splitFor(route).pmPaName || "",
      // Pay recorded on the day, and whose pay each entry is
      payRates: existing?.payRates || {},
      _payWho: Object.fromEntries(
        Object.keys(existing?.payRates || {}).map((k) => [
          k,
          whoFor(existing, k),
        ]),
      ),

      paId: existing?.paId || route.primaryPAId || "",
      paName: existing?.paName || primaryPA?.name || "",
      isCoverPA: existing?.isCoverPA || false,
      childrenAttendance:
        existing?.childrenAttendance ||
        routePupils.map((p) => ({
          childId: p.id,
          name: `${p.firstName} ${p.lastName}`,
          attended: true,
          absenceReason: "",
        })),
      noRunReason: existing?.noRunReason || "",
      notes: existing?.notes || "",
      rateBand: existing?.rateBand || "",
      halfDay: existing?.halfDay || "",
      _routePupils: routePupils,
      _isNew: !existing,
      _route: route,
    });
    setEditing({ date: dateKey(date), routeId: route.id, route });
  };

  // Opened from a claim check ("Open day"): go to that month and open the day
  const location = useLocation();
  const nav = useNavigate();
  useEffect(() => {
    const want = location.state?.openDay;
    if (!want?.date) return;
    const route = routes.find((r) => r.id === want.routeId);
    const [y, m] = want.date.split("-").map(Number);
    setMonth(m - 1);
    setYear(y);
    localStorage.setItem("att_month", m - 1);
    localStorage.setItem("att_year", y);
    if (route) openCell(want.date, route);
    // clear it so a refresh doesn't reopen the day
    nav(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const closeCell = () => {
    setEditing(null);
    setForm(null);
    setHolToCalendar(true);
  };

  // A holiday reason on a day the calendar doesn't have for this route
  const holidayNotInCalendar = (f) =>
    !!f &&
    f.status === "no_run" &&
    HOLIDAY_NO_RUN.includes(f.noRunReason) &&
    !holidays.some(
      (h) =>
        h.date === f.date && (h.allRoutes || h.routeIds?.includes(f.routeId)),
    );

  const saveCell = async () => {
    if (!form) return;
    const record = {
      id: form.id,
      month,
      year,
      date: form.date,
      routeId: form.routeId,
      routeNumber: form.routeNumber,
      status: form.status,
      daysValue:
        form.status === "no_run" ? 0 : form.status === "half_day" ? 0.5 : 1,
      driverId: form.isSplitRun
        ? form.amDriverId || ""
        : form.isExternalDriver
          ? ""
          : form.driverId,
      driverName: form.isSplitRun
        ? form.amDriverName || ""
        : form.isExternalDriver
          ? form.externalDriverName
          : form.driverName,
      isCoverDriver: form.isSplitRun
        ? false
        : form.isExternalDriver
          ? true
          : form.isCoverDriver,
      isSplitRun: form.isSplitRun || false,
      isExternalDriver: form.isExternalDriver || false,
      externalDriverName: form.externalDriverName || "",
      isExternalPA: form.isExternalPA || false,
      externalPAName: form.externalPAName || "",
      amDriverId: form.isSplitRun ? form.amDriverId || null : null,
      amDriverName: form.isSplitRun ? form.amDriverName || null : null,
      pmDriverId: form.isSplitRun ? form.pmDriverId || null : null,
      pmDriverName: form.isSplitRun ? form.pmDriverName || null : null,
      amPaId: form.isSplitRun ? form.amPaId || null : null,
      amPaName: form.isSplitRun ? form.amPaName || null : null,
      pmPaId: form.isSplitRun ? form.pmPaId || null : null,
      pmPaName: form.isSplitRun ? form.pmPaName || null : null,
      paId: form.paId,
      paName: form.paName,
      isCoverPA: form.isCoverPA,
      childrenAttendance: form.childrenAttendance,
      noRunReason:
        form.noRunReason === "other" && noRunOtherText
          ? `other: ${noRunOtherText}`
          : form.noRunReason,
      // Pay for covers / external staff on this day (blank = suggested)
      payRates: Object.fromEntries(
        payItems(form)
          .map((it) => [
            it.key,
            numOrNull(payValue(form, it)) ?? it.suggested,
            it,
          ])
          // A regular back on their usual rate needs no price of their own
          .filter(([, price, it]) => !it.regular || price !== it.suggested)
          .map(([key, price]) => [key, price]),
      ),
      notes: form.notes,
      rateBand: form.status === "no_run" ? "" : form.rateBand || "",
      halfDay: form.status === "half_day" ? form.halfDay || "" : "",
      createdAt: Date.now(),
    };
    const key = `${record.date}_${record.routeId}`;
    const existing = Object.values(attIndex).find(
      (a) => a.date === record.date && a.routeId === record.routeId,
    );
    const updated = existing
      ? attendance.map((a) =>
          a.date === record.date && a.routeId === record.routeId ? record : a,
        )
      : [...attendance, record];
    const addHoliday = holToCalendar && holidayNotInCalendar(form);
    setAttendance(updated);
    // A weekday band whose day didn't run moves — say where to
    const r = routes.find((x) => x.id === record.routeId);
    if (record.status === "no_run" && weekdayBands(r).length) {
      const moved = withBandDays(
        r,
        updated.filter(
          (a) =>
            a.routeId === r.id &&
            Math.abs(new Date(a.date) - new Date(record.date)) < 7 * 864e5,
        ),
      ).find((a) => a._moved === record.date);
      if (moved)
        toast.info(
          `${bandName(r, moved._band)} rate moves to ${dayLabel(moved.date)} this week`,
          {
            description:
              "Change it on that day if the child travelled another day.",
          },
        );
    }
    if (addHoliday)
      await addToCalendar([
        {
          date: record.date,
          routeId: record.routeId,
          reason: record.noRunReason,
        },
      ]);
    closeCell();
  };

  const delCell = async () => {
    if (!form) return;
    const confirmed = await showConfirm({
      title: "Clear this attendance record?",
      message: "This will remove the record for this route on this day.",
      type: "danger",
      confirmLabel: "Clear record",
    });
    if (confirmed) {
      const toDelete = attendance.find(
        (a) => a.date === form.date && a.routeId === form.routeId,
      );
      setAttendance(
        attendance.filter(
          (a) => !(a.date === form.date && a.routeId === form.routeId),
        ),
      );
      if (toDelete) await deleteAttendanceRecords([toDelete.id]);
      closeCell();
    }
  };

  const bulkFillDay = (date, list = shownRoutes) => {
    const dateStr = dateKey(date);
    const newRecords = [];
    // Only the routes on screen — a filtered-out route isn't touched
    list.forEach((r) => {
      if (getAtt(date, r.id)) return;
      if (isHoliday(date, r.id)) return;
      if (isNonOperational(date, r.id)) return;
      const primaryDriver = staff.find((s) => s.id === r.primaryDriverId);
      const primaryPA = staff.find((s) => s.id === r.primaryPAId);
      const routePupils = pupils.filter(
        (p) => p.routeId === r.id && p.status === "active",
      );
      newRecords.push({
        id: uid(),
        month,
        year,
        date: dateStr,
        routeId: r.id,
        routeNumber: r.number,
        status: "ran",
        daysValue: 1,
        driverId: r.primaryDriverId || "",
        driverName: primaryDriver?.name || "",
        isCoverDriver: false,
        amDriverId: null,
        amDriverName: null,
        pmDriverId: null,
        pmDriverName: null,
        paId: r.primaryPAId || "",
        paName: primaryPA?.name || "",
        isCoverPA: false,
        childrenAttendance: routePupils.map((p) => ({
          childId: p.id,
          name: `${p.firstName} ${p.lastName}`,
          attended: true,
          absenceReason: "",
        })),
        noRunReason: "",
        notes: "",
        createdAt: Date.now(),
        ...splitFor(r),
      });
    });
    if (newRecords.length > 0) setAttendance([...attendance, ...newRecords]);
  };

  // ── Generate from schedule ────────────────────────────────────────────────
  const generateFromSchedule = async () => {
    const newRecords = [];
    const holidayRecords = [];
    const skipped = [];

    workingDays.forEach((date) => {
      activeRoutes.forEach((r) => {
        if (getAtt(date, r.id)) {
          skipped.push(1);
          return;
        }
        if (isNonOperational(date, r.id)) return;
        const primaryDriver = staff.find((s) => s.id === r.primaryDriverId);
        const primaryPA = staff.find((s) => s.id === r.primaryPAId);
        const routePupils = pupils.filter(
          (p) => p.routeId === r.id && p.status === "active",
        );
        const dateStr = dateKey(date);
        if (isHoliday(date, r.id)) {
          const holType =
            holidays.find(
              (h) =>
                h.date === dateStr &&
                (h.allRoutes || h.routeIds?.includes(r.id)),
            )?.type || "school_holiday";
          const noRunReason =
            holType === "bank_holiday"
              ? "bank_holiday"
              : holType === "inset_day"
                ? "inset_day"
                : "school_holiday";
          holidayRecords.push({
            id: uid(),
            month,
            year,
            date: dateStr,
            routeId: r.id,
            routeNumber: r.number,
            status: "no_run",
            daysValue: 0,
            driverId: "",
            driverName: "",
            isCoverDriver: false,
            isSplitRun: false,
            isExternalDriver: false,
            externalDriverName: "",
            isExternalPA: false,
            externalPAName: "",
            amDriverId: null,
            amDriverName: null,
            pmDriverId: null,
            pmDriverName: null,
            amPaId: null,
            amPaName: null,
            pmPaId: null,
            pmPaName: null,
            paId: "",
            paName: "",
            isCoverPA: false,
            childrenAttendance: [],
            noRunReason,
            notes: "",
            createdAt: Date.now(),
          });
          return;
        }
        newRecords.push({
          id: uid(),
          month,
          year,
          date: dateStr,
          routeId: r.id,
          routeNumber: r.number,
          status: "ran",
          daysValue: 1,
          driverId: r.primaryDriverId || "",
          driverName: primaryDriver?.name || "",
          isCoverDriver: false,
          isSplitRun: false,
          isExternalDriver: false,
          externalDriverName: "",
          isExternalPA: false,
          externalPAName: "",
          amDriverId: null,
          amDriverName: null,
          pmDriverId: null,
          pmDriverName: null,
          amPaId: null,
          amPaName: null,
          pmPaId: null,
          pmPaName: null,
          paId: r.primaryPAId || "",
          paName: primaryPA?.name || "",
          isCoverPA: false,
          childrenAttendance: routePupils.map((p) => ({
            childId: p.id,
            name: `${p.firstName} ${p.lastName}`,
            attended: true,
            absenceReason: "",
          })),
          noRunReason: "",
          notes: "",
          createdAt: Date.now(),
          ...splitFor(r),
        });
      });
    });

    const total = newRecords.length + holidayRecords.length;
    if (total === 0 && skipped.length > 0) {
      toast.info("All days already recorded for this month.");
      return;
    }
    if (total === 0) {
      toast.info("No days to generate.");
      return;
    }

    const confirmed = await showConfirm({
      title: `Generate ${MONTHS[month]} ${year} schedule?`,
      message: [
        `${newRecords.length} operational day${newRecords.length !== 1 ? "s" : ""} → ran with primary drivers.`,
        holidayRecords.length > 0
          ? `${holidayRecords.length} holiday/no-run day${holidayRecords.length !== 1 ? "s" : ""} → auto-detected from calendar.`
          : "",
        skipped.length > 0
          ? `${skipped.length} already recorded day${skipped.length !== 1 ? "s" : ""} → skipped.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      type: "info",
      confirmLabel: "Generate schedule",
    });

    if (confirmed) {
      setAttendance([...attendance, ...newRecords, ...holidayRecords]);
      toast.success(
        `Schedule generated — ${newRecords.length} run day${newRecords.length !== 1 ? "s" : ""} + ${holidayRecords.length} holiday day${holidayRecords.length !== 1 ? "s" : ""}.`,
      );
    }
  };

  // ── Copy from previous month ──────────────────────────────────────────────
  const copyFromPreviousMonth = async () => {
    const prevMonth = month === 0 ? 11 : month - 1;
    const prevYear = month === 0 ? year - 1 : year;
    const prevRecords = attendance.filter(
      (a) => a.month === prevMonth && a.year === prevYear,
    );
    if (prevRecords.length === 0) {
      toast.error(
        `No attendance records found for ${MONTHS[prevMonth]} ${prevYear}.`,
      );
      return;
    }

    const newRecords = [];
    const skipped = [];

    prevRecords.forEach((prev) => {
      const prevDate = new Date(prev.date.replace(/-/g, "/"));
      const prevDow = prevDate.getDay();

      // Build ordered list of same-DOW dates in prev month
      const prevMonthSameDow = [];
      const pCur = new Date(prevYear, prevMonth, 1);
      while (pCur.getMonth() === prevMonth) {
        if (pCur.getDay() === prevDow)
          prevMonthSameDow.push(
            `${pCur.getFullYear()}-${String(pCur.getMonth() + 1).padStart(2, "0")}-${String(pCur.getDate()).padStart(2, "0")}`,
          );
        pCur.setDate(pCur.getDate() + 1);
      }
      const prevIdx = prevMonthSameDow.indexOf(prev.date);
      if (prevIdx === -1) return;

      // Find equivalent date in current month
      const sameDowDays = workingDays.filter((d) => d.getDay() === prevDow);
      const targetDay = sameDowDays[prevIdx];
      if (!targetDay) return;

      const targetDateStr = dateKey(targetDay);

      if (getAtt(targetDay, prev.routeId)) {
        skipped.push(targetDateStr);
        return;
      }
      if (isNonOperational(targetDay, prev.routeId)) return;

      const routePupils = pupils.filter(
        (p) => p.routeId === prev.routeId && p.status === "active",
      );

      newRecords.push({
        ...prev,
        id: uid(),
        month,
        year,
        date: targetDateStr,
        childrenAttendance:
          routePupils.length > 0
            ? routePupils.map((p) => ({
                childId: p.id,
                name: `${p.firstName} ${p.lastName}`,
                attended: true,
                absenceReason: "",
              }))
            : prev.childrenAttendance,
        createdAt: Date.now(),
      });
    });

    if (newRecords.length === 0) {
      toast.info(
        "Nothing to copy — all days already recorded or no matching dates.",
      );
      return;
    }

    const confirmed = await showConfirm({
      title: `Copy from ${MONTHS[prevMonth]} ${prevYear}?`,
      message: [
        `${newRecords.length} record${newRecords.length !== 1 ? "s" : ""} will be copied into ${MONTHS[month]} ${year}.`,
        skipped.length > 0
          ? `${skipped.length} day${skipped.length !== 1 ? "s" : ""} already recorded will be skipped.`
          : "",
        "Driver assignments, cover records and no-run reasons all copied.",
      ]
        .filter(Boolean)
        .join(" "),
      type: "info",
      confirmLabel: "Copy records",
    });

    if (confirmed) {
      setAttendance([...attendance, ...newRecords]);
      toast.success(
        `${newRecords.length} record${newRecords.length !== 1 ? "s" : ""} copied from ${MONTHS[prevMonth]} ${prevYear}.`,
      );
    }
  };

  // ── Bulk assign ──
  // Driver choice: a staff id, "__keep" (each day's driver; the regular on an
  // empty day) or "__split" (the route's regular AM/PM staff).
  // PA choice: a staff id, "__keep", "__regular" or "__none".
  const bulkCanPick = (d, route) =>
    !isHoliday(d, route.id) && !isNonOperational(d, route.id);
  const bulkDays = (route) =>
    route
      ? getAllDays(month, year)
          .filter((d) => bulkCanPick(d, route))
          .map((d) => dateKey(d))
      : [];
  const openBulkAssign = (route) => {
    setBulkRoute(route);
    setBulkDriverId(route.splitStaff ? "__split" : route.primaryDriverId || "");
    setBulkPaId("__keep");
    setBulkStatus("ran");
    setBulkReason("inset_day");
    setBulkHolToCal(true);
    // Only days with nothing recorded yet — covers, no-runs and half days
    // already marked are left alone unless ticked
    setBulkDates(bulkDays(route).filter((k) => !getAtt(k, route.id)));
    setShowBulkAssign(true);
  };

  const DRIVER_KEYS = [
    "driverId",
    "driverName",
    "isCoverDriver",
    "isSplitRun",
    "isExternalDriver",
    "externalDriverName",
    "amDriverId",
    "amDriverName",
    "pmDriverId",
    "pmDriverName",
    "amPaId",
    "amPaName",
    "pmPaId",
    "pmPaName",
  ];
  const PA_KEYS = [
    "paId",
    "paName",
    "isCoverPA",
    "isExternalPA",
    "externalPAName",
  ];
  const pickKeys = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

  /** The record a bulk assign would save for one day */
  const bulkRecord = (dateStr, existing) => {
    const r = bulkRoute;
    const nm = (id) => staff.find((s) => s.id === id)?.name || "";
    const noSplit = {
      isSplitRun: false,
      amDriverId: null,
      amDriverName: null,
      pmDriverId: null,
      pmDriverName: null,
      amPaId: null,
      amPaName: null,
      pmPaId: null,
      pmPaName: null,
    };
    const oneDriver = (id) => ({
      driverId: id || "",
      driverName: nm(id),
      isCoverDriver: !!id && id !== r.primaryDriverId,
      isExternalDriver: false,
      externalDriverName: "",
      ...noSplit,
    });
    const regularDriver = () =>
      r.splitStaff
        ? {
            ...oneDriver(r.primaryDriverId),
            isCoverDriver: false,
            ...splitFor(r),
          }
        : oneDriver(r.primaryDriverId);
    const dChoice = bulkStatus === "no_run" ? "__keep" : bulkDriverId;
    const drv =
      dChoice === "__keep"
        ? existing
          ? pickKeys(existing, DRIVER_KEYS)
          : regularDriver()
        : dChoice === "__split"
          ? regularDriver()
          : oneDriver(dChoice);

    // PA — left as it is when the driver side is the regular AM/PM staff
    const pChoice =
      bulkStatus === "no_run" || dChoice === "__split" ? "__keep" : bulkPaId;
    const regPA = {
      paId: r.primaryPAId || "",
      paName: nm(r.primaryPAId),
      isCoverPA: false,
      isExternalPA: false,
      externalPAName: "",
    };
    let pa;
    if (pChoice === "__keep")
      pa = existing ? pickKeys(existing, PA_KEYS) : regPA;
    else if (pChoice === "__regular") pa = regPA;
    else if (pChoice === "__none")
      pa = { ...regPA, paId: "", paName: "", isCoverPA: false };
    else
      pa = {
        ...regPA,
        paId: pChoice,
        paName: nm(pChoice),
        isCoverPA: pChoice !== r.primaryPAId,
      };
    // A split day keeps its AM/PM PA in its own fields
    if (drv.isSplitRun && pChoice !== "__keep") {
      const reg = splitFor(r);
      const one = pChoice === "__regular" ? null : pa.paId || null;
      drv.amPaId = pChoice === "__regular" ? reg.amPaId : one;
      drv.amPaName = pChoice === "__regular" ? reg.amPaName : pa.paName || null;
      drv.pmPaId = pChoice === "__regular" ? reg.pmPaId : one;
      drv.pmPaName = pChoice === "__regular" ? reg.pmPaName : pa.paName || null;
    }

    const routePupils = pupils.filter(
      (p) => p.routeId === r.id && p.status === "active",
    );
    const rec = {
      ...(existing || {}),
      id: existing?.id || uid(),
      month,
      year,
      date: dateStr,
      routeId: r.id,
      routeNumber: r.number,
      status: bulkStatus,
      daysValue:
        bulkStatus === "no_run" ? 0 : bulkStatus === "half_day" ? 0.5 : 1,
      ...drv,
      ...pa,
      childrenAttendance:
        existing?.childrenAttendance ||
        routePupils.map((p) => ({
          childId: p.id,
          name: `${p.firstName} ${p.lastName}`,
          attended: true,
          absenceReason: "",
        })),
      noRunReason: bulkStatus === "no_run" ? bulkReason : "",
      notes: existing?.notes || "",
      rateBand: bulkStatus === "no_run" ? "" : existing?.rateBand || "",
      createdAt: existing?.createdAt || Date.now(),
    };
    // Pay for covers: the day's own price stays while it's the same person,
    // otherwise their last price on this rate, else the route rate. A
    // regular's one-off price for the day stays too.
    const oneOff =
      existing && existing.status === rec.status && rec.status !== "no_run"
        ? payPeople(r, rec, true).filter(
            ([key, , who]) =>
              whoFor(existing, key) === who &&
              numOrNull(existing.payRates?.[key]) != null,
          )
        : [];
    rec.payRates = Object.fromEntries([
      ...oneOff.map(([key]) => [key, Number(existing.payRates[key])]),
      ...payItems(rec).map((it) => [
        it.key,
        existing &&
        whoFor(existing, it.key) === it.who &&
        numOrNull(existing.payRates?.[it.key]) != null
          ? Number(existing.payRates[it.key])
          : it.suggested,
      ]),
    ]);
    return rec;
  };

  // What a day looks like, for comparing before and after
  const bulkSig = (a) =>
    JSON.stringify([
      a.status,
      a.status === "no_run" ? a.noRunReason || "" : "",
      a.isSplitRun
        ? [a.amDriverId, a.pmDriverId, a.amPaId, a.pmPaId]
        : a.isExternalDriver
          ? `x:${a.externalDriverName}`
          : a.driverId || "",
      a.isExternalPA ? `x:${a.externalPAName}` : a.paId || "",
      Object.entries(a.payRates || {})
        .filter(([, v]) => numOrNull(v) != null)
        .map(([k, v]) => [k, Number(v)])
        .sort(),
    ]);
  const bulkLabel = (a) => {
    if (!a) return "empty";
    if (a.status === "no_run")
      return (
        {
          inset_day: "INSET",
          bank_holiday: "Bank hol",
          school_holiday: "School hol",
        }[a.noRunReason] || "No run"
      );
    const who = a.isSplitRun
      ? `${cellName(a.amDriverId, a.amDriverName) || "?"}/${
          cellName(a.pmDriverId, a.pmDriverName) ||
          cellName(a.amDriverId, a.amDriverName) ||
          "?"
        }`
      : a.isExternalDriver
        ? a.externalDriverName?.split(" ")[0] || "Ext"
        : cellName(a.driverId, a.driverName) || "?";
    return a.status === "half_day" ? `½ ${who}` : who;
  };
  const bulkPrice = (a) => {
    const v = numOrNull(a?.payRates?.driver ?? a?.payRates?.amDriver);
    return v != null ? `£${v % 1 ? v.toFixed(2) : v}` : "";
  };
  const bulkPlan = () =>
    [...bulkDates].sort().map((d) => {
      const existing = getAtt(d, bulkRoute.id);
      if (bulkStatus === "clear")
        return { date: d, existing, kind: existing ? "clear" : "same" };
      const rec = bulkRecord(d, existing);
      const kind = !existing
        ? "new"
        : bulkSig(existing) === bulkSig(rec)
          ? "same"
          : "change";
      return { date: d, existing, rec, kind };
    });

  // The window is held as it was while saving — otherwise the days show
  // their new look for a moment before it closes
  const applyBulkAssign = async () => {
    if (!bulkRoute || bulkDates.length === 0 || bulkFrozen) return;
    if (bulkStatus !== "clear" && bulkStatus !== "no_run" && !bulkDriverId)
      return;
    const plan = bulkPlan();
    setBulkFrozen(plan);
    try {
      await saveBulkAssign(plan);
    } finally {
      setBulkFrozen(null);
    }
  };
  const saveBulkAssign = async (plan) => {
    if (bulkStatus === "clear") {
      const toClear = plan.filter((p) => p.kind === "clear");
      if (toClear.length === 0) {
        setShowBulkAssign(false);
        return;
      }
      const ok = await showConfirm({
        title: `Clear ${toClear.length} day${toClear.length !== 1 ? "s" : ""}?`,
        message: `This removes what's recorded for Route ${bulkRoute.number} on the selected days.`,
        type: "danger",
        confirmLabel: "Clear records",
      });
      if (!ok) return;
      const ids = toClear.map((p) => p.existing.id);
      const saved = await setAttendance(
        attendance.filter((a) => !ids.includes(a.id)),
      );
      if (!saved) return; // save failed — keep the form open (P0-11f)
      await deleteAttendanceRecords(ids);
      setShowBulkAssign(false);
      return;
    }

    const changed = plan.filter((p) => p.kind !== "same");
    const byId = new Map(changed.map((p) => [p.rec.id, p.rec]));
    const updated = [
      ...attendance.map((a) => byId.get(a.id) || a),
      ...changed.filter((p) => !p.existing).map((p) => p.rec),
    ];
    if (changed.length > 0) {
      const saved = await setAttendance(updated);
      if (!saved) return; // save failed — keep the form open (P0-11f)
    }
    // Holiday reasons go into the Holiday Calendar, as on the day form
    if (
      bulkStatus === "no_run" &&
      bulkHolToCal &&
      HOLIDAY_NO_RUN.includes(bulkReason)
    ) {
      const missing = plan.filter(
        (p) =>
          !holidays.some(
            (h) =>
              h.date === p.date &&
              (h.allRoutes || h.routeIds?.includes(bulkRoute.id)),
          ),
      );
      if (missing.length > 0)
        await addToCalendar(
          missing.map((p) => ({
            date: p.date,
            routeId: bulkRoute.id,
            reason: bulkReason,
          })),
        );
    }
    if (changed.length > 0)
      toast.success(
        `Route ${bulkRoute.number}: ${changed.length} day${changed.length !== 1 ? "s" : ""} updated.`,
      );
    setShowBulkAssign(false);
  };

  // A copied day's pay prices go with it only where they still fit: the same
  // route, and the same rate in force on the new day (not across a rate band
  // or onto another route) — otherwise the route rate applies there
  const pastedPay = (src, route, date) => {
    if (!src.payRates || src.routeId !== route.id) return null;
    // A regular's one-off price is for that day only
    const covers = payPeople(route, src).map(([key]) => key);
    const keep = Object.fromEntries(
      Object.entries(src.payRates).filter(([k]) => {
        const role = /pa/i.test(k) ? "pa" : "driver";
        return (
          covers.includes(k) &&
          rateOn(route, src.date, role) === rateOn(route, date, role)
        );
      }),
    );
    return Object.keys(keep).length ? keep : null;
  };

  const pasteRecord = (date, route, sourceAtt) => {
    if (!sourceAtt) return;
    const primaryDriver = staff.find((s) => s.id === route.primaryDriverId);
    const primaryPA = staff.find((s) => s.id === route.primaryPAId);
    const routePupils = pupils.filter(
      (p) => p.routeId === route.id && p.status === "active",
    );
    const existing = getAtt(date, route.id);
    const record = {
      id: existing?.id || uid(),
      month,
      year,
      date: dateKey(date),
      routeId: route.id,
      routeNumber: route.number,
      status: sourceAtt.status,
      daysValue: sourceAtt.daysValue ?? 1,
      driverId: sourceAtt.driverId,
      driverName: sourceAtt.driverName,
      isCoverDriver: sourceAtt.isCoverDriver,
      isSplitRun: sourceAtt.isSplitRun,
      amDriverId: sourceAtt.amDriverId,
      amDriverName: sourceAtt.amDriverName,
      pmDriverId: sourceAtt.pmDriverId,
      pmDriverName: sourceAtt.pmDriverName,
      amPaId: sourceAtt.amPaId,
      amPaName: sourceAtt.amPaName,
      pmPaId: sourceAtt.pmPaId,
      pmPaName: sourceAtt.pmPaName,
      isExternalDriver: sourceAtt.isExternalDriver,
      externalDriverName: sourceAtt.externalDriverName,
      isExternalPA: sourceAtt.isExternalPA,
      externalPAName: sourceAtt.externalPAName,
      paId: sourceAtt.paId,
      paName: sourceAtt.paName,
      isCoverPA: sourceAtt.isCoverPA,
      noRunReason: sourceAtt.noRunReason,
      // A note is about its own day, so it isn't copied
      notes: existing?.notes || "",
      payRates: pastedPay(sourceAtt, route, dateKey(date)),
      childrenAttendance:
        existing?.childrenAttendance ||
        routePupils.map((p) => ({
          childId: p.id,
          name: `${p.firstName} ${p.lastName}`,
          attended: true,
          absenceReason: "",
        })),
      createdAt: existing?.createdAt || Date.now(),
    };
    const updated = existing
      ? attendance.map((a) => (a.id === existing.id ? record : a))
      : [...attendance, record];
    setAttendance(updated);
  };

  const generateAllocations = async () => {
    const monthAtt = attendance.filter(
      (a) => a.month === month && a.year === year && a.status !== "no_run",
    );

    if (monthAtt.length === 0) {
      toast.error(
        "No attendance records found for this month. Fill in the attendance register first.",
      );
      return;
    }

    const withDriver = monthAtt.filter((a) => a.driverId && a.driverId !== "");
    if (withDriver.length === 0) {
      toast.error(
        `Found ${monthAtt.length} attendance records but none have a driver assigned. Set a Primary Driver on your routes then re-run Fill month.`,
      );
      return;
    }

    // One allocation per route that ran; routes that already have one are
    // kept up to date by the "out of date" bar instead (lib/allocationCalc)
    const newAllocations = [];
    const skipped = [];
    [...new Set(monthAtt.map((a) => a.routeId))].forEach((routeId) => {
      const route = routes.find((r) => r.id === routeId);
      if (!route) return;
      if (
        allocations.some(
          (a) => a.routeId === routeId && a.month === month && a.year === year,
        )
      ) {
        skipped.push(route.number);
        return;
      }
      const calc = calcAllocation({
        route,
        records: routeMonthRecords(attendance, route, month, year),
        staff,
        month,
        year,
      });
      if (calc)
        newAllocations.push({ id: uid(), ...calc, createdAt: Date.now() });
    });

    if (newAllocations.length === 0) {
      toast.info(
        skipped.length > 0
          ? `All routes already have allocations for ${MONTHS[month]} ${year}.${stale.length ? " Some are out of date — see the bar at the top." : ""}`
          : "Nothing to generate.",
      );
      return;
    }

    const skipMsg =
      skipped.length > 0
        ? `${skipped.length} route${skipped.length !== 1 ? "s" : ""} with existing allocations will be skipped.`
        : "";

    const confirmed = await showConfirm({
      title: `Generate ${newAllocations.length} allocation${newAllocations.length !== 1 ? "s" : ""}?`,
      message: [skipMsg, "Review and adjust rates in Allocations afterwards."]
        .filter(Boolean)
        .join(" "),
      type: "info",
      confirmLabel: "Generate",
    });
    if (confirmed) {
      setAllocations([...allocations, ...newAllocations]);
      toast.success(
        `${newAllocations.length} allocation${newAllocations.length !== 1 ? "s" : ""} generated. Go to Allocations to review rates.`,
      );
    }
  };

  // ── Allocations out of date with attendance ─────────────────────────────
  // When the register changes after allocations were made (a missed day, a
  // different driver), the bar at the top shows what changed and updates
  // with one tap. Nothing changes until you tap; your rates, extras and
  // notes are kept.
  const stale = useMemo(
    () =>
      allocations
        .filter((a) => a.month === month && a.year === year)
        .map((a) => {
          const route = routes.find((r) => r.id === a.routeId);
          if (!route) return null;
          const calc = calcAllocation({
            route,
            records: routeMonthRecords(attendance, route, month, year),
            staff,
            month,
            year,
          });
          const drift = allocationDrift(a, calc);
          if (!drift.length) return null;
          const updated = calc ? updateAllocation(a, calc) : null;
          const diff = updated
            ? Math.round(
                (getAllocTotalCost(updated) - getAllocTotalCost(a)) * 100,
              ) / 100
            : null;
          const warnings = [];
          const inv = calc
            ? invoices.find(
                (i) =>
                  !i.isRevised &&
                  i.type !== "credit_note" &&
                  cleanNum(i.routeNumber) === cleanNum(route.number) &&
                  i.month === month &&
                  i.year === year,
              )
            : null;
          if (
            inv &&
            Number(inv.daysWorked) &&
            Number(inv.daysWorked) !== calc.totalDays
          )
            warnings.push(
              `${clientLabelOf(billingRecipients)} invoice #${inv.invoiceNumber} says ${inv.daysWorked} days — attendance now has ${calc.totalDays}. Revise it on Invoices.`,
            );
          drift
            .filter((d) => d.staffId)
            .forEach((d) => {
              const sub = submissions.find(
                (x) =>
                  x.staffId === d.staffId &&
                  x.month === month &&
                  x.year === year &&
                  ["submitted", "approved"].includes(x.status),
              );
              if (sub)
                warnings.push(
                  `${sub.staffName} already submitted ${fmt(sub.invoiceAmount)} — their amount changes.`,
                );
            });
          return { route, alloc: a, updated, drift, diff, warnings };
        })
        .filter(Boolean),
    [
      allocations,
      attendance,
      routes,
      staff,
      invoices,
      submissions,
      month,
      year,
    ],
  );
  // ── Register vs Holiday Calendar (B-25) ─────────────────────────────────
  // The Holiday Calendar decides which days are holidays. Two ways the
  // register can disagree: a holiday added after the day was marked as run,
  // or a holiday deleted after the day was marked "no run (holiday)".
  const holidayFor = (dateStr, routeId) =>
    holidays.find(
      (h) =>
        h.date === dateStr && (h.allRoutes || h.routeIds?.includes(routeId)),
    );
  const routesWithAlloc = (recs) =>
    [...new Set(recs.map((a) => a.routeId))].filter((rid) =>
      allocations.some(
        (x) => x.routeId === rid && x.month === month && x.year === year,
      ),
    ).length;
  const dayList = (recs, withLabel) =>
    [...new Set(recs.map((a) => a.date))]
      .sort()
      .map((d) => {
        const nums = recs
          .filter((a) => a.date === d)
          .map((a) =>
            cleanNum(routes.find((r) => r.id === a.routeId)?.number || "?"),
          );
        const day = new Date(d).toLocaleDateString("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
        });
        const label = withLabel
          ? ` (${getHolidayLabel(new Date(d)) || "holiday"})`
          : "";
        return `${day}${label}: Route ${nums.join(", ")}`;
      })
      .join(" · ");

  // 1. Recorded as run on a holiday → mark as holiday (no run), as Fill
  //    month would have
  const onHoliday = useMemo(
    () => holidayRuns(attendance, holidays, month, year),
    [attendance, holidays, month, year],
  );
  const holidayKey = onHoliday.map((a) => a.id).join("|");
  const [holidayHidden, setHolidayHidden] = useState("");
  const markHolidayNoRun = async () => {
    const withAlloc = routesWithAlloc(onHoliday);
    const yes = await showConfirm({
      title: `Mark ${onHoliday.length} day${onHoliday.length !== 1 ? "s" : ""} as holiday (no run)?`,
      message: `They'll show as no run for the holiday, the same as Fill month does.${withAlloc ? " The allocation will then be out of date — update it from the amber bar." : ""}`,
      type: "warning",
      confirmLabel: "Mark as holiday",
    });
    if (!yes) return;
    const ids = new Set(onHoliday.map((a) => a.id));
    setAttendance(
      attendance.map((a) => {
        if (!ids.has(a.id)) return a;
        const type = holidayFor(a.date, a.routeId)?.type;
        return {
          ...a,
          status: "no_run",
          daysValue: 0,
          driverId: "",
          driverName: "",
          isCoverDriver: false,
          isSplitRun: false,
          isExternalDriver: false,
          externalDriverName: "",
          isExternalPA: false,
          externalPAName: "",
          amDriverId: null,
          amDriverName: null,
          pmDriverId: null,
          pmDriverName: null,
          amPaId: null,
          amPaName: null,
          pmPaId: null,
          pmPaName: null,
          paId: "",
          paName: "",
          isCoverPA: false,
          childrenAttendance: [],
          noRunReason:
            type === "bank_holiday" || type === "inset_day"
              ? type
              : "school_holiday",
        };
      }),
    );
    toast.success(
      `${ids.size} day${ids.size !== 1 ? "s" : ""} marked as holiday.`,
    );
  };

  // 2. Marked "no run (holiday)" but the holiday is no longer in the calendar
  //    → mark as run with the route's regular driver and PA
  const lostHoliday = useMemo(
    () => lostHolidayDays(attendance, holidays, month, year),
    [attendance, holidays, month, year],
  );
  // Days marked before a route's first run day or after its last, by route
  const offRunDays = useMemo(() => {
    const byRoute = new Map();
    attendance
      .filter((a) => a.month === month && a.year === year)
      .forEach((a) => {
        const r = routes.find((x) => x.id === a.routeId);
        if (!r || routeRunsOn(r, a.date)) return;
        if (!byRoute.has(r.id)) byRoute.set(r.id, { route: r, recs: [] });
        byRoute.get(r.id).recs.push(a);
      });
    return [...byRoute.values()];
  }, [attendance, routes, month, year]);
  const offRunCount = offRunDays.reduce((s, x) => s + x.recs.length, 0);
  const clearOffRun = async () => {
    const ok = await showConfirm({
      title: `Clear ${offRunCount} day${offRunCount !== 1 ? "s" : ""}?`,
      message:
        "These days are outside the route's run days, so they're removed from the register. If the route really ran on them, change its first or last run day on Routes instead.",
      type: "danger",
      confirmLabel: "Clear them",
    });
    if (!ok) return;
    const ids = offRunDays.flatMap((x) => x.recs.map((a) => a.id));
    const saved = await setAttendance(
      attendance.filter((a) => !ids.includes(a.id)),
    );
    if (!saved) return;
    await deleteAttendanceRecords(ids);
    toast.success(`${ids.length} day${ids.length !== 1 ? "s" : ""} cleared.`);
  };
  // Puts route holidays into the Holiday Calendar for just those routes. A
  // date that already has an entry of the same type for other routes gets
  // these routes added to it.
  const addToCalendar = async (days) => {
    const list = [...holidays];
    days.forEach(({ date, routeId, reason }) => {
      const i = list.findIndex(
        (h) => h.date === date && !h.allRoutes && h.type === reason,
      );
      if (i >= 0) {
        if (!list[i].routeIds?.includes(routeId))
          list[i] = {
            ...list[i],
            routeIds: [...(list[i].routeIds || []), routeId],
          };
      } else {
        const [y, m] = date.split("-");
        list.push({
          id: uid(),
          date,
          label:
            NO_RUN_REASONS.find((r) => r.value === reason)?.label || "Holiday",
          type: reason,
          allRoutes: false,
          routeIds: [routeId],
          month: parseInt(m) - 1,
          year: parseInt(y),
          createdAt: Date.now(),
        });
      }
    });
    return setHolidays(list);
  };
  const addLostToCalendar = async () => {
    const saved = await addToCalendar(
      lostHoliday.map((a) => ({
        date: a.date,
        routeId: a.routeId,
        reason: a.noRunReason,
      })),
    );
    if (saved)
      toast.success(
        `${lostHoliday.length} day${lostHoliday.length !== 1 ? "s" : ""} added to the Holiday Calendar for ${lostHoliday.length !== 1 ? "those routes" : "that route"}.`,
      );
  };
  const markLostAsRun = async () => {
    const withAlloc = routesWithAlloc(lostHoliday);
    const yes = await showConfirm({
      title: `Mark ${lostHoliday.length} day${lostHoliday.length !== 1 ? "s" : ""} as run?`,
      message: `Each route's regular driver and PA are filled in, the same as Fill month does — change any that were different.${withAlloc ? " The allocation will then be out of date — update it from the amber bar." : ""}`,
      type: "info",
      confirmLabel: "Mark as run",
    });
    if (!yes) return;
    const ids = new Set(lostHoliday.map((a) => a.id));
    setAttendance(
      attendance.map((a) => {
        if (!ids.has(a.id)) return a;
        const r = routes.find((x) => x.id === a.routeId) || {};
        const driver = staff.find((x) => x.id === r.primaryDriverId);
        const pa = staff.find((x) => x.id === r.primaryPAId);
        return {
          ...a,
          status: "ran",
          daysValue: 1,
          driverId: r.primaryDriverId || "",
          driverName: driver?.name || "",
          paId: r.primaryPAId || "",
          paName: pa?.name || "",
          childrenAttendance: pupils
            .filter((p) => p.routeId === r.id && p.status === "active")
            .map((p) => ({
              childId: p.id,
              name: `${p.firstName} ${p.lastName}`,
              attended: true,
              absenceReason: "",
            })),
          noRunReason: "",
          ...splitFor(r),
        };
      }),
    );
    toast.success(`${ids.size} day${ids.size !== 1 ? "s" : ""} marked as run.`);
  };

  // "Not now" hides the bar until the register changes again
  const staleKey = stale
    .map((x) => `${x.alloc.id}:${x.drift.map((d) => d.to).join(",")}`)
    .join("|");
  const [staleHidden, setStaleHidden] = useState("");
  const personName = (d) =>
    d.name || staff.find((x) => x.id === d.staffId)?.name || "Driver";

  const applyStale = async (items) => {
    const byId = new Map(
      items.filter((x) => x.updated).map((x) => [x.alloc.id, x.updated]),
    );
    if (!byId.size) return;
    const ok = await setAllocations(
      allocations.map((a) => byId.get(a.id) || a),
      {
        action: "update",
        label: `Allocations updated from attendance — ${items.map((x) => x.route.number).join(", ")} (${MONTHS[month]} ${year})`,
      },
    );
    if (ok !== false)
      toast.success(
        `${byId.size} allocation${byId.size !== 1 ? "s" : ""} updated from attendance.`,
      );
  };

  // ── Month totals ──────────────────────────────────────────────────────────
  const routeTotals = useMemo(() => {
    const totals = {};
    activeRoutes.forEach((r) => {
      const opDays = r.operationalDays || [1, 2, 3, 4, 5];
      const records = attendance.filter((a) => {
        if (a.routeId !== r.id) return false;
        if (a.month !== month || a.year !== year) return false;
        if (a.status === "no_run") return false;
        // Exclude records that fall on non-operational days
        const dow = new Date(a.date).getDay();
        if (!opDays.includes(dow)) return false;
        // …and days outside the route's first/last run day
        if (!routeRunsOn(r, a.date)) return false;
        return true;
      });
      totals[r.id] = records.reduce((s, a) => s + (a.daysValue ?? 1), 0);
    });
    return totals;
  }, [attendance, month, year, activeRoutes]);

  // ── Driver totals ──────────────────────────────────────────────────────────
  const driverTotals = useMemo(() => {
    // { driverId: { name, total, routes: { routeNumber: days } } }
    const totals = {};
    const monthAtt = attendance.filter((a) => {
      if (a.month !== month || a.year !== year) return false;
      if (a.status === "no_run") return false;
      // Exclude records on non-operational days for that route
      const route = activeRoutes.find((r) => r.id === a.routeId);
      if (route) {
        const opDays = route.operationalDays || [1, 2, 3, 4, 5];
        const dow = new Date(a.date).getDay();
        if (!opDays.includes(dow)) return false;
      }
      // Not outside the route's first/last run day
      if (
        !routeRunsOn(
          routes.find((r) => r.id === a.routeId),
          a.date,
        )
      )
        return false;
      return true;
    });

    const addDays = (driverId, driverName, routeNumber, days) => {
      if (!driverId && !driverName) return;
      const key = driverId || driverName;
      if (!totals[key])
        totals[key] = {
          name: driverName || driverId,
          total: 0,
          routes: {},
          isExternal: !driverId,
        };
      if (!totals[key].routes[routeNumber]) totals[key].routes[routeNumber] = 0;
      totals[key].routes[routeNumber] += days;
      totals[key].total += days;
    };

    monthAtt.forEach((a) => {
      const daysVal = a.daysValue ?? 1;
      if (a.isSplitRun) {
        // AM driver gets 0.5
        if (a.amDriverId || a.amDriverName) {
          addDays(a.amDriverId, a.amDriverName, a.routeNumber, 0.5);
        }
        // PM driver gets 0.5 — left empty, the AM driver did both halves
        if (a.pmDriverId || a.pmDriverName) {
          addDays(a.pmDriverId, a.pmDriverName, a.routeNumber, 0.5);
        } else {
          addDays(a.amDriverId, a.amDriverName, a.routeNumber, 0.5);
        }
      } else {
        addDays(a.driverId, a.driverName, a.routeNumber, daysVal);
      }
    });
    return totals;
  }, [attendance, month, year]);

  // ── PA totals ─────────────────────────────────────────────────────────────
  const paTotals = useMemo(() => {
    const totals = {};
    const monthAtt = attendance.filter((a) => {
      if (a.month !== month || a.year !== year) return false;
      if (a.status === "no_run") return false;
      const route = activeRoutes.find((r) => r.id === a.routeId);
      if (route) {
        const opDays = route.operationalDays || [1, 2, 3, 4, 5];
        const dow = new Date(a.date).getDay();
        if (!opDays.includes(dow)) return false;
      }
      // Not outside the route's first/last run day
      if (
        !routeRunsOn(
          routes.find((r) => r.id === a.routeId),
          a.date,
        )
      )
        return false;
      return true;
    });

    const addDays = (paId, paName, routeNumber, days) => {
      if (!paId && !paName) return;
      const key = paId || paName;
      if (!totals[key])
        totals[key] = {
          name: paName || paId,
          total: 0,
          routes: {},
          isExternal: !paId,
        };
      if (!totals[key].routes[routeNumber]) totals[key].routes[routeNumber] = 0;
      totals[key].routes[routeNumber] += days;
      totals[key].total += days;
    };

    monthAtt.forEach((a) => {
      const daysVal = a.daysValue ?? 1;
      if (a.isSplitRun) {
        if (a.amPaId || a.amPaName)
          addDays(a.amPaId, a.amPaName, a.routeNumber, 0.5);
        if (
          (a.pmPaId || a.pmPaName) &&
          (a.pmPaId !== a.amPaId || a.pmPaName !== a.amPaName)
        )
          addDays(a.pmPaId, a.pmPaName, a.routeNumber, 0.5);
        else if (a.amPaId || a.amPaName)
          addDays(a.amPaId, a.amPaName, a.routeNumber, 0.5);
      } else if (a.isExternalPA && a.externalPAName) {
        addDays("", a.externalPAName, a.routeNumber, daysVal);
      } else if (a.paId || a.paName) {
        addDays(a.paId, a.paName, a.routeNumber, daysVal);
      }
    });
    return totals;
  }, [attendance, month, year, activeRoutes]);

  // ── Form helpers ──────────────────────────────────────────────────────────
  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const handleDriverChange = (e) => {
    const s = staff.find((x) => x.id === e.target.value);
    setForm((p) => ({
      ...p,
      driverId: e.target.value,
      driverName: s?.name || "",
      isCoverDriver: e.target.value !== (editing?.route?.primaryDriverId || ""),
    }));
  };

  const handlePAChange = (e) => {
    const s = staff.find((x) => x.id === e.target.value);
    setForm((p) => ({
      ...p,
      paId: e.target.value,
      paName: s?.name || "",
      isCoverPA: e.target.value !== (editing?.route?.primaryPAId || ""),
    }));
  };

  const toggleChildAttendance = (childId, attended) => {
    setForm((p) => ({
      ...p,
      childrenAttendance: p.childrenAttendance.map((c) =>
        c.childId === childId
          ? { ...c, attended, absenceReason: attended ? "" : c.absenceReason }
          : c,
      ),
    }));
  };

  const setChildAbsenceReason = (childId, reason) => {
    setForm((p) => ({
      ...p,
      childrenAttendance: p.childrenAttendance.map((c) =>
        c.childId === childId ? { ...c, absenceReason: reason } : c,
      ),
    }));
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Attendance Register"
        subtitle="Daily record of who drove, who attended, and whether each route ran"
        actions={
          <div className="flex flex-wrap gap-2">
            {/* <select
              className="input w-36"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            > */}
            <select
              className="input flex-1 min-w-[8.5rem] sm:flex-none sm:w-36"
              value={month}
              onChange={(e) => {
                const val = Number(e.target.value);
                setMonth(val);
                localStorage.setItem("att_month", val);
              }}
            >
              {MONTHS.map((m, i) => (
                <option key={i} value={i}>
                  {m}
                </option>
              ))}
            </select>
            {/* <select
              className="input w-24"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            > */}
            <select
              className="input w-24"
              value={year}
              onChange={(e) => {
                const val = Number(e.target.value);
                setYear(val);
                localStorage.setItem("att_year", val);
              }}
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            {/* Phones: the month buttons fold away to leave room to mark */}
            <button
              className="btn-secondary text-sm sm:hidden"
              aria-expanded={showTools}
              onClick={() => setShowTools((v) => !v)}
            >
              {showTools ? "Close" : "Tools"}
            </button>
            <div
              className={`${showTools ? "grid" : "hidden"} w-full grid-cols-2 gap-2 sm:contents`}
              onClick={() => setShowTools(false)}
            >
              <button
                className="btn-secondary text-sm justify-center"
                onClick={generateFromSchedule}
              >
                📅 Generate schedule
              </button>
              <button
                className="btn-secondary text-sm justify-center"
                onClick={copyFromPreviousMonth}
              >
                ⬆ Copy prev month
              </button>
              <button
                className="btn-secondary text-sm justify-center"
                onClick={async () => {
                  const unrecorded = workingDays.filter((d) =>
                    activeRoutes.some(
                      (r) =>
                        !getAtt(d, r.id) &&
                        !isHoliday(d, r.id) &&
                        !isNonOperational(d, r.id),
                    ),
                  );
                  if (unrecorded.length === 0) {
                    toast.info("All days already recorded.");
                    return;
                  }
                  const confirmed = await showConfirm({
                    title: `Fill ${unrecorded.length} unrecorded day${unrecorded.length !== 1 ? "s" : ""}?`,
                    message: `Mark all unrecorded days across ${activeRoutes.length} routes as ran with regular drivers.`,
                    type: "info",
                    confirmLabel: "Fill month",
                  });
                  if (!confirmed) return;

                  // Collect ALL new records first then save once
                  const allNewRecords = [];
                  unrecorded.forEach((date) => {
                    const dateStr = dateKey(date);
                    activeRoutes.forEach((r) => {
                      const existing = getAtt(date, r.id);
                      if (existing) return;
                      if (isHoliday(date, r.id)) return;
                      if (isNonOperational(date, r.id)) return;
                      const primaryDriver = staff.find(
                        (s) => s.id === r.primaryDriverId,
                      );
                      const primaryPA = staff.find(
                        (s) => s.id === r.primaryPAId,
                      );
                      const routePupils = pupils.filter(
                        (p) => p.routeId === r.id && p.status === "active",
                      );
                      allNewRecords.push({
                        id: uid(),
                        month,
                        year,
                        date: dateStr,
                        routeId: r.id,
                        routeNumber: r.number,
                        status: "ran",
                        daysValue: 1,
                        driverId: r.primaryDriverId || "",
                        driverName: primaryDriver?.name || "",
                        isCoverDriver: false,
                        amDriverId: null,
                        amDriverName: null,
                        pmDriverId: null,
                        pmDriverName: null,
                        paId: r.primaryPAId || "",
                        paName: primaryPA?.name || "",
                        isCoverPA: false,
                        childrenAttendance: routePupils.map((p) => ({
                          childId: p.id,
                          name: `${p.firstName} ${p.lastName}`,
                          attended: true,
                          absenceReason: "",
                        })),
                        noRunReason: "",
                        notes: "",
                        createdAt: Date.now(),
                      });
                    });
                  });
                  if (allNewRecords.length > 0)
                    setAttendance([...attendance, ...allNewRecords]);
                }}
              >
                Fill month
              </button>
              <button
                className="btn-danger text-sm justify-center col-span-2 order-last"
                onClick={async () => {
                  const monthRecords = attendance.filter(
                    (a) => a.month === month && a.year === year,
                  );
                  if (monthRecords.length === 0) {
                    toast.info("No records to clear this month.");
                    return;
                  }
                  const confirmed = await showConfirm({
                    title: `Clear all ${monthRecords.length} records?`,
                    message: `Permanently deletes all attendance records for ${MONTHS[month]} ${year}. This cannot be undone.`,
                    type: "warning",
                    confirmLabel: "Yes, clear all",
                  });
                  if (!confirmed) return;
                  const ids = monthRecords.map((a) => a.id);
                  const remaining = attendance.filter(
                    (a) => !(a.month === month && a.year === year),
                  );
                  setAttendance(remaining);
                  await deleteAttendanceRecords(ids);
                  toast.success(
                    `${monthRecords.length} attendance records cleared.`,
                  );
                }}
              >
                Clear month
              </button>
              <button
                className="btn-secondary text-sm justify-center lg:hidden"
                onClick={() => setShowSummary(true)}
              >
                👥 Driver days
              </button>
              <button
                className="btn-primary text-sm justify-center col-span-2"
                onClick={generateAllocations}
              >
                → Generate allocations
              </button>
            </div>
          </div>
        }
      />

      {/* ── Find routes ── */}
      {activeRoutes.length > 0 && (
        <div className="flex-shrink-0 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 sm:px-4 py-2">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="search"
              className="input w-full sm:w-64"
              placeholder="Find a route, school or driver…"
              aria-label="Find a route, school or driver"
              value={routeSearch}
              onChange={(e) => setRouteSearch(e.target.value)}
            />
            <div className="flex flex-shrink-0 rounded-lg border border-gray-200 dark:border-gray-700 p-0.5">
              {[
                ["day", "Day"],
                ["route", "Route"],
                ["month", "Month"],
              ].map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={`flex-1 px-4 py-2 sm:py-1 rounded-md text-xs font-semibold ${
                    view === v
                      ? "bg-blue-600 text-white"
                      : "text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div
              className={`${view === "month" ? "flex" : "hidden"} gap-1.5 overflow-x-auto`}
            >
              {[
                ["", "All", activeRoutes.length, "Every route this month"],
                [
                  "mark",
                  "To mark",
                  routeFinder.found.mark.length,
                  "Routes with a day up to today that isn't marked",
                ],
                [
                  "fix",
                  "To fix",
                  routeFinder.found.fix.length,
                  "Routes with a red label: no PA or no price",
                ],
                [
                  "different",
                  "Different",
                  routeFinder.found.different.length,
                  "Routes with a changed price or rate, a cover PA, a note or an absent child",
                ],
              ].map(([key, label, count, hint]) => {
                const on = (activeFilter?.key || "") === key;
                return (
                  <button
                    key={key}
                    type="button"
                    title={hint}
                    aria-pressed={on}
                    onClick={() =>
                      setRouteFilter(
                        key && !on
                          ? {
                              key,
                              period,
                              ids: routeFinder.found[key],
                              goTo: routeFinder.first[key],
                            }
                          : null,
                      )
                    }
                    className={`flex-shrink-0 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      on
                        ? "bg-blue-600 border-blue-600 text-white"
                        : "bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                    }`}
                  >
                    {label} {count}
                  </button>
                );
              })}
            </div>
          </div>
          {view === "month" && isFiltered && shownRoutes.length > 0 && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5">
              Showing {shownRoutes.length} of {activeRoutes.length} routes. The
              buttons next to a date change only these; the buttons at the top
              still cover every route.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* ── Main grid ── */}
        <div className="flex-1 overflow-auto">
          {onHoliday.length > 0 && holidayHidden !== holidayKey && (
            <div className="m-3 sm:m-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 sm:p-4">
              <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                ⚠ {onHoliday.length} day
                {onHoliday.length !== 1 ? "s are" : " is"} recorded as run on a
                holiday
              </p>
              <p className="text-xs text-gray-700 dark:text-gray-300 mt-1">
                {dayList(onHoliday, true)}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Usually the holiday was added after the register was filled.
                These days are counted in allocations and invoices.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button
                  className="btn-secondary text-sm"
                  onClick={markHolidayNoRun}
                >
                  Mark as holiday (no run)
                </button>
                <button
                  className="btn-ghost text-sm"
                  onClick={() => setHolidayHidden(holidayKey)}
                >
                  Keep — they did run
                </button>
              </div>
            </div>
          )}
          {lostHoliday.length > 0 && (
            <div className="m-3 sm:m-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 sm:p-4">
              <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                ⚠ {lostHoliday.length} day
                {lostHoliday.length !== 1 ? "s are" : " is"} marked as holiday,
                but not in the Holiday Calendar
              </p>
              <p className="text-xs text-gray-700 dark:text-gray-300 mt-1">
                {dayList(lostHoliday, false)}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                If it was a holiday for that school, add it to the calendar (for
                those routes only). If the route did run, mark it as run. If it
                didn&apos;t run for another reason, change the reason on that
                day.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button
                  className="btn-secondary text-sm"
                  onClick={addLostToCalendar}
                >
                  Add to Holiday Calendar
                </button>
                <button className="btn-ghost text-sm" onClick={markLostAsRun}>
                  Mark as run
                </button>
              </div>
            </div>
          )}
          {offRunCount > 0 && (
            <div className="m-3 sm:m-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 sm:p-4">
              <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                ⚠ {offRunCount} day{offRunCount !== 1 ? "s are" : " is"} marked
                outside the route&apos;s run days
              </p>
              <ul className="text-xs text-gray-700 dark:text-gray-300 mt-1 space-y-0.5">
                {offRunDays.map(({ route, recs }) => (
                  <li key={route.id}>
                    {offRunText(route)} Marked on{" "}
                    {recs
                      .map((a) => a.date)
                      .sort()
                      .map((d) =>
                        new Date(d).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                        }),
                      )
                      .join(", ")}
                    .
                  </li>
                ))}
              </ul>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                They aren&apos;t counted in allocations or invoices. Clear them,
                or if the route really ran, change its first or last run day on
                Routes.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button className="btn-secondary text-sm" onClick={clearOffRun}>
                  Clear them
                </button>
              </div>
            </div>
          )}
          {stale.length > 0 && staleHidden !== staleKey && (
            <div className="m-3 sm:m-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 sm:p-4">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                ⚠ {stale.length} allocation
                {stale.length !== 1 ? "s are" : " is"} out of date with this
                register
              </p>
              <ul className="mt-2 space-y-3">
                {stale.map((x) => (
                  <li key={x.alloc.id} className="text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900 dark:text-gray-100">
                          Route {x.route.number}
                          {x.diff != null && Math.abs(x.diff) >= 0.01 && (
                            <span
                              className={
                                x.diff > 0
                                  ? "text-amber-800 dark:text-amber-300"
                                  : "text-green-700 dark:text-green-400"
                              }
                            >
                              {" "}
                              ({x.diff > 0 ? "+" : "−"}
                              {fmt(Math.abs(x.diff))} staff cost)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-gray-700 dark:text-gray-300">
                          {x.drift
                            .map((d) =>
                              d.role === "total"
                                ? `Days run ${d.from} → ${d.to}`
                                : `${personName(d)}${d.role === "pa" ? " (PA)" : ""} ${d.from} → ${d.to} days`,
                            )
                            .join(" · ")}
                        </p>
                        {x.warnings.map((w, i) => (
                          <p
                            key={i}
                            className="text-xs text-red-700 dark:text-red-400 mt-0.5"
                          >
                            ⚠ {w}
                          </p>
                        ))}
                        {!x.updated && (
                          <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                            No attendance left for this route — check it on
                            Allocations.
                          </p>
                        )}
                      </div>
                      {x.updated && (
                        <button
                          className="btn-secondary text-xs whitespace-nowrap"
                          onClick={() => applyStale([x])}
                        >
                          Update allocation
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 mt-3">
                {stale.filter((x) => x.updated).length > 1 && (
                  <button
                    className="btn-primary text-sm"
                    onClick={() => applyStale(stale)}
                  >
                    Update all
                  </button>
                )}
                <button
                  className="btn-ghost text-sm"
                  onClick={() => setStaleHidden(staleKey)}
                >
                  Not now
                </button>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                Your rates, extras and notes are kept — only days and amounts
                change.
              </p>
            </div>
          )}
          {activeRoutes.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon="📋"
                title="No active routes"
                description="Add active routes to start recording attendance."
              />
            </div>
          ) : view === "route" ? (
            <AttendanceRoute
              routes={routeChoices}
              route={routeShown}
              onRoute={setRoutePick}
              todayKey={todayKey}
              onBulk={() => openBulkAssign(routeShown)}
              {...(routeShown
                ? routeMonth(routeShown)
                : { days: [], people: [], total: 0, toMark: 0 })}
            />
          ) : view === "day" ? (
            <AttendanceDay
              days={workingDays.map((d) => ({
                key: dateKey(d),
                label: fmtDate(d),
                toMark:
                  dateKey(d) <= todayKey
                    ? activeRoutes.filter((r) => needsMark(d, r)).length
                    : 0,
              }))}
              dayKey={dayShown}
              todayKey={todayKey}
              onDay={(key) => setDayPick({ period, key })}
              onStep={stepDay}
              items={activeRoutes
                .filter(matchesSearch)
                .map((r) => dayItem(workingDays[dayKeys.indexOf(dayShown)], r))}
              searching={!!routeSearch.trim()}
              onMarkUsual={(list) =>
                markUsual(workingDays[dayKeys.indexOf(dayShown)], list)
              }
            />
          ) : shownRoutes.length === 0 ? (
            <div className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">
              <p>
                {routeSearch.trim()
                  ? `No route matches “${routeSearch.trim()}”${activeFilter ? " in this filter" : ""}.`
                  : "Nothing here — all done."}
              </p>
              <button
                className="btn-secondary text-sm mt-3"
                onClick={showAllRoutes}
              >
                Show all routes
              </button>
            </div>
          ) : (
            <table
              className={`${isFiltered ? "" : "min-w-full"} text-xs border-separate border-spacing-0`}
            >
              <thead className="sticky top-0 z-20">
                <tr>
                  {/* Date column header */}
                  <th className="sticky left-0 z-20 bg-white dark:bg-gray-900 border-b border-r border-gray-200 dark:border-gray-700 px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 w-28 min-w-[7rem]">
                    Date
                  </th>
                  {/* Route headers */}
                  {shownRoutes.map((r) => (
                    <th
                      key={r.id}
                      className="bg-white dark:bg-gray-900 border-b border-r border-gray-200 dark:border-gray-700 px-2 py-2 text-center min-w-[80px] w-20 group/col"
                    >
                      <button
                        type="button"
                        title={`${r.name || ""} — see this route's month`}
                        onClick={() => {
                          setRoutePick(r.id);
                          setView("route");
                        }}
                        className="block w-full hover:underline"
                      >
                        <span className="block font-semibold text-gray-900 dark:text-gray-100 truncate">
                          {r.number}
                        </span>
                        <span className="block text-gray-400 dark:text-gray-500 truncate text-[10px]">
                          {r.name?.split(" ")[0]}
                        </span>
                      </button>
                      <button
                        onClick={() => openBulkAssign(r)}
                        title="Bulk assign driver for this route"
                        className="opacity-100 lg:opacity-0 lg:group-hover/col:opacity-100 transition-all mt-1 text-[9px] bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded font-semibold hover:bg-blue-200 w-full"
                      >
                        bulk
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workingDays.map((day) => (
                  <tr
                    key={dateKey(day)}
                    id={`att-day-${dateKey(day)}`}
                    className="group"
                  >
                    {/* Date cell */}
                    <td
                      className={`sticky left-0 z-10 border-b border-r border-gray-200 dark:border-gray-700 px-3 py-1.5 whitespace-nowrap ${
                        day.getDay() === 0 || day.getDay() === 6
                          ? "bg-orange-50 dark:bg-orange-900/10"
                          : "bg-white dark:bg-gray-900"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className={`font-semibold ${
                            day.getDay() === 0 || day.getDay() === 6
                              ? "text-orange-600 dark:text-orange-400"
                              : "text-gray-700 dark:text-gray-300"
                          }`}
                        >
                          {fmtDate(day)}
                        </div>
                        {(() => {
                          // Only the routes on screen, so a filtered-out
                          // route is never filled or cleared by mistake
                          const unrecorded = shownRoutes.filter((r) =>
                            needsMark(day, r),
                          ).length;
                          const recorded = shownRoutes.filter(
                            (r) => !!getAtt(day, r.id),
                          ).length;
                          return (
                            <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-all">
                              {unrecorded > 0 && (
                                <>
                                  <button
                                    onClick={() => bulkFillDay(day)}
                                    title={`Fill ${unrecorded} unrecorded routes`}
                                    className="text-[10px] bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 px-1.5 py-0.5 rounded font-semibold hover:bg-green-200 dark:hover:bg-green-900/50"
                                  >
                                    +{unrecorded}
                                  </button>
                                  <button
                                    onClick={async () => {
                                      const reasons = [
                                        {
                                          value: "inset_day",
                                          label: "INSET day",
                                        },
                                        {
                                          value: "bank_holiday",
                                          label: "Bank holiday",
                                        },
                                        {
                                          value: "school_holiday",
                                          label: "School holiday",
                                        },
                                        {
                                          value: "all_children_absent",
                                          label: "All children absent",
                                        },
                                        {
                                          value: "vehicle_issue",
                                          label: "Vehicle issue",
                                        },
                                        {
                                          value: "driver_absent",
                                          label: "Driver absent",
                                        },
                                        {
                                          value: "non_operational",
                                          label: "Non-operational",
                                        },
                                        { value: "other", label: "Other" },
                                      ];
                                      const chosen = await showConfirm({
                                        title: `Mark ${unrecorded} unrecorded route${unrecorded !== 1 ? "s" : ""} as no run?`,
                                        message: fmtDate(day),
                                        type: "warning",
                                        confirmLabel: "Mark no run",
                                        input: {
                                          label: "Reason",
                                          options: reasons,
                                        },
                                      });
                                      if (!chosen) return;
                                      const reason = reasons.find(
                                        (r) => r.value === chosen,
                                      );
                                      if (!reason) return;
                                      const dateStr = dateKey(day);
                                      const newRecords = [];
                                      shownRoutes.forEach((r) => {
                                        if (getAtt(day, r.id)) return;
                                        if (isHoliday(day, r.id)) return;
                                        if (isNonOperational(day, r.id)) return;
                                        newRecords.push({
                                          id: uid(),
                                          month,
                                          year,
                                          date: dateStr,
                                          routeId: r.id,
                                          routeNumber: r.number,
                                          status: "no_run",
                                          daysValue: 0,
                                          driverId: "",
                                          driverName: "",
                                          isCoverDriver: false,
                                          isSplitRun: false,
                                          isExternalDriver: false,
                                          externalDriverName: "",
                                          isExternalPA: false,
                                          externalPAName: "",
                                          amDriverId: null,
                                          amDriverName: null,
                                          pmDriverId: null,
                                          pmDriverName: null,
                                          amPaId: null,
                                          amPaName: null,
                                          pmPaId: null,
                                          pmPaName: null,
                                          paId: "",
                                          paName: "",
                                          isCoverPA: false,
                                          childrenAttendance: [],
                                          noRunReason: reason.value,
                                          notes: "",
                                          createdAt: Date.now(),
                                        });
                                      });
                                      if (newRecords.length > 0)
                                        setAttendance([
                                          ...attendance,
                                          ...newRecords,
                                        ]);
                                    }}
                                    title={`Mark all unrecorded routes as No Run`}
                                    className="text-[10px] bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 px-1.5 py-0.5 rounded font-semibold hover:bg-red-200 dark:hover:bg-red-900/50"
                                  >
                                    ✕{unrecorded}
                                  </button>
                                </>
                              )}
                              {recorded > 0 && (
                                <button
                                  onClick={async () => {
                                    const confirmed = await showConfirm({
                                      title: `Clear records for ${fmtDate(day)}?`,
                                      message: `${recorded} record${recorded !== 1 ? "s" : ""} will be removed.`,
                                      type: "warning",
                                      confirmLabel: "Clear day",
                                    });
                                    if (!confirmed) return;
                                    const shown = new Set(
                                      shownRoutes.map((r) => r.id),
                                    );
                                    const ids = attendance
                                      .filter(
                                        (a) =>
                                          a.date === dateKey(day) &&
                                          a.month === month &&
                                          a.year === year &&
                                          shown.has(a.routeId),
                                      )
                                      .map((a) => a.id);
                                    setAttendance(
                                      attendance.filter(
                                        (a) => !ids.includes(a.id),
                                      ),
                                    );
                                    await deleteAttendanceRecords(ids);
                                  }}
                                  title={`Clear all ${recorded} records for this day`}
                                  aria-label={`Clear all ${recorded} records for this day`}
                                  className="p-1.5 -my-1 rounded text-gray-400 dark:text-gray-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30"
                                >
                                  <svg
                                    className="w-3.5 h-3.5"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                                  </svg>
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </td>
                    {/* Route cells */}
                    {shownRoutes.map((route) => {
                      const hol = isHoliday(day, route.id);
                      const att = getAtt(day, route.id);
                      const status = getCellStatus(att);
                      const detail = cellDetail(day, route, att);
                      const isOpen =
                        editing?.date === dateKey(day) &&
                        editing?.routeId === route.id;
                      return (
                        <td
                          key={route.id}
                          className="border-b border-r border-gray-100 dark:border-gray-700/50 p-1 h-px"
                        >
                          {hol ? (
                            (() => {
                              const holType = getHolidayType(day, route.id);
                              return (
                                <div
                                  title={[getHolidayLabel(day), detail.title]
                                    .filter(Boolean)
                                    .join("\n")}
                                  className={`w-full h-full min-h-9 py-1 px-0.5 rounded-lg border text-xs font-semibold flex flex-col items-center justify-center cursor-default select-none relative overflow-hidden ${HOL_STYLE[holType] || STATUS_STYLE.no_run_yellow}`}
                                >
                                  <DayCell
                                    label={HOL_LABEL[holType] || "🏖"}
                                    lines={detail.lines}
                                    hasNote={detail.hasNote}
                                  />
                                </div>
                              );
                            })()
                          ) : isNonOperational(day, route.id) &&
                            offRun(day, route) &&
                            att ? (
                            // Marked outside the run days — open it to fix
                            <button
                              onClick={() => openCell(day, route)}
                              title={`Marked outside the run days. ${offRunText(route)}`}
                              className="w-full h-full min-h-9 rounded-lg border-2 border-dashed border-red-400 dark:border-red-600 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-[11px] font-semibold truncate px-1"
                            >
                              ⚠ {getCellLabel(att, route)}
                            </button>
                          ) : isNonOperational(day, route.id) ? (
                            <div
                              title={
                                offRun(day, route)
                                  ? offRunText(route)
                                  : "Non-operational day for this route"
                              }
                              className="w-full h-full min-h-9 rounded-lg border text-xs font-semibold flex items-center justify-center bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 border-gray-200 dark:border-gray-600 cursor-default select-none"
                            >
                              {offRun(day, route) ? (
                                <span className="text-[10px] font-medium truncate px-1">
                                  {offRun(day, route)}
                                </span>
                              ) : (
                                "—"
                              )}
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                // A press-and-hold just opened the menu
                                if (longPress.current === "fired") {
                                  longPress.current = null;
                                  return;
                                }
                                openCell(day, route);
                              }}
                              onTouchStart={(e) =>
                                startLongPress(e, { date: day, route, att })
                              }
                              onTouchEnd={cancelLongPress}
                              onTouchMove={cancelLongPress}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  date: day,
                                  route,
                                  att,
                                });
                              }}
                              title={detail.title}
                              className={`w-full h-full min-h-9 py-1 px-0.5 rounded-lg border text-xs font-semibold text-center transition-all relative overflow-hidden select-none [-webkit-touch-callout:none] ${STATUS_STYLE[status]} ${isOpen ? "ring-2 ring-blue-400 ring-offset-1" : "hover:opacity-80"}`}
                            >
                              <DayCell
                                label={getCellLabel(att, route)}
                                lines={detail.lines}
                                hasNote={detail.hasNote}
                              />
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {/* Totals row */}
                <tr className="bg-gray-50 dark:bg-gray-800/50">
                  <td className="sticky left-0 z-10 bg-gray-50 dark:bg-gray-800/50 border-t-2 border-r border-gray-300 dark:border-gray-600 px-3 py-2 font-bold text-gray-900 dark:text-gray-100 text-xs">
                    Total days
                  </td>
                  {shownRoutes.map((r) => (
                    <td
                      key={r.id}
                      className="border-t-2 border-r border-gray-300 dark:border-gray-600 px-2 py-2 text-center"
                    >
                      <span
                        className={`font-bold text-sm ${routeTotals[r.id] > 0 ? "text-blue-700 dark:text-blue-400" : "text-gray-300 dark:text-gray-600"}`}
                      >
                        {routeTotals[r.id] || 0}
                      </span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          )}
        </div>

        {/* ── Right panel: summary (phones/tablets: full screen via "Driver days") ── */}
        <div
          className={`${showSummary ? "fixed inset-0 z-40 block" : "hidden"} lg:static lg:z-auto lg:block w-full lg:w-56 flex-shrink-0 lg:border-l border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-y-auto overscroll-contain`}
        >
          <div className="lg:hidden sticky top-0 z-10 flex items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-700">
            <button
              type="button"
              className="btn-ghost -ml-2 text-sm"
              onClick={() => setShowSummary(false)}
            >
              ← Back to register
            </button>
          </div>
          <div className="p-4 border-b border-gray-100 dark:border-gray-700">
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
              Driver days — {MONTHS_SHORT[month]}
            </p>
            {Object.keys(driverTotals).length === 0 ? (
              <p className="text-xs text-gray-400 dark:text-gray-500">
                No records yet
              </p>
            ) : (
              <div className="space-y-3">
                {Object.entries(driverTotals)
                  .sort((a, b) => b[1].total - a[1].total)
                  .map(([key, data]) => {
                    const s = staff.find((x) => x.id === key);
                    const name = s?.name || data.name || key;
                    const routeEntries = Object.entries(data.routes).sort(
                      (a, b) => b[1] - a[1],
                    );
                    return (
                      <div key={key} className="space-y-0.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${data.isExternal ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400"}`}
                            >
                              {name[0]}
                            </div>
                            <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 truncate">
                              {name}
                              {data.isExternal && (
                                <span className="text-[9px] text-red-400 ml-1">
                                  ext
                                </span>
                              )}
                            </span>
                          </div>
                          <span className="text-xs font-bold text-gray-900 dark:text-gray-100 flex-shrink-0 ml-1">
                            {data.total}d
                          </span>
                        </div>
                        {routeEntries.length > 1 && (
                          <div className="pl-6 space-y-0.5">
                            {routeEntries.map(([routeNum, days]) => (
                              <div
                                key={routeNum}
                                className="flex items-center justify-between"
                              >
                                <span className="text-[10px] text-gray-400 dark:text-gray-500">
                                  Route {routeNum}
                                </span>
                                <span className="text-[10px] text-gray-400 dark:text-gray-500">
                                  {days}d
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {Object.keys(paTotals).length > 0 && (
            <div className="p-4 border-b border-gray-100 dark:border-gray-700">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
                PA days — {MONTHS_SHORT[month]}
              </p>
              <div className="space-y-3">
                {Object.entries(paTotals)
                  .sort((a, b) => b[1].total - a[1].total)
                  .map(([key, data]) => {
                    const s = staff.find((x) => x.id === key);
                    const name = s?.name || data.name || key;
                    const routeEntries = Object.entries(data.routes).sort(
                      (a, b) => b[1] - a[1],
                    );
                    return (
                      <div key={key} className="space-y-0.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${data.isExternal ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400"}`}
                            >
                              {name[0]}
                            </div>
                            <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 truncate">
                              {name}
                              {data.isExternal && (
                                <span className="text-[9px] text-red-400 ml-1">
                                  ext
                                </span>
                              )}
                            </span>
                          </div>
                          <span className="text-xs font-bold text-gray-900 dark:text-gray-100 flex-shrink-0 ml-1">
                            {data.total}d
                          </span>
                        </div>
                        {routeEntries.length > 1 && (
                          <div className="pl-6 space-y-0.5">
                            {routeEntries.map(([routeNum, days]) => (
                              <div
                                key={routeNum}
                                className="flex items-center justify-between"
                              >
                                <span className="text-[10px] text-gray-400 dark:text-gray-500">
                                  Route {routeNum}
                                </span>
                                <span className="text-[10px] text-gray-400 dark:text-gray-500">
                                  {days}d
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="p-4">
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
              Colour key
            </p>
            <div className="space-y-1.5">
              {[
                { style: STATUS_STYLE.ran, label: "Ran — regular driver" },
                { style: STATUS_STYLE.cover, label: "Ran — cover driver" },
                { style: STATUS_STYLE.split, label: "Split run AM/PM" },
                { style: STATUS_STYLE.half_day, label: "Half day" },
                { style: STATUS_STYLE.no_run_orange, label: "INSET day" },
                { style: STATUS_STYLE.no_run_yellow, label: "Holiday" },
                { style: STATUS_STYLE.no_run_red, label: "No run" },
                { style: STATUS_STYLE.no_run_dark, label: "Non-operational" },
                { style: STATUS_STYLE.empty, label: "Not recorded" },
              ].map(({ style, label }) => (
                <div key={label} className="flex items-center gap-2">
                  <div
                    className={`w-6 h-4 rounded border text-[9px] flex items-center justify-center font-bold ${style}`}
                  />
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {label}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mt-4 mb-2">
              Words under the name
            </p>
            <div className="space-y-1.5 text-xs text-gray-500 dark:text-gray-400">
              {[
                ["PA Mary", "quiet", "The usual PA"],
                ["Cover PA", "info", "A different PA"],
                ["£105", "info", "Price changed that day"],
                ["No PA", "alert", "Needs fixing — tap it"],
              ].map(([word, tone, label]) => (
                <div key={word} className="flex items-center gap-2">
                  <span className="w-14 flex-shrink-0">
                    <DayCell lines={[{ text: word, tone }]} />
                  </span>
                  <span>{label}</span>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <span className="w-14 flex-shrink-0 flex justify-center">
                  <span className="relative block w-5 h-4 rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
                    <DayCell hasNote />
                  </span>
                </span>
                <span>A note, or a child absent</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Cell edit modal ── */}
      {form && editing && (
        <Modal
          title={`${fmtDate(form.date)} — Route ${form.routeNumber}`}
          onClose={closeCell}
          size="md"
        >
          <div className="space-y-4">
            {/* What's different on this day */}
            {(() => {
              const r = routes.find((x) => x.id === form.routeId);
              const list = [
                ...(dayNotes[`${form.date}_${form.routeId}`] || []),
              ];
              // To fix first, then notes, then the rest
              const rank = (n) => ({ alert: 0, note: 1 })[n.kind] ?? 2;
              list.sort((a, b) => rank(a) - rank(b));
              // A weekday band that applies as usual — worth knowing here
              const day = r && bandDay(r, form);
              if (
                day?._band &&
                day._band !== "none" &&
                !day._moved &&
                !form.rateBand &&
                form.status !== "no_run"
              )
                list.push({
                  kind: "info",
                  text: `${bandName(r, day._band)} rate today`,
                });
              if (!list.length) return null;
              return (
                <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/10 p-3">
                  <p className="text-xs font-medium text-blue-800 dark:text-blue-300 mb-1.5">
                    What's different on this day
                  </p>
                  <ul className="space-y-1">
                    {list.map((n, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-xs text-gray-700 dark:text-gray-300"
                      >
                        <span
                          className={`mt-1 w-1.5 h-1.5 rounded-full flex-shrink-0 ${n.kind === "alert" ? "bg-red-500" : "bg-blue-400"}`}
                        />
                        <span>{n.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
            {/* Status */}
            <FormField label="Did the route run?">
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    value: "ran",
                    label: "✓ Ran",
                    style:
                      "border-green-300 dark:border-green-700 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400",
                  },
                  {
                    value: "half_day",
                    label: "½ Half day",
                    style:
                      "border-blue-300  dark:border-blue-700  bg-blue-50  dark:bg-blue-900/20  text-blue-700  dark:text-blue-400",
                  },
                  {
                    value: "no_run",
                    label: "✕ No run",
                    style:
                      "border-red-300   dark:border-red-700   bg-red-50   dark:bg-red-900/20   text-red-700   dark:text-red-400",
                  },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, status: opt.value }))
                    }
                    className={`py-2 rounded-lg border-2 text-xs font-semibold transition-all ${
                      form.status === opt.value
                        ? opt.style
                        : "border-gray-200 dark:border-gray-700 text-gray-400 dark:text-gray-500 hover:border-gray-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </FormField>

            {form.status === "half_day" && (
              <Choices
                label="Which run was it?"
                options={[
                  { value: "am", label: "AM" },
                  { value: "pm", label: "PM" },
                ]}
                value={form.halfDay}
                onChange={(halfDay) => setForm((p) => ({ ...p, halfDay }))}
              />
            )}

            {/* No run reason */}
            {form.status === "no_run" && (
              <div className="space-y-2">
                <FormField label="Reason">
                  <select
                    className="input"
                    value={form.noRunReason}
                    onChange={(e) => {
                      setForm((p) => ({ ...p, noRunReason: e.target.value }));
                      setNoRunOtherText("");
                    }}
                  >
                    <option value="">Select reason…</option>
                    {NO_RUN_REASONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </FormField>
                {holidayNotInCalendar(form) && (
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={holToCalendar}
                      onChange={(e) => setHolToCalendar(e.target.checked)}
                    />
                    <span>
                      Also add to Holiday Calendar for this route
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        So Fill month, checks and next year know about it
                      </span>
                    </span>
                  </label>
                )}
                {form.noRunReason === "other" && (
                  <FormField label="Please specify">
                    <input
                      className="input"
                      value={noRunOtherText}
                      onChange={(e) => setNoRunOtherText(e.target.value)}
                      placeholder="e.g. Child hospitalised, route suspended temporarily"
                    />
                  </FormField>
                )}
              </div>
            )}

            {/* Driver + PA */}
            {form.status !== "no_run" && (
              <>
                {/* ── Full day driver section ── */}
                {!form.isSplitRun ? (
                  <div className="space-y-3">
                    <FormGrid cols={2}>
                      {/* Driver field */}
                      <FormField
                        label="Driver"
                        hint={
                          form.isExternalDriver
                            ? "⚠ External driver"
                            : form.isCoverDriver
                              ? "⚠ Cover driver"
                              : "✓ Regular"
                        }
                      >
                        {form.isExternalDriver ? (
                          <input
                            className="input"
                            value={form.externalDriverName}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                externalDriverName: e.target.value,
                              }))
                            }
                            placeholder="Type driver name…"
                          />
                        ) : (
                          <select
                            className="input"
                            value={form.driverId}
                            onChange={handleDriverChange}
                          >
                            <option value="">Select driver…</option>
                            {pickStaff(drivers, form.driverId).map((s) => (
                              <option key={s.id} value={s.id}>
                                {staffLabel(s)}
                              </option>
                            ))}
                          </select>
                        )}
                      </FormField>

                      {/* PA field */}
                      <FormField
                        label="PA (if applicable)"
                        hint={
                          form.isExternalPA
                            ? "⚠ External PA"
                            : form.paId && form.isCoverPA
                              ? "⚠ Cover PA"
                              : form.paId
                                ? "✓ Regular"
                                : ""
                        }
                      >
                        {form.isExternalPA ? (
                          <input
                            className="input"
                            value={form.externalPAName}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                externalPAName: e.target.value,
                              }))
                            }
                            placeholder="Type PA name…"
                          />
                        ) : (
                          <select
                            className="input"
                            value={form.paId}
                            onChange={handlePAChange}
                          >
                            <option value="">No PA</option>
                            {pickStaff(pas, form.paId).map((s) => (
                              <option key={s.id} value={s.id}>
                                {staffLabel(s)}
                              </option>
                            ))}
                          </select>
                        )}
                      </FormField>
                    </FormGrid>

                    {/* External toggles */}
                    <div className="flex gap-4">
                      <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.isExternalDriver}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              isExternalDriver: e.target.checked,
                              externalDriverName: "",
                              driverId: e.target.checked ? "" : p.driverId,
                            }))
                          }
                          className="w-3.5 h-3.5 rounded"
                        />
                        External / temp driver (not in staff list)
                      </label>
                      <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.isExternalPA}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              isExternalPA: e.target.checked,
                              externalPAName: "",
                              paId: e.target.checked ? "" : p.paId,
                            }))
                          }
                          className="w-3.5 h-3.5 rounded"
                        />
                        External / temp PA
                      </label>
                    </div>

                    {/* Split run toggle */}
                    {form.status === "ran" && (
                      <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.isSplitRun}
                          onChange={(e) =>
                            setForm((p) => {
                              // Splitting starts with the same people in AM
                              // and PM — then change only the half that differs
                              const dId = p.isExternalDriver ? "" : p.driverId;
                              const dName = p.isExternalDriver
                                ? p.externalDriverName
                                : p.driverName;
                              const pId = p.isExternalPA ? "" : p.paId || "";
                              const pName = p.isExternalPA
                                ? p.externalPAName
                                : p.paName || "";
                              return {
                                ...p,
                                isSplitRun: e.target.checked,
                                amDriverId: dId,
                                amDriverName: dName,
                                pmDriverId: dId,
                                pmDriverName: dName,
                                isExternalAmDriver: !!p.isExternalDriver,
                                isExternalPmDriver: !!p.isExternalDriver,
                                amPaId: pId,
                                amPaName: pName,
                                pmPaId: pId,
                                pmPaName: pName,
                                isExternalAmPA: !!p.isExternalPA,
                                isExternalPmPA: !!p.isExternalPA,
                              };
                            })
                          }
                          className="w-4 h-4 rounded"
                        />
                        <span>
                          Split run — AM and PM done by different drivers
                        </span>
                        <span className="text-xs text-gray-400 dark:text-gray-500">
                          (still counts as 1 full day)
                        </span>
                      </label>
                    )}
                  </div>
                ) : (
                  /* ── Split run: AM + PM separate drivers ── */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-xs text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-2">
                        Split run — full day (1) split 0.5 each between AM and
                        PM drivers in allocations
                      </div>
                      <button
                        type="button"
                        className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 underline ml-3 flex-shrink-0"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            isSplitRun: false,
                            driverId: p.amDriverId || p.driverId,
                            driverName: p.amDriverName || p.driverName,
                            isCoverDriver:
                              (p.amDriverId || p.driverId) !==
                              (editing?.route?.primaryDriverId || ""),
                            amDriverId: null,
                            amDriverName: null,
                            pmDriverId: null,
                            pmDriverName: null,
                            paId: p.amPaId || p.paId,
                            paName: p.amPaName || p.paName,
                            isCoverPA:
                              !!(p.amPaId || p.paId) &&
                              (p.amPaId || p.paId) !==
                                (editing?.route?.primaryPAId || ""),
                            amPaId: null,
                            amPaName: null,
                            pmPaId: null,
                            pmPaName: null,
                          }))
                        }
                      >
                        Cancel split
                      </button>
                    </div>
                    <div className="p-3 bg-blue-50 dark:bg-blue-900/10 rounded-lg border border-blue-100 dark:border-blue-800 space-y-2">
                      <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        🌅 AM run — 0.5 days in allocation
                      </p>
                      <FormGrid cols={2}>
                        <FormField label="AM Driver">
                          {form.isExternalAmDriver ? (
                            <input
                              className="input"
                              value={form.amDriverName || ""}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  amDriverName: e.target.value,
                                  amDriverId: "",
                                }))
                              }
                              placeholder="Type driver name…"
                            />
                          ) : (
                            <select
                              className="input"
                              value={form.amDriverId}
                              onChange={(e) => {
                                const s = staff.find(
                                  (x) => x.id === e.target.value,
                                );
                                setForm((p) => ({
                                  ...p,
                                  amDriverId: e.target.value,
                                  amDriverName: s?.name || "",
                                }));
                              }}
                            >
                              <option value="">Select driver…</option>
                              {pickStaff(drivers, form.amDriverId).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {staffLabel(s)}
                                </option>
                              ))}
                            </select>
                          )}
                          <label className="flex items-center gap-1.5 mt-1 text-xs text-gray-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={form.isExternalAmDriver || false}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  isExternalAmDriver: e.target.checked,
                                  amDriverId: "",
                                  amDriverName: "",
                                }))
                              }
                              className="w-3 h-3 rounded"
                            />
                            External driver
                          </label>
                        </FormField>
                        <FormField label="AM PA">
                          {form.isExternalAmPA ? (
                            <input
                              className="input"
                              value={form.amPaName || ""}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  amPaName: e.target.value,
                                  amPaId: "",
                                }))
                              }
                              placeholder="Type PA name…"
                            />
                          ) : (
                            <select
                              className="input"
                              value={form.amPaId || ""}
                              onChange={(e) => {
                                const s = staff.find(
                                  (x) => x.id === e.target.value,
                                );
                                setForm((p) => ({
                                  ...p,
                                  amPaId: e.target.value,
                                  amPaName: s?.name || "",
                                }));
                              }}
                            >
                              <option value="">No PA</option>
                              {pickStaff(pas, form.amPaId).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {staffLabel(s)}
                                </option>
                              ))}
                            </select>
                          )}
                          <label className="flex items-center gap-1.5 mt-1 text-xs text-gray-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={form.isExternalAmPA || false}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  isExternalAmPA: e.target.checked,
                                  amPaId: "",
                                  amPaName: "",
                                }))
                              }
                              className="w-3 h-3 rounded"
                            />
                            External PA
                          </label>
                        </FormField>
                      </FormGrid>
                    </div>
                    <div className="p-3 bg-amber-50 dark:bg-amber-900/10 rounded-lg border border-amber-100 dark:border-amber-800 space-y-2">
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                        🌆 PM run — 0.5 days in allocation
                      </p>
                      <FormGrid cols={2}>
                        <FormField label="PM Driver">
                          {form.isExternalPmDriver ? (
                            <input
                              className="input"
                              value={form.pmDriverName || ""}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  pmDriverName: e.target.value,
                                  pmDriverId: "",
                                }))
                              }
                              placeholder="Type driver name…"
                            />
                          ) : (
                            <select
                              className="input"
                              value={form.pmDriverId}
                              onChange={(e) => {
                                const s = staff.find(
                                  (x) => x.id === e.target.value,
                                );
                                setForm((p) => ({
                                  ...p,
                                  pmDriverId: e.target.value,
                                  pmDriverName: s?.name || "",
                                }));
                              }}
                            >
                              <option value="">Select driver…</option>
                              {pickStaff(drivers, form.pmDriverId).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {staffLabel(s)}
                                </option>
                              ))}
                            </select>
                          )}
                          <label className="flex items-center gap-1.5 mt-1 text-xs text-gray-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={form.isExternalPmDriver || false}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  isExternalPmDriver: e.target.checked,
                                  pmDriverId: "",
                                  pmDriverName: "",
                                }))
                              }
                              className="w-3 h-3 rounded"
                            />
                            External driver
                          </label>
                        </FormField>
                        <FormField label="PM PA">
                          {form.isExternalPmPA ? (
                            <input
                              className="input"
                              value={form.pmPaName || ""}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  pmPaName: e.target.value,
                                  pmPaId: "",
                                }))
                              }
                              placeholder="Type PA name…"
                            />
                          ) : (
                            <select
                              className="input"
                              value={form.pmPaId || ""}
                              onChange={(e) => {
                                const s = staff.find(
                                  (x) => x.id === e.target.value,
                                );
                                setForm((p) => ({
                                  ...p,
                                  pmPaId: e.target.value,
                                  pmPaName: s?.name || "",
                                }));
                              }}
                            >
                              <option value="">No PA</option>
                              {pickStaff(pas, form.pmPaId).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {staffLabel(s)}
                                </option>
                              ))}
                            </select>
                          )}
                          <label className="flex items-center gap-1.5 mt-1 text-xs text-gray-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={form.isExternalPmPA || false}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  isExternalPmPA: e.target.checked,
                                  pmPaId: "",
                                  pmPaName: "",
                                }))
                              }
                              className="w-3 h-3 rounded"
                            />
                            External PA
                          </label>
                        </FormField>
                      </FormGrid>
                    </div>
                  </div>
                )}

                {/* Which weekday band this day takes (it can move) */}
                {(() => {
                  const r = routes.find((x) => x.id === form.routeId);
                  const bands = weekdayBands(r);
                  if (!bands.length || form.status === "no_run") return null;
                  const auto = bandDay(r, { ...form, rateBand: "" });
                  return (
                    <FormField label="Rate for this day">
                      <select
                        className="input w-full"
                        value={form.rateBand || ""}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, rateBand: e.target.value }))
                        }
                      >
                        <option value="">
                          Auto — {bandName(r, auto._band)}
                        </option>
                        {bands.map((b) => (
                          <option key={b.id} value={String(b.id)}>
                            {b.description || "Rate band"}
                          </option>
                        ))}
                        <option value="none">Standard rate</option>
                      </select>
                      {!form.rateBand && auto._moved && (
                        <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                          Moved here from {dayLabel(auto._moved)}, which didn't
                          run.
                        </p>
                      )}
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                        When a band's day doesn't run, its rate moves to the
                        nearest running day that week. Setting a day here turns
                        that off for the week.
                      </p>
                    </FormField>
                  );
                })()}

                {/* Pay for covers / external staff on this day */}
                {payItems(form).length > 0 && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/10 p-3 space-y-2">
                    <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                      Pay for this day
                      <span className="font-normal text-amber-700/80 dark:text-amber-400/80">
                        {payItems(form).some((it) => !it.regular)
                          ? " — their last price on this route, else the route rate"
                          : " — this day only"}
                      </span>
                    </p>
                    <FormGrid cols={2}>
                      {payItems(form).map((it) => (
                        <FormField
                          key={it.key}
                          label={`${it.label} (£)`}
                          hint={`${it.name || "—"} · ${it.from}`}
                        >
                          <input
                            className="input"
                            type="number"
                            step="0.01"
                            min="0"
                            value={payValue(form, it)}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                payRates: {
                                  ...(p.payRates || {}),
                                  [it.key]: e.target.value,
                                },
                                _payWho: {
                                  ...(p._payWho || {}),
                                  [it.key]: it.who,
                                },
                              }))
                            }
                          />
                        </FormField>
                      ))}
                    </FormGrid>
                  </div>
                )}

                {/* A one-off price for the regular driver or PA */}
                {canPrice(form).length > 0 && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {canPrice(form).map(([key, label, who]) => (
                      <button
                        key={key}
                        type="button"
                        className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline py-1"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            payRates: {
                              ...(p.payRates || {}),
                              [key]: r2(
                                dayDefaults(
                                  routes.find((x) => x.id === p.routeId) || {},
                                  p,
                                )[key],
                              ),
                            },
                            _payWho: { ...(p._payWho || {}), [key]: who },
                          }))
                        }
                      >
                        Different price today for{" "}
                        {cellName(who, "") || label.toLowerCase()}
                        {key === "driver" ? "" : ` (${label})`}
                      </button>
                    ))}
                  </div>
                )}

                {/* Children attendance */}
                {form.childrenAttendance?.length > 0 && (
                  <FormField label="Children">
                    <div className="space-y-2 mt-1">
                      {form.childrenAttendance.map((c) => (
                        <div
                          key={c.childId}
                          className={`p-2.5 rounded-lg border ${c.attended ? "bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-800" : "bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-800"}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                              {c.name}
                            </span>
                            <div className="flex gap-1 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  toggleChildAttendance(c.childId, true)
                                }
                                className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${c.attended ? "bg-green-600 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-green-100 dark:hover:bg-green-900/20"}`}
                              >
                                ✓ In
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleChildAttendance(c.childId, false)
                                }
                                className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${!c.attended ? "bg-red-600 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-red-100 dark:hover:bg-red-900/20"}`}
                              >
                                ✕ Absent
                              </button>
                            </div>
                          </div>
                          {!c.attended && (
                            <select
                              className="input mt-2 text-xs py-1"
                              value={c.absenceReason}
                              onChange={(e) =>
                                setChildAbsenceReason(c.childId, e.target.value)
                              }
                            >
                              <option value="">Select absence reason…</option>
                              <option value="sick">Sick</option>
                              <option value="holiday">Holiday</option>
                              <option value="school_closed">
                                School closed
                              </option>
                              <option value="other">Other</option>
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  </FormField>
                )}
              </>
            )}

            <FormField label="Notes">
              <input
                className="input"
                value={form.notes}
                onChange={f("notes")}
                placeholder="Any notes for this day…"
              />
            </FormField>
          </div>

          <ModalFooter>
            {!form._isNew && (
              <button className="btn-danger mr-auto" onClick={delCell}>
                Clear record
              </button>
            )}
            <button className="btn-secondary" onClick={closeCell}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveCell}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* ── Bulk assign modal ── */}
      {showBulkAssign &&
        bulkRoute &&
        (() => {
          const r = bulkRoute;
          const plan = bulkFrozen || bulkPlan();
          const planBy = Object.fromEntries(plan.map((p) => [p.date, p]));
          const count = (k) => plan.filter((p) => p.kind === k).length;
          const nNew = count("new");
          const nChange = count("change");
          const nSame = count("same");
          const nClear = count("clear");
          const toSave = bulkStatus === "clear" ? nClear : nNew + nChange;
          const needDriver = bulkStatus === "ran" || bulkStatus === "half_day";
          const isSplitChoice = bulkDriverId === "__split";
          const opDays = r.operationalDays || [1, 2, 3, 4, 5];
          const cols = [1, 2, 3, 4, 5, 6, 0].filter((d) =>
            d >= 1 && d <= 5 ? true : opDays.includes(d),
          );
          const colName = {
            1: "Mon",
            2: "Tue",
            3: "Wed",
            4: "Thu",
            5: "Fri",
            6: "Sat",
            0: "Sun",
          };
          // The month as weeks, Monday first
          const weeks = [];
          getAllDays(month, year).forEach((d) => {
            if (!cols.includes(d.getDay())) return;
            const mon = new Date(d);
            mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
            const wk = dateKey(mon);
            let row = weeks.find((w) => w.key === wk);
            if (!row) weeks.push((row = { key: wk, days: {} }));
            row.days[d.getDay()] = d;
          });
          const toggle = (keys) =>
            setBulkDates((prev) => {
              const allOn = keys.every((k) => prev.includes(k));
              return allOn
                ? prev.filter((k) => !keys.includes(k))
                : [...new Set([...prev, ...keys])];
            });
          const dayName = (k) => {
            const d = new Date(k);
            return `${colName[d.getDay()]} ${d.getDate()}`;
          };
          const resultText =
            bulkStatus === "clear"
              ? "cleared"
              : bulkStatus === "no_run"
                ? `No run · ${NO_RUN_REASONS.find((x) => x.value === bulkReason)?.label || ""}`
                : `${bulkStatus === "half_day" ? "Half day" : "Ran"} · ${
                    bulkDriverId === "__keep"
                      ? "each day's driver"
                      : isSplitChoice
                        ? "regular AM/PM staff"
                        : cellName(bulkDriverId, "")
                  }${
                    isSplitChoice
                      ? ""
                      : ` · ${
                          bulkPaId === "__keep"
                            ? "PA kept"
                            : bulkPaId === "__regular"
                              ? "regular PA"
                              : bulkPaId === "__none"
                                ? "no PA"
                                : `PA ${cellName(bulkPaId, "")}`
                        }`
                  }`;
          const changes = plan.filter(
            (p) => p.kind === "change" || p.kind === "clear",
          );
          return (
            <Modal
              title={`Bulk assign — Route ${r.number}`}
              onClose={() => setShowBulkAssign(false)}
              size="lg"
            >
              <div className="space-y-4">
                {/* What to set */}
                <div>
                  <p className="label mb-1.5">Status</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      ["ran", "Ran"],
                      ["half_day", "Half day"],
                      ["no_run", "Did not run"],
                      ["clear", "Clear records"],
                    ].map(([v, l]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setBulkStatus(v)}
                        aria-pressed={bulkStatus === v}
                        className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${
                          bulkStatus === v
                            ? v === "clear"
                              ? "bg-red-600 border-red-600 text-white"
                              : "bg-blue-600 border-blue-600 text-white"
                            : "border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-blue-400"
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>

                {needDriver && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label="Driver">
                      <select
                        className="input"
                        value={bulkDriverId}
                        onChange={(e) => setBulkDriverId(e.target.value)}
                      >
                        <option value="">Select driver…</option>
                        {r.splitStaff && (
                          <option value="__split">Regular AM/PM staff</option>
                        )}
                        <option value="__keep">Keep each day's driver</option>
                        {pickStaff(drivers, bulkDriverId).map((s) => (
                          <option key={s.id} value={s.id}>
                            {staffLabel(s)}
                            {s.id === r.primaryDriverId ? " (regular)" : ""}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    {isSplitChoice ? (
                      <div className="muted text-xs sm:pt-7">
                        AM and PM drivers and PAs are set to the route's
                        regulars.
                      </div>
                    ) : (
                      <FormField label="PA">
                        <select
                          className="input"
                          value={bulkPaId}
                          onChange={(e) => setBulkPaId(e.target.value)}
                        >
                          <option value="__keep">Keep each day's PA</option>
                          {r.primaryPAId && (
                            <option value="__regular">
                              {cellName(r.primaryPAId, "")} (regular)
                            </option>
                          )}
                          <option value="__none">No PA</option>
                          {pickStaff(pas, bulkPaId)
                            .filter((s) => s.id !== r.primaryPAId)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {staffLabel(s)}
                              </option>
                            ))}
                        </select>
                      </FormField>
                    )}
                  </div>
                )}

                {bulkStatus === "no_run" && (
                  <div className="space-y-2">
                    <FormField label="Reason">
                      <select
                        className="input"
                        value={bulkReason}
                        onChange={(e) => setBulkReason(e.target.value)}
                      >
                        {NO_RUN_REASONS.filter(
                          (x) => x.value !== "non_operational",
                        ).map((x) => (
                          <option key={x.value} value={x.value}>
                            {x.label}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    {HOLIDAY_NO_RUN.includes(bulkReason) && (
                      <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={bulkHolToCal}
                          onChange={(e) => setBulkHolToCal(e.target.checked)}
                        />
                        Also add these days to the Holiday Calendar for this
                        route
                      </label>
                    )}
                  </div>
                )}

                {needDriver &&
                  bulkDriverId &&
                  !["__keep", "__split"].includes(bulkDriverId) &&
                  bulkDriverId !== r.primaryDriverId && (
                    <div className="alert-warn text-xs text-amber-700 dark:text-amber-400">
                      {cellName(bulkDriverId, "")} will be the cover driver on
                      the selected days. Their price is their last one on this
                      rate, or the route rate. You can change it on each day.
                    </div>
                  )}

                {/* Days */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <p className="label">Days · {bulkDates.length} selected</p>
                    <div className="flex gap-1.5">
                      {[
                        [
                          "Empty days",
                          () =>
                            setBulkDates(
                              bulkDays(r).filter((k) => !getAtt(k, r.id)),
                            ),
                        ],
                        ["All", () => setBulkDates(bulkDays(r))],
                        ["None", () => setBulkDates([])],
                      ].map(([l, fn]) => (
                        <button
                          key={l}
                          type="button"
                          onClick={fn}
                          className="px-2 py-1 rounded-md text-xs border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-blue-400"
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div
                    className="grid gap-1"
                    style={{
                      gridTemplateColumns: `1.75rem repeat(${cols.length}, minmax(0, 1fr))`,
                    }}
                  >
                    <div />
                    {cols.map((c) => (
                      <div
                        key={c}
                        className="text-center text-[11px] text-gray-500 dark:text-gray-400"
                      >
                        {colName[c]}
                      </div>
                    ))}
                    {weeks.map((w) => {
                      const wkKeys = Object.values(w.days)
                        .filter((d) => bulkCanPick(d, r))
                        .map((d) => dateKey(d));
                      return (
                        <Fragment key={w.key}>
                          <button
                            type="button"
                            title="Select this week"
                            disabled={wkKeys.length === 0}
                            onClick={() => toggle(wkKeys)}
                            className="text-[10px] rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 disabled:text-gray-300 dark:disabled:text-gray-600"
                          >
                            Wk
                          </button>
                          {cols.map((c) => {
                            const d = w.days[c];
                            if (!d) return <div key={c} />;
                            const k = dateKey(d);
                            if (!bulkCanPick(d, r))
                              return (
                                <div
                                  key={c}
                                  className="rounded-lg border border-dashed border-gray-200 dark:border-gray-700 p-1.5 text-gray-400 dark:text-gray-500"
                                >
                                  <div className="text-xs font-medium">
                                    {d.getDate()}
                                  </div>
                                  <div className="text-[10px] truncate">
                                    {isHoliday(d, r.id)
                                      ? HOL_LABEL[getHolidayType(d, r.id)] ||
                                        "Holiday"
                                      : offRun(d, r) || "Not run"}
                                  </div>
                                </div>
                              );
                            const p = planBy[k];
                            // From the plan, so it holds still while saving
                            const att = p
                              ? p.existing || null
                              : getAtt(d, r.id);
                            const on = bulkDates.includes(k);
                            const price = bulkPrice(att);
                            const paNm =
                              att && !att.isSplitRun && att.status !== "no_run"
                                ? att.isExternalPA
                                  ? att.externalPAName?.split(" ")[0]
                                  : cellName(att.paId, att.paName)
                                : "";
                            return (
                              <button
                                key={c}
                                type="button"
                                aria-pressed={on}
                                onClick={() => toggle([k])}
                                className={`rounded-lg p-1.5 text-left min-w-0 transition-colors ${
                                  on
                                    ? "border-2 border-blue-500 bg-blue-50 dark:bg-blue-900/30"
                                    : "border border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-700"
                                }`}
                              >
                                <div className="text-xs font-medium text-gray-800 dark:text-gray-100">
                                  {d.getDate()}
                                </div>
                                {att ? (
                                  <div
                                    className={`mt-0.5 text-[10px] leading-tight rounded px-1 truncate border ${STATUS_STYLE[getCellStatus(att)] || ""}`}
                                    title={`${bulkLabel(att)}${price ? ` ${price}` : ""}${paNm ? ` + ${paNm}` : ""}`}
                                  >
                                    {bulkLabel(att)}
                                    {price ? ` ${price}` : ""}
                                  </div>
                                ) : (
                                  <div className="mt-0.5 text-[10px] text-gray-400 dark:text-gray-500">
                                    empty
                                  </div>
                                )}
                                {paNm && (
                                  <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                                    + {paNm}
                                  </div>
                                )}
                                {on && p && p.kind !== "same" && (
                                  <div className="text-[10px] font-medium text-blue-700 dark:text-blue-300 truncate">
                                    →{" "}
                                    {p.kind === "clear"
                                      ? "clear"
                                      : `${bulkLabel(p.rec)}${bulkPrice(p.rec) ? ` ${bulkPrice(p.rec)}` : ""}`}
                                  </div>
                                )}
                                {on && p?.kind === "same" && (
                                  <div className="text-[10px] text-gray-400 dark:text-gray-500">
                                    no change
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* What will happen */}
                {bulkDates.length > 0 && (
                  <div
                    className="rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-sm text-gray-700 dark:text-gray-300"
                    aria-live="polite"
                  >
                    {toSave === 0 ? (
                      <span>
                        The selected days already match — nothing to change.
                      </span>
                    ) : bulkStatus === "clear" ? (
                      <span>
                        {nClear} day{nClear !== 1 ? "s" : ""} will be cleared.
                      </span>
                    ) : (
                      <span>
                        {toSave} day{toSave !== 1 ? "s" : ""} will be set to{" "}
                        <span className="font-medium">{resultText}</span>
                        {" — "}
                        {[
                          nNew && `${nNew} empty`,
                          nChange && `${nChange} changed`,
                          nSame && `${nSame} already right`,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                        .
                      </span>
                    )}
                    {changes.length > 0 && (
                      <ul className="mt-1 text-xs text-gray-600 dark:text-gray-400 space-y-0.5">
                        {changes.slice(0, 5).map((p) => (
                          <li key={p.date}>
                            {dayName(p.date)}: {bulkLabel(p.existing)}
                            {bulkPrice(p.existing)
                              ? ` ${bulkPrice(p.existing)}`
                              : ""}{" "}
                            →{" "}
                            {p.kind === "clear"
                              ? "cleared"
                              : `${bulkLabel(p.rec)}${bulkPrice(p.rec) ? ` ${bulkPrice(p.rec)}` : ""}`}
                          </li>
                        ))}
                        {changes.length > 5 && (
                          <li>…and {changes.length - 5} more</li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <ModalFooter>
                <button
                  className="btn-secondary"
                  onClick={() => setShowBulkAssign(false)}
                >
                  Cancel
                </button>
                <button
                  className={
                    bulkStatus === "clear" ? "btn-danger" : "btn-primary"
                  }
                  onClick={applyBulkAssign}
                  disabled={
                    !!bulkFrozen ||
                    bulkDates.length === 0 ||
                    toSave === 0 ||
                    (needDriver && !bulkDriverId)
                  }
                >
                  {bulkStatus === "clear" ? "Clear" : "Apply to"} {toSave} day
                  {toSave !== 1 ? "s" : ""}
                </button>
              </ModalFooter>
            </Modal>
          );
        })()}

      {/* ── Context menu ── */}
      {contextMenu && (
        <>
          {/* Backdrop to close */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setContextMenu(null)}
          />
          <div
            className="fixed z-50 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl py-1 min-w-[180px]"
            // Keep the menu on screen near the edges (phones especially)
            style={{
              top: Math.max(
                8,
                Math.min(contextMenu.y, window.innerHeight - 280),
              ),
              left: Math.max(
                8,
                Math.min(contextMenu.x, window.innerWidth - 200),
              ),
            }}
          >
            {/* Copy option — only if cell has data */}
            {contextMenu.att ? (
              <>
                <button
                  className="w-full text-left px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2"
                  onClick={() => {
                    setClipboard(contextMenu.att);
                    setContextMenu(null);
                  }}
                >
                  <span>📋</span> Copy this record
                </button>
                <div className="border-t border-gray-100 dark:border-gray-700 my-1" />
              </>
            ) : (
              <div className="px-4 py-2 text-xs text-gray-400 dark:text-gray-500">
                No record to copy
              </div>
            )}

            {/* Paste options — only if clipboard has data */}
            {clipboard &&
              !isHoliday(contextMenu.date, contextMenu.route.id) &&
              !isNonOperational(contextMenu.date, contextMenu.route.id) && (
                <>
                  <button
                    className="w-full text-left px-4 py-2.5 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 flex items-center gap-2"
                    onClick={() => {
                      pasteRecord(
                        contextMenu.date,
                        contextMenu.route,
                        clipboard,
                      );
                      setContextMenu(null);
                    }}
                  >
                    <span>📌</span> Paste here
                  </button>
                  <button
                    className="w-full text-left px-4 py-2.5 text-sm text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 flex items-center gap-2"
                    onClick={async () => {
                      // Paste to all remaining days below in this route column
                      const currentDateKey = dateKey(contextMenu.date);
                      const remainingDays = workingDays.filter((d) => {
                        if (dateKey(d) <= currentDateKey) return false;
                        if (isHoliday(d, contextMenu.route.id)) return false;
                        if (isNonOperational(d, contextMenu.route.id))
                          return false;
                        return true;
                      });
                      if (remainingDays.length === 0) {
                        toast.info("No more days below in this month.");
                        setContextMenu(null);
                        return;
                      }
                      const confirmed = await showConfirm({
                        title: `Paste to ${remainingDays.length} remaining days?`,
                        message:
                          "This will overwrite existing records in this route column.",
                        type: "info",
                        confirmLabel: "Paste all",
                      });
                      if (!confirmed) {
                        setContextMenu(null);
                        return;
                      }
                      // Build all records at once
                      let updated = [...attendance];
                      remainingDays.forEach((d) => {
                        const existing = updated.find(
                          (a) =>
                            a.date === dateKey(d) &&
                            a.routeId === contextMenu.route.id,
                        );
                        const routePupils = pupils.filter(
                          (p) =>
                            p.routeId === contextMenu.route.id &&
                            p.status === "active",
                        );
                        const record = {
                          id: existing?.id || uid(),
                          month,
                          year,
                          date: dateKey(d),
                          routeId: contextMenu.route.id,
                          routeNumber: contextMenu.route.number,
                          status: clipboard.status,
                          daysValue: clipboard.daysValue ?? 1,
                          driverId: clipboard.driverId,
                          driverName: clipboard.driverName,
                          isCoverDriver: clipboard.isCoverDriver,
                          isSplitRun: clipboard.isSplitRun,
                          amDriverId: clipboard.amDriverId,
                          amDriverName: clipboard.amDriverName,
                          pmDriverId: clipboard.pmDriverId,
                          pmDriverName: clipboard.pmDriverName,
                          amPaId: clipboard.amPaId,
                          amPaName: clipboard.amPaName,
                          pmPaId: clipboard.pmPaId,
                          pmPaName: clipboard.pmPaName,
                          isExternalDriver: clipboard.isExternalDriver,
                          externalDriverName: clipboard.externalDriverName,
                          isExternalPA: clipboard.isExternalPA,
                          externalPAName: clipboard.externalPAName,
                          paId: clipboard.paId,
                          paName: clipboard.paName,
                          isCoverPA: clipboard.isCoverPA,
                          noRunReason: clipboard.noRunReason,
                          notes: existing?.notes || "",
                          payRates: pastedPay(
                            clipboard,
                            contextMenu.route,
                            dateKey(d),
                          ),
                          childrenAttendance:
                            existing?.childrenAttendance ||
                            routePupils.map((p) => ({
                              childId: p.id,
                              name: `${p.firstName} ${p.lastName}`,
                              attended: true,
                              absenceReason: "",
                            })),
                          createdAt: existing?.createdAt || Date.now(),
                        };
                        if (existing) {
                          updated = updated.map((a) =>
                            a.id === existing.id ? record : a,
                          );
                        } else {
                          updated.push(record);
                        }
                      });
                      setAttendance(updated);
                      setContextMenu(null);
                    }}
                  >
                    <span>⬇</span> Paste to all days below
                  </button>
                </>
              )}

            {/* Clipboard status */}
            {clipboard && (
              <div className="px-4 py-2 text-xs text-gray-400 dark:text-gray-500 border-t border-gray-100 dark:border-gray-700 mt-1">
                Clipboard:{" "}
                {clipboard.isExternalDriver
                  ? clipboard.externalDriverName
                  : cellName(clipboard.driverId, clipboard.driverName)}{" "}
                — {clipboard.status}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
