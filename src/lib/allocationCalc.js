// ── Allocations from attendance ──────────────────────────────────────────────
// One calculation, used by Attendance (generate, and keep allocations up to
// date when the register changes) and by Allocations (add, update, and the
// "out of date" check), so they always agree.
//
//   calcAllocation()    attendance → the allocation it should be
//   allocationDrift()   what differs between an allocation and attendance
//   updateAllocation()  bring an allocation up to date, keeping your rates,
//                       extras and notes (only days and amounts change)

import { uid, paDaysFromAttendance, routeRunsOn } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Attendance records that count for a route in a month (run days only —
 *  not no-runs, not days the route doesn't operate, not before its first run
 *  day or after its last) */
export const routeMonthRecords = (attendance, route, month, year) => {
  const opDays = route.operationalDays || [1, 2, 3, 4, 5];
  const days = attendance.filter(
    (a) =>
      a.routeId === route.id &&
      opDays.includes(new Date(a.date).getDay()) &&
      routeRunsOn(route, a.date),
  );
  // Weekday bands follow the child when their day doesn't run
  return withBandDays(route, days).filter(
    (a) => a.month === month && a.year === year && a.status !== "no_run",
  );
};

// ── Pay rates on a date, with rate bands ────────────────────────────────────
// A band that isn't "extra" replaces the route's pay from a date (effective
// from) or on some weekdays. Bands can set the driver's pay, the PA's, or both.

const toNum = (v) =>
  v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
const bandPay = (b, role) => toNum(role === "pa" ? b.paRate : b.driverRate);
const baseDay = (route, role) =>
  Number(role === "pa" ? route.paPayRate : route.driverDailyRate) || 0;

/** True when the route has bands that change someone's pay on some days */
export const hasPayBands = (route) =>
  (route.rateBands || []).some(
    (b) =>
      !b.isAdditive &&
      (b.effectiveFrom || b.dayOfWeek?.length > 0) &&
      (bandPay(b, "driver") != null || bandPay(b, "pa") != null),
  );

// ── Weekday bands that move ─────────────────────────────────────────────────
// A weekday band (e.g. "Ben Mon & Fri" — an extra child on those days) is
// about the child, not the calendar: when its day doesn't run that week (an
// INSET day, a closure), the child travels on the nearest day that does
// (Mon → Tue, Fri → Thu) and that day takes the band. Worked out from the
// week's register, so it doesn't matter how or when the days were marked.
// A day can also be set by hand (attendance.rateBand): a band's id = use it,
// "none" = standard rate.

// The Holiday Calendar, set by AppContext, so a closed day counts as "didn't
// run" even when nobody has marked it in the register. Kept here rather than
// passed in, so every page works out the same days.
let calendar = [];
export const setHolidayCalendar = (holidays) => {
  calendar = holidays || [];
};

/** Bands that apply on weekdays, every month (no start date) */
export const weekdayBands = (route) =>
  (route?.rateBands || []).filter(
    (b) => !b.isAdditive && !b.effectiveFrom && b.dayOfWeek?.length > 0,
  );

