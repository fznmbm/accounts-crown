// ── Booking records for licensing officers ──────────────────────────────────
// One record per journey: the morning and the afternoon run are separate.
// Worked out from attendance (what ran and who drove), the route (booking
// date, times, day rate), the children (addresses) and the driver's licence in
// use that day. Anything we don't know stays empty and is listed as missing —
// this is an official record, so nothing is guessed.

import { dayUnits, withBandDays } from "./allocationCalc";
import { licenceOn } from "./licenceInUse";
import { cleanNum, routeRunsOn } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const text = (v) => String(v || "").trim();
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();
const uniq = (list) => [...new Set(list.map(text).filter(Boolean))];
const first = (times) => times.filter(Boolean).sort()[0]?.slice(0, 5) || "";
const placeText = (p) =>
  p ? [p.area, p.town, p.postcode].filter(Boolean).join(", ") : "";

/** What the client pays for a day on this route, without the PA charge */
function contractRate(route, day) {
  const bands = route.rateBands || [];
  const weekday = new Date(day.date).getDay();
  const dated = bands
    .filter(
      (b) => !b.isAdditive && b.effectiveFrom && b.effectiveFrom <= day.date,
    )
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
  const used =
    dated ||
    bands.find(
      (b) => !b.isAdditive && !b.effectiveFrom && String(b.id) === day._band,
    );
  const extra = bands
    .filter(
      (b) =>
        b.isAdditive &&
        b.dayOfWeek?.includes(weekday) &&
        (!b.effectiveFrom || b.effectiveFrom <= day.date),
    )
    .reduce((s, b) => s + (Number(b.wsccRate) || 0), 0);
  return (Number(used?.wsccRate) || Number(route.dailyRate) || 0) + extra;
}

/** The children on a route's run that day, for one half of it */
function travelling(day, children, leg) {
  const weekday = new Date(day.date).getDay();
  const marked = day.childrenAttendance || [];
  const list = marked.length
    ? marked
        .filter((c) => c.attended !== false)
        .map(
          (c) => children.find((x) => x.id === c.childId) || { name: c.name },
        )
    : children.filter(
        (c) =>
          c.routeId === day.routeId &&
          c.status === "active" &&
          (!c.startDate || c.startDate <= day.date) &&
          (!c.endDate || c.endDate >= day.date),
      );
  return list.filter(
    (c) =>
      (!c.travelDays || c.travelDays.includes(weekday)) &&
      !(leg === "am" ? c.pmOnly : c.amOnly),
  );
}

/** Which halves ran: "am" and "pm", or "" when it's a half day not yet set */
function halvesOf(day, children) {
  if (day.status === "half_day") return [day.halfDay || ""];
  if (day.isSplitRun) return ["am", "pm"];
  // A route that only ever takes children one way
  const on = children.filter(
    (c) => c.routeId === day.routeId && c.status === "active",
  );
  if (on.length && on.every((c) => c.amOnly)) return ["am"];
  if (on.length && on.every((c) => c.pmOnly)) return ["pm"];
  return ["am", "pm"];
}

