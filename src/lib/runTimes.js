// ── Run times ───────────────────────────────────────────────────────────────
// When and where a route runs:
//   amStart first pick-up   → amEnd at school
//   pmStart leaving school  → pmEnd last drop-off
//   from    first pick-up (and so the last drop-off), school — both
//           { postcode, area, town, lat, lng }, or null

import { tidyPostcode } from "./pool";

const TIMES = ["amStart", "amEnd", "pmStart", "pmEnd"];
const PLACES = ["from", "school"];

/** Always the same shape and order, or null when nothing is filled in */
export function tidyRunTimes(r) {
  if (!r) return null;
  const out = {};
  // The database gives times back as they were typed: "07:30"
  TIMES.forEach((k) => (out[k] = r[k] || ""));
  PLACES.forEach((k) => {
    const p = r[k];
    out[k] = p?.postcode
      ? {
          postcode: p.postcode,
          area: p.area || "",
          town: p.town || "",
          lat: p.lat ?? null,
          lng: p.lng ?? null,
        }
      : null;
  });
  return [...TIMES, ...PLACES].some((k) => out[k]) ? out : null;
}

/** "AM 07:30–08:20 · PM 15:15–16:00", or "" */
export const runTimesText = (r) =>
  [
    ["AM", r?.amStart, r?.amEnd],
    ["PM", r?.pmStart, r?.pmEnd],
  ]
    .filter(([, a, b]) => a || b)
    .map(([l, a, b]) => `${l} ${a || "?"}–${b || "?"}`)
    .join(" · ");

/** Everything needed to join this route with another is filled in */
export const runTimesDone = (r) =>
  !!r &&
  PLACES.every((k) => r[k]?.lat != null) &&
  ((r.amStart && r.amEnd) || (r.pmStart && r.pmEnd)) &&
  !r.amStart === !r.amEnd &&
  !r.pmStart === !r.pmEnd;

/** What's wrong with them in words, or "" */
export const runTimesProblem = (r) => {
  if (r?.amStart && r.amEnd && r.amStart >= r.amEnd)
    return "The morning run finishes before it starts.";
  if (r?.pmStart && r.pmEnd && r.pmStart >= r.pmEnd)
    return "The afternoon run finishes before it starts.";
  if (r?.amEnd && r.pmStart && r.amEnd > r.pmStart)
    return "The afternoon run starts before the morning run finishes.";
  return "";
};

/** The postcode somewhere in an address, or "" */
const postcodeIn = (address) => {
  const found = String(address || "").match(
    /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i,
  );
  return found ? tidyPostcode(found[0]) : "";
};

/** A start from the children already entered on the route, or null */
export function runTimesFromChildren(children) {
  const on = children.filter((c) => c.status === "active");
  const first = (list, key) =>
    list.filter((c) => c[key]).sort((a, b) => a[key].localeCompare(b[key]))[0];
  const am = first(
    on.filter((c) => !c.pmOnly),
    "amPickupTime",
  );
  const pm = first(
    on.filter((c) => !c.amOnly),
    "pmPickupTime",
  );
  const place = (postcode) => (postcode ? { postcode } : null);
  return tidyRunTimes({
    amStart: am?.amPickupTime?.slice(0, 5),
    pmStart: pm?.pmPickupTime?.slice(0, 5),
    from: place(
      (am ? [am] : on)
        .flatMap((c) => (c.pickupAddresses || []).map((a) => a.address))
        .map(postcodeIn)
        .find(Boolean),
    ),
    school: place(on.map((c) => postcodeIn(c.schoolAddress)).find(Boolean)),
  });
}
