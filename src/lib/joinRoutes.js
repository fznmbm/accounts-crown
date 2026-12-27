// ── Can one person do both? ─────────────────────────────────────────────────
// A run can follow another when there's time to drive from where the first one
// clears to where the next one picks up. In the morning that's school → new
// first pick-up; in the afternoon last drop-off → new school.

const TIGHT = 5; // minutes either way: too close to call from an estimate

const mins = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Road miles between two places, estimated from the straight line */
export function milesBetween(a, b) {
  if (a?.lat == null || b?.lat == null) return null;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 3959 * 2 * Math.asin(Math.sqrt(h)) * 1.3;
}

/** Minutes to drive it at school-run traffic speeds (about 25 mph) */
export const driveMinutes = (miles) =>
  miles == null ? null : Math.round(miles < 0.2 ? 2 : 3 + miles * 2.4);

/** "less than a mile", "about 3 miles" */
export const milesText = (m) =>
  m < 0.8
    ? "less than a mile"
    : `about ${Math.round(m)} mile${Math.round(m) === 1 ? "" : "s"}`;

/** Google Maps directions, to check a drive properly */
export const mapsLink = (a, b) =>
  `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: "1",
    origin: a.postcode,
    destination: b.postcode,
    travelmode: "driving",
  })}`;

/** One half of a route as a journey, or null when it isn't filled in */
export function journey(times, leg) {
  const am = leg === "am";
  const start = am ? times?.amStart : times?.pmStart;
  const end = am ? times?.amEnd : times?.pmEnd;
  if (!start || !end) return null;
  return {
    start,
    end,
    from: am ? times.from : times.school,
    to: am ? times.school : times.from,
  };
}

/** Does this person regularly do this half of the route? */
export function isOn(route, id, role, leg) {
  const [am, pm] =
    role === "pa"
      ? ["primaryPAId", "pmPaId"]
      : ["primaryDriverId", "pmDriverId"];
  return leg === "pm" && route.splitStaff && route[pm]
    ? route[pm] === id
    : route[am] === id;
}

export const isRunning = (r, today) =>
  r.active && !r.suspended && !(r.lastRunDay && r.lastRunDay < today);

/** The gap between one journey ending and the next starting */
function gap(first, next) {
  const miles = milesBetween(first.to, next.from);
  const drive = driveMinutes(miles);
  const free = mins(next.start) - mins(first.end);
  return {
    miles,
    drive,
    free,
    spare: drive == null ? null : free - drive,
    a: first.to,
    b: next.from,
  };
}

/**
 * Fits a new journey in with what someone already does that half of the day.
 *   status  fits | tight | no | unknown (times missing) | free (nothing else)
 *   next    [{ route, order: "before" | "after", ...gap }] — the runs either
 *           side of it, where `order` is the run they already do
 *   missing routes with no times or postcodes yet
 */
export function fitJourney(added, routes, leg, days) {
  const same = routes.filter((r) =>
    (r.operationalDays || [1, 2, 3, 4, 5]).some((d) => days.includes(d)),
  );
  if (!same.length) return { status: "free", next: [], missing: [] };
  const missing = [];
  const runs = same.flatMap((route) => {
    const j = journey(route.runTimes, leg);
    if (!j) {
      missing.push(route);
      return [];
    }
    return [{ route, ...j }];
  });
  const clash = runs.find((r) => added.start < r.end && r.start < added.end);
  if (clash) return { status: "no", clash: clash.route, next: [], missing: [] };

  const before = runs
    .filter((r) => r.end <= added.start)
    .sort((a, b) => b.end.localeCompare(a.end))[0];
  const after = runs
    .filter((r) => r.start >= added.end)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  const next = [
    before && {
      route: before.route,
      order: "before",
      at: before.end,
      ...gap(before, added),
    },
    after && {
      route: after.route,
      order: "after",
      at: after.start,
      ...gap(added, after),
    },
  ].filter(Boolean);
  const spares = next.map((n) => n.spare);
  if (spares.some((s) => s != null && s < -TIGHT))
    return { status: "no", next, missing: [] };
  if (missing.length || spares.some((s) => s == null))
    return {
      status: "unknown",
      next,
      missing: missing.length
        ? missing
        : next.filter((n) => n.spare == null).map((n) => n.route),
    };
  return {
    status: spares.some((s) => s < TIGHT) ? "tight" : "fits",
    next,
    missing: [],
  };
}