/** Every journey between two dates, oldest first */
export function bookingRecords({
  from,
  to,
  attendance,
  routes,
  children,
  staff,
  staffLicences,
  billingRecipients = [],
}) {
  const out = [];
  routes.forEach((route) => {
    // One record per day, the latest if a day was somehow saved twice
    const byDay = new Map();
    attendance
      .filter((a) => a.routeId === route.id && routeRunsOn(route, a.date))
      .forEach((a) => {
        const had = byDay.get(a.date);
        if (!had || (a.createdAt || 0) >= (had.createdAt || 0))
          byDay.set(a.date, a);
      });
    // The whole register, not just these dates: a weekday band moves within
    // its week, which can start before `from`
    withBandDays(route, [...byDay.values()])
      .filter((a) => a.status !== "no_run" && a.date >= from && a.date <= to)
      .forEach((day) => {
        const units = dayUnits(day).filter((u) => u.role === "driver");
        const halves = halvesOf(day, children);
        const client = billingRecipients.find((r) => r.id === route.clientId);
        const times = route.runTimes || {};
        const weekday = new Date(day.date).getDay();
        const whole = contractRate(route, day);
        // Two journeys share the day rate. One journey is the whole day's
        // charge on a one-way route, half of it on a half day
        const fare =
          halves.length === 1 && day.status !== "half_day" ? whole : whole / 2;

        halves.forEach((leg) => {
          const unit =
            units.find((u) => u.leg === leg || u.leg === "day") || units[0];
          // Someone typed in by name who has since been added to Staff
          const person = unit?.staffId
            ? staff.find((s) => s.id === unit.staffId)
            : staff.find((s) => unit?.name && same(s.name, unit.name));
          const licences = person
            ? staffLicences.filter((l) => l.staffId === person.id)
            : [];
          const licence = licenceOn(licences, day.date);
          const kids = travelling(day, children, leg);

          const homes = uniq(
            kids.flatMap((c) => {
              if (leg === "pm" && text(c.dropoffAddress))
                return [c.dropoffAddress];
              const all = (c.pickupAddresses || []).filter((a) =>
                text(a.address),
              );
              const today = all.filter((a) => a.days?.includes(weekday));
              return (today.length ? today : all.slice(0, 1)).map(
                (a) => a.address,
              );
            }),
          );
          const home = homes.join("; ") || placeText(times.from);
          const schoolAt =
            uniq(kids.map((c) => c.schoolAddress)).join("; ") ||
            placeText(times.school);
          const school = schoolAt
            ? uniq([
                uniq(kids.map((c) => c.schoolName)).join(", ") || route.school,
                schoolAt,
              ]).join(", ")
            : "";
          const club = (c) =>
            (c.afterschoolClubs || []).find((x) => Number(x.day) === weekday)
              ?.pickupTime;

          out.push({
            key: [
              route.id,
              day.date,
              day.status === "half_day" ? "half" : leg,
            ].join("|"),
            date: day.date,
            leg,
            time:
              leg === "am"
                ? times.amStart || first(kids.map((c) => c.amPickupTime))
                : leg === "pm"
                  ? times.pmStart ||
                    first(kids.map((c) => club(c) || c.pmPickupTime))
                  : "",
            routeId: route.id,
            route: cleanNum(String(route.number || "")),
            bookedOn: route.bookedOn || "",
            hirer: client?.name || "",
            hirerAddress: client?.address || "",
            hirerPhone: client?.phone || "",
            from: leg === "am" ? home : leg === "pm" ? school : "",
            to: leg === "am" ? school : leg === "pm" ? home : "",
            passengers: kids
              .map((c) =>
                text(c.name || `${c.firstName || ""} ${c.lastName || ""}`),
              )
              .filter(Boolean),
            driverId: person?.id || "",
            driver: person?.name || unit?.name || "",
            driverLicence: text(licence?.driverLicenceNumber),
            vehicle: text(licence?.vehicleRegistration),
            vehicleLicence: text(licence?.vehicleLicenceNumber),
            council: text(licence?.authority),
            // Why there's no council, so it can be put right
            licences: licences.length,
            fare: r2(fare),
          });
        });
      });
  });
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time || (a.leg === "pm" ? "12" : "")).localeCompare(
        b.time || (b.leg === "pm" ? "12" : ""),
      ) ||
      a.route.localeCompare(b.route, undefined, { numeric: true }),
  );
}

// Saved when a month is closed, so a later change of address or vehicle
// doesn't rewrite old journeys
const KEPT = [
  "leg",
  "time",
  "bookedOn",
  "hirer",
  "hirerAddress",
  "hirerPhone",
  "from",
  "to",
  "passengers",
  "fare",
];
const KEPT_DRIVER = [
  "driver",
  "driverLicence",
  "vehicle",
  "vehicleLicence",
  "council",
];
const filled = (v) => (Array.isArray(v) ? v.length > 0 : !!v);

/**
 * Today's records with the details saved at month close put back. Attendance
 * still decides what ran and who drove; gaps in the saved copy are filled in.
 */
export function withSaved(records, saved) {
  const byKey = new Map(saved.map((s) => [s.key, s]));
  return records.map((r) => {
    const s = byKey.get(r.key);
    if (!s) return r;
    const driver =
      s.driverId === r.driverId && (s.driverId || same(s.driver, r.driver));
    const out = { ...r };
    [...KEPT, ...(driver ? KEPT_DRIVER : [])].forEach((k) => {
      if (filled(s[k])) out[k] = s[k];
    });
    return out;
  });
}

const GROUP = {
  driver: (r) => r.driver,
  route: (r) => r.route,
};

/**
 * Records by "date", "driver" or "route", oldest first within each. Expects
 * them in date order, as bookingRecords gives them. No name goes last.
 */
export function inOrder(records, order) {
  const by = GROUP[order];
  if (!by) return records;
  return [...records].sort(
    (a, b) =>
      !by(a) - !by(b) ||
      by(a).localeCompare(by(b), undefined, { numeric: true }),
  );
}

/** Headings for records in that order, by the key of each one's first record */
export function headingsOf(records, order) {
  const by = GROUP[order];
  if (!by) return {};
  const groups = new Map();
  records.forEach((r) => groups.set(by(r), [...(groups.get(by(r)) || []), r]));
  return Object.fromEntries(
    [...groups].map(([name, list]) => [
      list[0].key,
      [
        order === "route" ? `Route ${name}` : name || "No driver",
        order === "driver" &&
          uniq(list.map((r) => r.driverLicence))
            .map((n) => `licence ${n}`)
            .join(", "),
        `${list.length} ${list.length === 1 ? "journey" : "journeys"}`,
      ]
        .filter(Boolean)
        .join(", "),
    ]),
  );
}