const usualBand = (route, date) => {
  const dow = new Date(date).getDay();
  return (
    weekdayBands(route).find((b) => (b.dayOfWeek || []).includes(dow)) || null
  );
};
const weekKey = (date) => {
  const d = new Date(`${date.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

/**
 * Records with the weekday band each day really uses: _band = band id or
 * "none"; _moved = the date the band moved from. A week where any day was
 * set by hand is left as marked (no automatic moves). Pass the route's
 * records for whole weeks, no-runs included.
 */
export function withBandDays(route, records) {
  const bands = weekdayBands(route);
  if (!bands.length || !records?.length) return records;
  // Closed days with nothing in the register, on a day a band applies
  const marked = new Set(records.map((a) => a.date));
  const opDays = route.operationalDays || [1, 2, 3, 4, 5];
  const closed = calendar
    .filter(
      (h) =>
        (h.allRoutes || h.routeIds?.includes(route.id)) &&
        !marked.has(h.date) &&
        opDays.includes(new Date(h.date).getDay()) &&
        routeRunsOn(route, h.date) &&
        usualBand(route, h.date),
    )
    .map((h) => ({ date: h.date, status: "no_run", _closed: true }));
  const out = [...records, ...closed].map((a) => {
    const usual = usualBand(route, a.date);
    return {
      ...a,
      _band:
        a.rateBand ||
        (usual && a.status !== "no_run" ? String(usual.id) : "none"),
    };
  });
  const byWeek = new Map();
  out.forEach((a) => {
    const k = weekKey(a.date);
    byWeek.set(k, [...(byWeek.get(k) || []), a]);
  });
  byWeek.forEach((week) => {
    if (week.some((a) => a.rateBand)) return;
    week
      .filter((a) => a.status === "no_run" && usualBand(route, a.date))
      .sort((x, y) => (x.date < y.date ? -1 : 1))
      .forEach((m) => {
        const id = String(usualBand(route, m.date).id);
        const gap = (a) => Math.abs(new Date(a.date) - new Date(m.date));
        const target = week
          .filter((a) => a.status !== "no_run" && a._band === "none")
          // Nearest running day; on a tie the earlier one
          .sort((x, y) => gap(x) - gap(y) || (x.date < y.date ? -1 : 1))[0];
        if (target) {
          target._band = id;
          target._moved = m.date;
        }
      });
  });
  return out.filter((a) => !a._closed);
}

/**
 * A whole day's pay for a role ("driver" | "pa") on a route: the latest
 * dated band in force, else the weekday band that day uses, else the
 * route's rate. `day` is a date, or a record from withBandDays (its _band).
 */
export function rateOn(route, day, role = "driver") {
  const date = typeof day === "string" ? day : day?.date;
  const bands = (route.rateBands || []).filter(
    (b) => !b.isAdditive && bandPay(b, role) != null,
  );
  const dated = bands
    .filter((b) => b.effectiveFrom && b.effectiveFrom <= date)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
  if (dated) return bandPay(dated, role);
  const set = typeof day === "object" ? day?._band : undefined;
  const wd =
    set === "none"
      ? null
      : set
        ? bands.find((b) => String(b.id) === set && !b.effectiveFrom)
        : bands.find(
            (b) =>
              !b.effectiveFrom &&
              (b.dayOfWeek || []).includes(new Date(date).getDay()),
          );
  if (wd) return bandPay(wd, role);
  return baseDay(route, role);
}

/**
 * Half a day's pay (leg "am" | "pm") on a date. A split route's own AM/PM
 * rates are scaled by any band; otherwise half the day rate.
 */
export function legRateOn(route, date, role, leg) {
  const day = rateOn(route, date, role);
  const set = route.splitStaff
    ? toNum(route[`${leg}${role === "pa" ? "Pa" : "Driver"}Rate`])
    : null;
  if (set == null) return day / 2;
  const base = baseDay(route, role);
  return base > 0 ? r2((set * day) / base) : day / 2;
}

/**
 * The allocation attendance says a route should have for a month.
 * Returns the allocation's fields (no id / createdAt), or null when nobody
 * drove it. records: routeMonthRecords(...).
 */
function calcBase({ route, records, staff = [], month, year }) {
  const opRecords = records;
  if (!opRecords.length) return null;

  const totalDays = opRecords.reduce((s, a) => s + (a.daysValue ?? 1), 0);

  // ── Days per driver ──
  const driverDays = {};
  const addDays = (key, info, days) => {
    if (!key) return;
    if (!driverDays[key]) driverDays[key] = { ...info, days: 0 };
    driverDays[key].days += days;
  };
  opRecords.forEach((a) => {
    // Split run: full day, split 0.5 each between AM and PM drivers
    if (a.isSplitRun) {
      const amKey = a.amDriverId || a.amDriverName || null;
      const pmKey = a.pmDriverId || a.pmDriverName || null;
      const am = {
        driverId: a.amDriverId || "",
        name: a.amDriverName || "",
        isCover: false,
        isExternal: !a.amDriverId,
      };
      if (amKey) addDays(amKey, am, 0.5);
      if (pmKey && pmKey !== amKey)
        addDays(
          pmKey,
          {
            driverId: a.pmDriverId || "",
            name: a.pmDriverName || "",
            isCover: true,
            isExternal: !a.pmDriverId,
          },
          0.5,
        );
      // AM did both halves (PM left empty, or the same person)
      else if (amKey) addDays(amKey, am, 0.5);
      return;
    }
    // Everyone else, including half days (0.5). External drivers count too.
    const key =
      a.driverId ||
      (a.isExternalDriver ? a.externalDriverName : null) ||
      a.driverName ||
      null;
    addDays(
      key,
      {
        driverId: a.driverId || "",
        name: a.isExternalDriver ? a.externalDriverName : a.driverName || "",
        isCover: a.isCoverDriver,
        isExternal: a.isExternalDriver || !a.driverId,
      },
      a.status === "half_day" ? 0.5 : (a.daysValue ?? 1),
    );
  });

  // ── Regular = the route's primary driver ──
  // When they did no days at all that month (away all month), nobody is
  // promoted in their place: everyone who drove is a cover, each at their
  // own price. Only a route with no primary driver set takes whoever did
  // most days.
  const driverArr = Object.values(driverDays);
  const byMost = [...driverArr].sort((a, b) => b.days - a.days)[0];
  const own =
    route.primaryDriverId &&
    driverArr.find((d) => d.driverId === route.primaryDriverId);
  const away = !!route.primaryDriverId && !own && driverArr.length > 0;
  const regular =
    own ||
    (away
      ? {
          driverId: route.primaryDriverId,
          name: staff.find((s) => s.id === route.primaryDriverId)?.name || "",
          days: 0,
          isExternal: false,
        }
      : byMost);
  if (!regular) return null;

  const baseRate = route.driverDailyRate || 0;

  // ── Regular driver's pay, with rate bands ──
  const dayBand = (route.rateBands || []).find(
    (b) => !b.isAdditive && !b.effectiveFrom,
  );
  // Days the regular driver did on each record (split runs count halves)
  const regularShare = (a) => {
    if (a.isSplitRun)
      return (
        (a.amDriverId === regular.driverId ? 0.5 : 0) +
        (a.pmDriverId === regular.driverId ? 0.5 : 0)
      );
    return a.driverId === regular.driverId ? (a.daysValue ?? 1) : 0;
  };

  let regularRate = baseRate;
  let regularAmount = r2(regular.days * regularRate);
  let rateNote = "";
  let hasRateSplit = false;
  // A price recorded on the day for the main driver is what they're paid.
  // It happens when the route's own driver didn't run it that month: whoever
  // did most days becomes the main driver, but on the register they're a
  // cover with their own price (e.g. £105 on a £100 route).
  // On a split day it's the price for the half (or halves) they did.
  const regularPrice = (a) => {
    if (!regular.driverId) return null;
    if (!a.isSplitRun)
      return a.driverId === regular.driverId ? dayPrice(a, "driver") : null;
    const legs = [
      ["amDriver", a.amDriverId],
      [
        "pmDriver",
        a.pmDriverId || a.pmDriverName ? a.pmDriverId : a.amDriverId,
      ],
    ].filter(([, id]) => id === regular.driverId);
    const prices = legs.map(([k]) => dayPrice(a, k));
    if (!prices.some((p) => p != null)) return null;
    // A half without its own price is at the route rate for a half
    const half = rateOn(route, a, "driver") / 2;
    return prices.reduce((s, p) => s + (p != null ? p : half), 0);
  };
  const regularPriced = opRecords.some((a) => regularPrice(a) != null);
  if ((hasPayBands(route) || regularPriced) && regular.driverId) {
    // Each day at its recorded price, else the rate in force on it
    const byRate = new Map();
    opRecords.forEach((a) => {
      const d = regularShare(a);
      if (!d) return;
      const p = regularPrice(a);
      const rt = p != null ? r2(p / d) : rateOn(route, a, "driver");
      byRate.set(rt, (byRate.get(rt) || 0) + d);
    });
    regularAmount = r2([...byRate].reduce((s, [rt, d]) => s + rt * d, 0));
    if (byRate.size === 1) regularRate = [...byRate.keys()][0];
    else if (byRate.size > 1) {
      hasRateSplit = true;
      rateNote = `${regularPriced ? "Day rates" : "Rate bands"}: ${[...byRate].map(([rt, d]) => `${d}d × £${rt}`).join(" + ")} = £${regularAmount}`;
    }
  } else if (
    dayBand &&
    !(dayBand.dayOfWeek?.length > 0) &&
    toNum(dayBand.driverRate) != null
  ) {
    hasRateSplit = true;
    rateNote = `Day-specific rate band "${dayBand.description}" (£${dayBand.driverRate}/day for some days) — review and adjust owed amount.`;
  }

  // ── Cover drivers (rate defaults to the regular rate — edit if different) ──
  const coverEntries = driverArr
    .filter((d) => d !== regular)
    .map((c) => ({
      id: uid(),
      staffId: c.driverId || "",
      staffName: c.name || staff.find((s) => s.id === c.driverId)?.name || "",
      days: c.days,
      rate: baseRate,
      amount: r2(c.days * baseRate),
      isExternal: c.isExternal || !c.driverId,
    }));

  // ── PA: the route's PA is the regular; any other PA is a cover PA ──
  const primaryPAId = route.primaryPAId;
  const primaryPA = primaryPAId
    ? staff.find((s) => s.id === primaryPAId)
    : null;
  const paPayRate = route.paPayRate || 0;
  const paSplit = primaryPAId ? paDaysFromAttendance(opRecords) : [];
  const regularPA = paSplit.find((p) => p.staffId === primaryPAId);
  const paDays = regularPA?.days || 0;
  // Regular PA's pay, with rate bands (days counted as PA days are)
  let paRate = paPayRate;
  let paAmount = r2(paDays * paPayRate);
  // …and any price recorded on the day for them (a one-off)
  const paPriced =
    !!primaryPAId &&
    opRecords.some((a) =>
      dayUnits(a).some(
        (u) => u.role === "pa" && u.staffId === primaryPAId && u.price != null,
      ),
    );
  if (primaryPAId && (hasPayBands(route) || paPriced)) {
    const byRate = new Map();
    opRecords.forEach((a) =>
      dayUnits(a)
        .filter((u) => u.role === "pa" && u.staffId === primaryPAId)
        .forEach((u) => {
          const rt =
            u.price != null ? r2(u.price / u.days) : rateOn(route, a, "pa");
          byRate.set(rt, (byRate.get(rt) || 0) + u.days);
        }),
    );
    paAmount = r2([...byRate].reduce((s, [rt, d]) => s + rt * d, 0));
    if (byRate.size === 1) paRate = [...byRate.keys()][0];
    else if (byRate.size > 1) {
      hasRateSplit = true;
      const note = `${paPriced ? "PA day rates" : "PA rate bands"}: ${[...byRate].map(([rt, d]) => `${d}d × £${rt}`).join(" + ")} = £${paAmount}`;
      rateNote = rateNote ? `${rateNote}. ${note}` : note;
    }
  }
  const paCoverEntries = paSplit
    .filter((p) => p !== regularPA)
    .map((p) => ({
      id: uid(),
      staffId: p.staffId || "",
      staffName: p.name || staff.find((s) => s.id === p.staffId)?.name || "",
      days: p.days,
      rate: paPayRate,
      amount: r2(p.days * paPayRate),
      isExternal: p.isExternal,
      role: "pa",
    }));

  const firstCover = coverEntries[0];
  return {
    routeId: route.id,
    routeNumber: route.number,
    routeName: route.name,
    month,
    year,
    totalDays,
    regularStaffId: regular.driverId,
    // Kept for working out covers when the main driver has no staff record
    // (an external driver, or days recorded by name) — not saved
    regularName: regular.name || "",
    regularDays: regular.days,
    regularRate,
    regularAmount,
    // Legacy single-cover fields, kept in step with the first cover entry
    tempStaffId: firstCover?.staffId || null,
    tempStaffName: firstCover?.staffName || "",
    tempDays: firstCover?.days || 0,
    tempRate: firstCover?.rate || 0,
    tempAmount: firstCover?.amount || 0,
    coverEntries: [...coverEntries, ...paCoverEntries],
    absenceReason: "",
    notes: [
      "Auto-generated from attendance register",
      away && "Regular driver away all month — covered by others",
      rateNote,
    ]
      .filter(Boolean)
      .join(". "),
    paStaffId: primaryPAId || null,
    paStaffName: primaryPA?.name || "",
    paDays,
    paRate,
    paAmount,
    additiveEntries: [],
    hasRateSplit,
  };
}

// ── Split AM/PM staff and prices recorded on the day ────────────────────────
// A route can have different regular staff for the PM half (route.splitStaff),
// each half with its own pay. A cover or external person's pay can be recorded
// on the day (attendance.payRates: driver / pa for a whole day, amDriver /
// pmDriver / amPa / pmPa for a half). Without either, the allocation is
// exactly what calcBase gives.

const num = (v) =>
  v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
const dayPrice = (a, key) => num(a.payRates?.[key]);
const hasDayPrices = (records) =>
  records.some(
    (a) => a.payRates && Object.values(a.payRates).some((v) => num(v) != null),
  );

/** The pieces of work on one day: { role, leg, staffId, name, isExternal,
 *  days, price } — leg "day" | "am" | "pm"; price = recorded pay or null */
export function dayUnits(a) {
  const out = [];
  const push = (role, leg, staffId, name, isExternal, days, price) => {
    if (!staffId && !name) return;
    out.push({
      date: a.date,
      _band: a._band,
      role,
      leg,
      staffId: staffId || "",
      name: name || "",
      isExternal: !!isExternal || !staffId,
      days,
      price,
    });
  };
  if (a.isSplitRun) {
    const pmSet = a.pmDriverId || a.pmDriverName;
    push(
      "driver",
      "am",
      a.amDriverId,
      a.amDriverName,
      false,
      0.5,
      dayPrice(a, "amDriver"),
    );
    push(
      "driver",
      "pm",
      pmSet ? a.pmDriverId : a.amDriverId,
      pmSet ? a.pmDriverName : a.amDriverName,
      false,
      0.5,
      dayPrice(a, "pmDriver"),
    );
    push("pa", "am", a.amPaId, a.amPaName, false, 0.5, dayPrice(a, "amPa"));
    push("pa", "pm", a.pmPaId, a.pmPaName, false, 0.5, dayPrice(a, "pmPa"));
    return out;
  }
  const days = a.status === "half_day" ? 0.5 : (a.daysValue ?? 1);
  push(
    "driver",
    "day",
    a.driverId,
    a.isExternalDriver ? a.externalDriverName : a.driverName,
    a.isExternalDriver,
    days,
    dayPrice(a, "driver"),
  );
  const paDays = a.daysValue ?? 1;
  if (a.paId)
    push("pa", "day", a.paId, a.paName, false, paDays, dayPrice(a, "pa"));
  else if (a.isExternalPA && a.externalPAName)
    push("pa", "day", null, a.externalPAName, true, paDays, dayPrice(a, "pa"));
  else if (a.paName)
    push("pa", "day", null, a.paName, false, paDays, dayPrice(a, "pa"));
  return out;
}

/** Groups units into allocation lines: one per person, role, kind and rate */
function toLines(units, staff) {
  const lines = new Map();
  units.forEach((u) => {
    const amount = u.amount;
    const rate = u.days > 0 ? r2(amount / u.days) : 0;
    const k = `${personKey(u.role, u.staffId, u.name)}|${u.kind}|${rate}|${u.priced ? 1 : 0}`;
    const cur = lines.get(k) || {
      id: uid(),
      staffId: u.staffId,
      staffName: u.name || staff.find((s) => s.id === u.staffId)?.name || "",
      days: 0,
      rate,
      amount: 0,
      isExternal: u.isExternal,
      ...(u.role === "pa" ? { role: "pa" } : {}),
      ...(u.kind !== "cover" ? { kind: u.kind } : {}),
      ...(u.priced ? { priced: true } : {}),
    };
    cur.days += u.days;
    lines.set(k, cur);
  });
  return [...lines.values()].map((c) => ({
    ...c,
    amount: r2(c.days * c.rate),
  }));
}

const legacyCover = (coverEntries) => {
  const first = coverEntries.find((c) => c.role !== "pa");
  return {
    tempStaffId: first?.staffId || null,
    tempStaffName: first?.staffName || "",
    tempDays: first?.days || 0,
    tempRate: first?.rate || 0,
    tempAmount: first?.amount || 0,
  };
};

/** One-person route with prices recorded on some days: only covers change */
function withDayPrices({ route, records, staff }, base) {
  // The main driver, by staff record or — with none (an external driver, or
  // days recorded by name) — by name. Their days aren't covers.
  const regKey = personKey("driver", base.regularStaffId, base.regularName);
  const units = [];
  records.forEach((a) =>
    dayUnits(a).forEach((u) => {
      if (
        u.role === "driver" &&
        personKey("driver", u.staffId, u.name) === regKey
      )
        return;
      if (
        u.role === "pa" &&
        (!route.primaryPAId || u.staffId === route.primaryPAId)
      )
        return;
      const def = u.days * rateOn(route, u, u.role);
      units.push({
        ...u,
        kind: "cover",
        priced: u.price != null,
        amount: u.price != null ? u.price : def,
      });
    }),
  );
  const lines = toLines(units, staff);
  const coverEntries = [
    ...lines.filter((c) => c.role !== "pa"),
    ...lines.filter((c) => c.role === "pa"),
  ];
  return { ...base, coverEntries, ...legacyCover(coverEntries) };
}

/** Route with different regular staff for the PM half */
function calcSplit({ route, records, staff }, base) {
  const half = (v) => (Number(v) || 0) / 2;
  const rates = {
    driver: {
      am: num(route.amDriverRate) ?? half(route.driverDailyRate),
      pm: num(route.pmDriverRate) ?? half(route.driverDailyRate),
    },
    pa: {
      am: num(route.amPaRate) ?? half(route.paPayRate),
      pm: num(route.pmPaRate) ?? half(route.paPayRate),
    },
  };
  const regular = {
    driver: {
      am: route.primaryDriverId || base.regularStaffId || "",
      pm: route.pmDriverId || route.primaryDriverId || "",
    },
    pa: {
      am: route.primaryPAId || "",
      pm: route.pmPaId || route.primaryPAId || "",
    },
  };
  const hasPA = !!(regular.pa.am || regular.pa.pm);

  const units = [];
  records.forEach((a) =>
    dayUnits(a).forEach((u) => {
      if (u.role === "pa" && !hasPA) return;
      // A whole day on a split route counts as its AM and PM halves
      const legs =
        u.leg === "day" && u.days >= 1
          ? [
              {
                leg: "am",
                days: u.days / 2,
                price: u.price != null ? u.price / 2 : null,
              },
              {
                leg: "pm",
                days: u.days / 2,
                price: u.price != null ? u.price / 2 : null,
              },
            ]
          : [
              {
                leg: u.leg === "day" ? "am" : u.leg,
                days: u.days,
                price: u.price,
              },
            ];
      legs.forEach((l) => {
        const isReg = !!u.staffId && u.staffId === regular[u.role][l.leg];
        const kind = isReg
          ? l.leg === "am"
            ? "regular"
            : "pm_regular"
          : "cover";
        // A price recorded on the day is what they're paid, regular or not
        const own = l.price != null;
        const priced = !isReg && own;
        units.push({
          ...u,
          leg: l.leg,
          days: l.days,
          kind,
          priced,
          own: isReg && own,
          amount: own
            ? l.price
            : l.days * 2 * legRateOn(route, u, u.role, l.leg),
        });
      });
    }),
  );

  const regDriver = units.filter(
    (u) => u.role === "driver" && u.kind === "regular",
  );
  const regPA = units.filter((u) => u.role === "pa" && u.kind === "regular");
  const regularDays = regDriver.reduce((s, u) => s + u.days, 0);
  const paDays = regPA.reduce((s, u) => s + u.days, 0);
  const regularRate = r2(rates.driver.am * 2);
  const paRate = r2(rates.pa.am * 2);
  const lines = toLines(
    units.filter((u) => u.kind !== "regular"),
    staff,
  );
  const coverEntries = [
    ...lines.filter((c) => c.role !== "pa"),
    ...lines.filter((c) => c.role === "pa"),
  ];
  const paStaff = staff.find((s) => s.id === regular.pa.am);
  // Regular staff with their own price on some days
  const ownPrices = [...new Set(units.filter((u) => u.own).map((u) => u.date))]
    .length;
  return {
    ...base,
    regularStaffId: regular.driver.am,
    regularDays,
    regularRate,
    regularAmount: r2(regDriver.reduce((s, u) => s + u.amount, 0)),
    coverEntries,
    ...legacyCover(coverEntries),
    paStaffId: regular.pa.am || null,
    paStaffName: paStaff?.name || "",
    paDays: hasPA ? paDays : 0,
    paRate: hasPA ? paRate : 0,
    paAmount: hasPA ? r2(regPA.reduce((s, u) => s + u.amount, 0)) : 0,
    hasRateSplit: ownPrices > 0,
    notes: `Auto-generated from attendance register. ${ownPrices > 0 ? `Regular staff have their own price on ${ownPrices} day${ownPrices !== 1 ? "s" : ""}. ` : ""}Different AM/PM staff — driver AM £${r2(rates.driver.am)}, PM £${r2(rates.driver.pm)} a run${hasPA ? `; PA AM £${r2(rates.pa.am)}, PM £${r2(rates.pa.pm)} a run` : ""}.`,
  };
}

/**
 * The allocation attendance says a route should have for a month.
 * Returns the allocation's fields (no id / createdAt), or null when nobody
 * drove it. records: routeMonthRecords(...).
 */
export function calcAllocation(args) {
  const base = calcBase(args);
  if (!base) return base;
  if (args.route.splitStaff) return calcSplit(args, base);
  if (hasDayPrices(args.records) || hasPayBands(args.route))
    return withDayPrices(args, base);
  return base;
}

// ── Comparing an allocation with attendance ─────────────────────────────────

const personKey = (role, staffId, name) =>
  `${role}|${
    staffId ||
    `name:${String(name || "")
      .trim()
      .toLowerCase()}`
  }`;

/** Days per person on an allocation: Map key → { role, staffId, name, days } */
function daysByPerson(a) {
  const m = new Map();
  const add = (role, staffId, name, days) => {
    if (!(Number(days) > 0) || (!staffId && !name)) return;
    const k = personKey(role, staffId, name);
    const cur = m.get(k) || {
      role,
      staffId: staffId || "",
      name: name || "",
      days: 0,
    };
    cur.days += Number(days);
    m.set(k, cur);
  };
  add("driver", a.regularStaffId, "", a.regularDays);
  (a.coverEntries || []).forEach((c) =>
    add(c.role === "pa" ? "pa" : "driver", c.staffId, c.staffName, c.days),
  );
  add("pa", a.paStaffId, a.paStaffName, a.paDays);
  return m;
}

/**
 * What differs between an allocation and what attendance says now.
 * Returns [] when they agree, else [{ role, staffId, name, from, to }]
 * (a total-days change shows as role "total").
 */
export function allocationDrift(existing, calc) {
  const out = [];
  if (!calc) {
    if (Number(existing.totalDays) > 0)
      out.push({
        role: "total",
        name: "Days run",
        from: existing.totalDays,
        to: 0,
      });
    return out;
  }
  if (Math.abs((Number(existing.totalDays) || 0) - calc.totalDays) > 0.001)
    out.push({
      role: "total",
      name: "Days run",
      from: Number(existing.totalDays) || 0,
      to: calc.totalDays,
    });
  const a = daysByPerson(existing);
  const b = daysByPerson(calc);
  new Set([...a.keys(), ...b.keys()]).forEach((k) => {
    const from = a.get(k)?.days || 0;
    const to = b.get(k)?.days || 0;
    if (Math.abs(from - to) > 0.001) {
      const p = b.get(k) || a.get(k);
      out.push({ role: p.role, staffId: p.staffId, name: p.name, from, to });
    }
  });
  return out;
}

/**
 * Brings an allocation up to date with attendance. Keeps your rates (driver,
 * cover, PA), extras, absence reason and notes; only days, and the amounts
 * worked from them, change. Rate bands are re-applied when the regular rate
 * hasn't been changed by hand.
 */
export function updateAllocation(existing, calc) {
  if (!calc) return existing;
  const sameRegular = existing.regularStaffId === calc.regularStaffId;
  const keptRate = sameRegular
    ? Number(existing.regularRate)
    : calc.regularRate;
  const regularAmount =
    !sameRegular || keptRate === calc.regularRate
      ? calc.regularAmount // includes rate bands
      : r2(calc.regularDays * keptRate);

  // Cover entries: keep the existing rate and id for the same person
  const oldCover = existing.coverEntries || [];
  const coverEntries = (calc.coverEntries || []).map((c) => {
    const role = c.role === "pa" ? "pa" : "driver";
    const same = (o) =>
      (o.role === "pa" ? "pa" : "driver") === role &&
      personKey(role, o.staffId, o.staffName) ===
        personKey(role, c.staffId, c.staffName) &&
      (o.kind || "cover") === (c.kind || "cover");
    // A price recorded on the day, or a PM regular's route rate, is the truth:
    // use it (keeping the line's id when it's the same line)
    if (c.priced || c.kind) {
      const old = oldCover.find(
        (o) =>
          same(o) && !!o.priced === !!c.priced && Number(o.rate) === c.rate,
      );
      return old ? { ...c, id: old.id } : c;
    }
    // The same person at more than one rate (a rate band in the month):
    // the band rates are the truth
    const lines = (calc.coverEntries || []).filter(
      (x) =>
        !x.priced &&
        !x.kind &&
        (x.role === "pa" ? "pa" : "driver") === role &&
        personKey(role, x.staffId, x.staffName) ===
          personKey(role, c.staffId, c.staffName),
    );
    if (lines.length > 1) {
      const old = oldCover.find(
        (o) => same(o) && !o.priced && Number(o.rate) === c.rate,
      );
      return old ? { ...c, id: old.id } : c;
    }
    const old = oldCover.find((o) => same(o) && !o.priced);
    if (!old) return c;
    return {
      ...old,
      days: c.days,
      amount: r2(c.days * (Number(old.rate) || 0)),
    };
  });

  const samePA = (existing.paStaffId || null) === (calc.paStaffId || null);
  const paRate = samePA ? Number(existing.paRate) || 0 : calc.paRate;
  const firstCover = coverEntries.find((c) => c.role !== "pa");

  return {
    ...existing,
    totalDays: calc.totalDays,
    regularStaffId: calc.regularStaffId,
    regularDays: calc.regularDays,
    regularRate: keptRate,
    regularAmount,
    coverEntries,
    tempStaffId: firstCover?.staffId || null,
    tempStaffName: firstCover?.staffName || "",
    tempDays: firstCover?.days || 0,
    tempRate: firstCover?.rate || 0,
    tempAmount: firstCover?.amount || 0,
    paStaffId: calc.paStaffId,
    paStaffName: samePA
      ? existing.paStaffName || calc.paStaffName
      : calc.paStaffName,
    paDays: calc.paDays,
    paRate,
    paAmount:
      !samePA || paRate === calc.paRate
        ? calc.paAmount // includes rate bands
        : r2(calc.paDays * paRate),
    hasRateSplit: existing.hasRateSplit || calc.hasRateSplit,
  };
}

// ── Pay that differs from the route's rates ─────────────────────────────────
// The days agree with attendance but the pay doesn't — a rate band added or a
// route rate changed after the allocation was made, or a rate typed by hand.
// Shown with "Apply route rates" / "Keep these"; keeping writes a marker
// with a fingerprint of everyone's route-rate pay, so it comes back if the
// route's rates change.

const KEPT_RE = /\s*\[rates kept: ([0-9a-z]+)\]/;
/** Short fingerprint of everyone's pay (person and amount) */
const payPrint = (m) => {
  const str = [...m]
    .map(([k, p]) => `${k}=${r2(p.amount)}`)
    .sort()
    .join(";");
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = (h * 33) ^ str.charCodeAt(i);
  return (h >>> 0).toString(36);
};

/** Pay per person on an allocation: Map key → { role, staffId, name, amount } */
function payByPerson(a) {
  const m = new Map();
  const add = (role, staffId, name, amount) => {
    if (!staffId && !name) return;
    const k = personKey(role, staffId, name);
    const cur = m.get(k) || {
      role,
      staffId: staffId || "",
      name: name || "",
      amount: 0,
    };
    cur.amount += Number(amount) || 0;
    m.set(k, cur);
  };
  add("driver", a.regularStaffId, "", a.regularAmount);
  (a.coverEntries || []).forEach((c) =>
    add(c.role === "pa" ? "pa" : "driver", c.staffId, c.staffName, c.amount),
  );
  if (a.paStaffId) add("pa", a.paStaffId, a.paStaffName, a.paAmount);
  return m;
}

/**
 * Where an allocation's pay differs from what the route's rates give, when
 * the days already agree. [] when they agree, or when you chose to keep
 * these rates. Else [{ role, staffId, name, from, to }].
 */
export function allocationPayDrift(existing, calc) {
  if (!calc || allocationDrift(existing, calc).length) return [];
  const a = payByPerson(existing);
  const b = payByPerson(calc);
  const kept = (existing.notes || "").match(KEPT_RE);
  if (kept && kept[1] === payPrint(b)) return [];
  const out = [];
  new Set([...a.keys(), ...b.keys()]).forEach((k) => {
    const from = r2(a.get(k)?.amount || 0);
    const to = r2(b.get(k)?.amount || 0);
    if (Math.abs(from - to) > 0.009) {
      const p = b.get(k) || a.get(k);
      out.push({ role: p.role, staffId: p.staffId, name: p.name, from, to });
    }
  });
  return out;
}

/** The allocation with the route's rates applied. Keeps extras, absence
 *  reason and your own notes; line ids are kept for the same lines. */
export function applyRouteRates(existing, calc) {
  const old = existing.coverEntries || [];
  const coverEntries = (calc.coverEntries || []).map((c) => {
    const role = c.role === "pa" ? "pa" : "driver";
    const o = old.find(
      (x) =>
        (x.role === "pa" ? "pa" : "driver") === role &&
        personKey(role, x.staffId, x.staffName) ===
          personKey(role, c.staffId, c.staffName) &&
        (x.kind || "cover") === (c.kind || "cover") &&
        Number(x.rate) === c.rate,
    );
    return o ? { ...c, id: o.id } : c;
  });
  const notes = (existing.notes || "").replace(KEPT_RE, "");
  return {
    ...existing,
    regularRate: calc.regularRate,
    regularAmount: calc.regularAmount,
    coverEntries,
    ...legacyCover(coverEntries),
    paRate: calc.paRate,
    paAmount: calc.paAmount,
    hasRateSplit: calc.hasRateSplit,
    notes: notes.startsWith("Auto-generated") ? calc.notes : notes,
  };
}

/** Notes with "keep these rates" recorded against the route-rate pay */
export const withRatesKept = (existing, calc) =>
  `${(existing.notes || "").replace(KEPT_RE, "")} [rates kept: ${payPrint(payByPerson(calc))}]`.trim();

// ── Days recorded as run on a holiday (B-25) ────────────────────────────────
// A holiday added after the register was filled leaves "ran" days on it, and
// allocations and invoices then include them. Returns those records.
export const holidayRuns = (attendance, holidays, month, year) =>
  attendance.filter(
    (a) =>
      a.month === month &&
      a.year === year &&
      a.status !== "no_run" &&
      holidays.some(
        (h) =>
          h.date === a.date && (h.allRoutes || h.routeIds?.includes(a.routeId)),
      ),
  );

// Days marked "no run (holiday)" whose holiday is no longer in the calendar
// (deleted after the register was filled) — they don't count as run.
export const HOLIDAY_NO_RUN = ["bank_holiday", "school_holiday", "inset_day"];
export const lostHolidayDays = (attendance, holidays, month, year) =>
  attendance.filter(
    (a) =>
      a.month === month &&
      a.year === year &&
      a.status === "no_run" &&
      HOLIDAY_NO_RUN.includes(a.noRunReason) &&
      !holidays.some(
        (h) =>
          h.date === a.date && (h.allRoutes || h.routeIds?.includes(a.routeId)),
      ),
  );