/**
 * Everyone who could take on a new route:
 *   both, half — joining it to a route they do ({ person, am, pm, … })
 *   free       — on no route at all
 *   unknown    — a route of theirs has no times yet
 *   busy       — how many can't
 */
export function whoCanJoin({ times, days, role, people, routes, today }) {
  const legs = ["am", "pm"].filter((l) => journey(times, l));
  const out = { both: [], half: [], free: [], unknown: [], busy: 0 };
  people.forEach((person) => {
    const mine = routes.filter(
      (r) =>
        isRunning(r, today) &&
        ["am", "pm"].some((l) => isOn(r, person.id, role, l)),
    );
    if (!mine.length) return out.free.push({ person });
    const result = { person, legs };
    legs.forEach((l) => {
      result[l] = fitJourney(
        journey(times, l),
        mine.filter((r) => isOn(r, person.id, role, l)),
        l,
        days,
      );
    });
    const can = legs.filter((l) =>
      ["fits", "tight", "free"].includes(result[l].status),
    );
    result.can = can;
    result.tight = can.some((l) => result[l].status === "tight");
    result.drive = can
      .flatMap((l) => result[l].next)
      .reduce((s, n) => s + (n.drive || 0), 0);
    if (can.length === legs.length) out.both.push(result);
    else if (legs.some((l) => result[l].status === "unknown"))
      out.unknown.push(result);
    else if (can.length) out.half.push(result);
    else out.busy += 1;
  });
  const best = (a, b) =>
    a.tight - b.tight ||
    a.drive - b.drive ||
    a.person.name.localeCompare(b.person.name);
  out.both.sort(best);
  out.half.sort(best);
  return out;
}

/**
 * Where a route's own staff can't also do another route they're on:
 *   [{ key, id, role, leg, route, free, drive }]
 * `free` and `drive` (minutes) are only there when it's the drive between the
 * two that doesn't fit; without them the runs are at the same time.
 */
export function clashesOf(route, routes, today) {
  if (!isRunning(route, today)) return [];
  const out = [];
  ["driver", "pa"].forEach((role) => {
    const [am, pm] =
      role === "pa"
        ? ["primaryPAId", "pmPaId"]
        : ["primaryDriverId", "pmDriverId"];
    ["am", "pm"].forEach((leg) => {
      const id =
        leg === "pm" && route.splitStaff && route[pm] ? route[pm] : route[am];
      const run = journey(route.runTimes, leg);
      if (!id || !run) return;
      const others = routes.filter(
        (r) =>
          r.id !== route.id &&
          isRunning(r, today) &&
          // One ending before the other starts isn't a clash
          !(r.lastRunDay && route.firstRunDay > r.lastRunDay) &&
          !(route.lastRunDay && r.firstRunDay > route.lastRunDay) &&
          (isOn(r, id, "driver", leg) || isOn(r, id, "pa", leg)),
      );
      const fit = fitJourney(
        run,
        others,
        leg,
        route.operationalDays || [1, 2, 3, 4, 5],
      );
      if (fit.status !== "no") return;
      const add = (r, more) =>
        out.push({
          key: [id, role, leg, r.id].join("|"),
          id,
          role,
          leg,
          route: r,
          ...more,
        });
      if (fit.clash) add(fit.clash);
      else
        fit.next
          .filter((n) => n.spare != null && n.spare < -TIGHT)
          .forEach((n) => add(n.route, { free: n.free, drive: n.drive }));
    });
  });
  return out;
}

/** "Sam is on Route 3502 at the same time in the AM." */
export const clashText = (c, staff) => {
  const name = staff.find((s) => s.id === c.id)?.name || "This person";
  const number = String(c.route.number || "").trim();
  const half = c.leg.toUpperCase();
  return c.drive == null
    ? `${name} is on Route ${number} at the same time in the ${half}.`
    : `${name} has ${c.free} min between this and Route ${number} in the ${half}, and the drive is roughly ${c.drive} min.`;
};