/** The councils our drivers are licensed with */
export const councilsOf = (staffLicences) =>
  uniq(staffLicences.map((l) => l.authority))
    .filter((c, i, all) => all.findIndex((x) => same(x, c)) === i)
    .sort((a, b) => a.localeCompare(b));

export const isCouncil = (record, council) => same(record.council, council);

/**
 * What's missing, once for each thing to put right:
 *   [{ key, text, count, to, state }] — `to` is the page that fixes it
 */
export function missingFrom(records) {
  const found = new Map();
  const add = (key, who, what, to, state) => {
    const f = found.get(key) || {
      key,
      who,
      what: new Set(),
      count: 0,
      to,
      state,
    };
    if (what) f.what.add(what);
    f.count += 1;
    found.set(key, f);
  };
  records.forEach((r) => {
    const route = `Route ${r.route}`;
    const day = new Date(`${r.date}T12:00:00`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
    if (!r.leg)
      add(
        `half|${r.key}`,
        `${route}, ${day}: half day. Choose if it was the AM or the PM run`,
        "",
        "/attendance",
        { openDay: { date: r.date, routeId: r.routeId } },
      );
    const need = [
      [!r.bookedOn, "booked date"],
      [r.bookedOn && r.bookedOn.length < 16, "time booked"],
      [r.leg && !r.time, `${r.leg.toUpperCase()} start time`],
      [!r.hirer, "client"],
      [!r.fare, "contract rate"],
    ];
    need.forEach(
      ([no, what]) => no && add(`route|${r.routeId}`, route, what, "/routes"),
    );
    const home = r.leg === "am" ? r.from : r.to;
    const school = r.leg === "am" ? r.to : r.from;
    if (r.leg && !home)
      add(
        `place|${r.routeId}`,
        `${route} children`,
        "home address",
        `/routes/${r.routeId}/children`,
      );
    if (r.leg && !school)
      add(
        `place|${r.routeId}`,
        `${route} children`,
        "school address",
        `/routes/${r.routeId}/children`,
      );
    if (!r.driver)
      add(`driver|${r.key}`, `${route}, ${day}`, "driver", "/attendance", {
        openDay: { date: r.date, routeId: r.routeId },
      });
    else if (!r.driverId)
      add(
        `ext|${r.driver.toLowerCase()}`,
        `${r.driver} isn't in Staff. Add them with the same name, then their licence in Compliance`,
        "",
        "/staff",
      );
    else if (!r.council && r.licences > 1)
      add(
        `pick|${r.driverId}`,
        `${r.driver} has ${r.licences} licences. Choose the one in use for these dates`,
        "",
        "/compliance",
      );
    else {
      const key = `lic|${r.driverId}|${r.council}`;
      const who = r.council ? `${r.driver}, ${r.council}` : r.driver;
      if (!r.council) add(key, who, "licence record", "/compliance");
      else {
        if (!r.driverLicence)
          add(key, who, "driver licence number", "/compliance");
        if (!r.vehicleLicence)
          add(key, who, "vehicle licence number", "/compliance");
        if (!r.vehicle) add(key, who, "vehicle registration", "/compliance");
      }
    }
  });
  return [...found.values()].map(({ who, what, ...f }) => ({
    ...f,
    text: what.size ? `${who}: no ${[...what].join(", no ")}` : `${who}.`,
  }));
}

// ── CSV (opens in Excel) ────────────────────────────────────────────────────
export const ukDay = (d) =>
  d ? d.slice(0, 10).split("-").reverse().join("/") : "";

const cell = (v) => {
  let s = String(v ?? "");
  // Excel would run these as a formula
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function bookingCsv(records, { names, takenBy }) {
  const head = [
    "Date booked",
    "Time booked",
    ...(takenBy ? ["Booking taken and arranged by"] : []),
    "Journey date",
    "Journey time",
    "Run",
    "Route",
    "Hirer",
    "Hirer address",
    "Hirer phone",
    "Collected from",
    "Taken to",
    ...(names ? ["Passengers"] : []),
    "Driver",
    "Driver licence number",
    "Vehicle registration",
    "Vehicle licence number",
    "Licensed by",
    "Fare",
  ];
  const rows = records.map((r) => [
    ukDay(r.bookedOn),
    r.bookedOn.slice(11, 16),
    ...(takenBy ? [takenBy] : []),
    ukDay(r.date),
    r.time,
    r.leg.toUpperCase(),
    r.route,
    r.hirer,
    r.hirerAddress.replace(/\s*\n\s*/g, ", "),
    r.hirerPhone,
    r.from,
    r.to,
    ...(names ? [r.passengers.join(", ")] : []),
    r.driver,
    r.driverLicence,
    r.vehicle,
    r.vehicleLicence,
    r.council,
    r.fare ? r.fare.toFixed(2) : "",
  ]);
  // The first character tells Excel the file has accents and £ signs
  return `\ufeff${[head, ...rows].map((x) => x.map(cell).join(",")).join("\r\n")}`;
}
