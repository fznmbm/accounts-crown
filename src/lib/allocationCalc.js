// ── Allocations from attendance ──────────────────────────────────────────────
// One calculation, used by Attendance (generate, and keep allocations up to
// date when the register changes) and by Allocations (add, update, and the
// "out of date" check), so they always agree.
//
//   calcAllocation()    attendance → the allocation it should be
//   allocationDrift()   what differs between an allocation and attendance
//   updateAllocation()  bring an allocation up to date, keeping your rates,
//                       extras and notes (only days and amounts change)

import { uid, paDaysFromAttendance } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Attendance records that count for a route in a month (run days only) */
export const routeMonthRecords = (attendance, route, month, year) => {
  const opDays = route.operationalDays || [1, 2, 3, 4, 5];
  return attendance.filter(
    (a) =>
      a.routeId === route.id &&
      a.month === month &&
      a.year === year &&
      a.status !== "no_run" &&
      opDays.includes(new Date(a.date).getDay()),
  );
};

/**
 * The allocation attendance says a route should have for a month.
 * Returns the allocation's fields (no id / createdAt), or null when nobody
 * drove it. records: routeMonthRecords(...).
 */
export function calcAllocation({ route, records, staff = [], month, year }) {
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
      else if (amKey && !pmKey) addDays(amKey, am, 0.5); // AM did both halves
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

  // ── Regular = the route's primary driver, else whoever did most days ──
  const driverArr = Object.values(driverDays);
  const byMost = [...driverArr].sort((a, b) => b.days - a.days)[0];
  const regular =
    (route.primaryDriverId &&
      driverArr.find((d) => d.driverId === route.primaryDriverId)) ||
    byMost;
  if (!regular) return null;

  const regularRate = route.driverDailyRate || 0;

  // ── Regular driver's pay, with rate bands ──
  const datedBand = (route.rateBands || []).find(
    (b) => !b.isAdditive && b.effectiveFrom,
  );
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

  let regularAmount = r2(regular.days * regularRate);
  let rateNote = "";
  let hasRateSplit = false;
  if (datedBand && regular.driverId) {
    // Mid-month rate change
    const newRate = parseFloat(datedBand.driverRate) || regularRate;
    let pay = 0;
    let before = 0;
    let after = 0;
    opRecords.forEach((a) => {
      const d = regularShare(a);
      const isAfter = a.date >= datedBand.effectiveFrom;
      pay += d * (isAfter ? newRate : regularRate);
      if (isAfter) after += d;
      else before += d;
    });
    regularAmount = r2(pay);
    if (before > 0 && after > 0) {
      hasRateSplit = true;
      rateNote = `Rate change ${new Date(datedBand.effectiveFrom).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}: ${before}d × £${regularRate} + ${after}d × £${newRate}`;
    }
  } else if (dayBand) {
    const bandRate = parseFloat(dayBand.driverRate) || regularRate;
    if (dayBand.dayOfWeek?.length > 0 && regular.driverId) {
      // Day-of-week rate, e.g. "Mon & Fri £100"
      let pay = 0;
      let std = 0;
      let band = 0;
      opRecords.forEach((a) => {
        const d = regularShare(a);
        const isBand = dayBand.dayOfWeek.includes(new Date(a.date).getDay());
        pay += d * (isBand ? bandRate : regularRate);
        if (isBand) band += d;
        else std += d;
      });
      regularAmount = r2(pay);
      if (band > 0) {
        hasRateSplit = true;
        rateNote = `Rate split (${dayBand.description}): ${std}d × £${regularRate} + ${band}d × £${bandRate} = £${regularAmount}`;
      }
    } else {
      hasRateSplit = true;
      rateNote = `Day-specific rate band "${dayBand.description}" (£${bandRate}/day for some days) — review and adjust owed amount.`;
    }
  }

  // ── Cover drivers (rate defaults to the regular rate — edit if different) ──
  const coverEntries = driverArr
    .filter((d) => d !== regular)
    .map((c) => ({
      id: uid(),
      staffId: c.driverId || "",
      staffName: c.name || staff.find((s) => s.id === c.driverId)?.name || "",
      days: c.days,
      rate: regularRate,
      amount: r2(c.days * regularRate),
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
    notes: rateNote
      ? `Auto-generated from attendance register. ${rateNote}`
      : "Auto-generated from attendance register",
    paStaffId: primaryPAId || null,
    paStaffName: primaryPA?.name || "",
    paDays,
    paRate: paPayRate,
    paAmount: r2(paDays * paPayRate),
    additiveEntries: [],
    hasRateSplit,
  };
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
    const old = oldCover.find(
      (o) =>
        (o.role === "pa" ? "pa" : "driver") === role &&
        personKey(role, o.staffId, o.staffName) ===
          personKey(role, c.staffId, c.staffName),
    );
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
    paAmount: r2(calc.paDays * paRate),
    hasRateSplit: existing.hasRateSplit || calc.hasRateSplit,
  };
}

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
