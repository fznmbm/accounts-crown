// ── Home office and mileage (P2-10 to P2-13) ─────────────────────────────────
// Bills and trips are records for the accountant, not company costs. From
// them the app shows ESTIMATES only:
//   home office — flat rate (£ a week) and a share of the bills, side by side
//   mileage     — HMRC rates, first 10,000 car miles in a tax year at the
//                 higher rate, counted in date order
// The accountant's yearly figures (settings.homeMileage.years) are the only
// thing that becomes expenses.

import { accountsSettings, financialYear, taxYear } from "./accounts";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fromIso = (s) => {
  const [y, m, d] = String(s || "")
    .slice(0, 10)
    .split("-")
    .map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
};
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const BILL_TYPES = [
  "Electricity",
  "Gas",
  "Water",
  "Council tax",
  "Broadband",
  "Phone",
  "Rent / mortgage interest",
  "Home insurance",
  "Other",
];

export const VEHICLES = {
  car: "Car or van",
  motorcycle: "Motorcycle",
  bicycle: "Bicycle",
};

/** settings.homeMileage with defaults */
export function homeMileageSettings(settings = {}) {
  const h = settings?.homeMileage || {};
  return {
    journeys: Array.isArray(h.journeys) ? h.journeys : [],
    years: h.years || {},
    showEstimates: !!h.showEstimates,
    licenceDocs: Array.isArray(h.licenceDocs) ? h.licenceDocs : [],
  };
}

export const tripMiles = (t) =>
  r2((Number(t.miles) || 0) * (t.returnTrip ? 2 : 1));

/**
 * Each trip's estimated claim at HMRC rates. Cars: the first
 * `carThreshold` miles in each tax year at carFirst, the rest at carAfter.
 * Returns Map(trip.id → £)
 */
export function tripClaims(trips, settings) {
  const m = accountsSettings(settings).mileage;
  const used = {}; // car miles so far, per tax year
  const out = new Map();
  [...trips]
    .sort(
      (a, b) =>
        (a.tripDate || "").localeCompare(b.tripDate || "") ||
        (a.createdAt || 0) - (b.createdAt || 0),
    )
    .forEach((t) => {
      const miles = tripMiles(t);
      if (t.vehicle === "motorcycle")
        return out.set(t.id, r2(miles * m.motorcycle));
      if (t.vehicle === "bicycle") return out.set(t.id, r2(miles * m.bicycle));
      const ty = taxYear(fromIso(t.tripDate) || new Date()).start.getFullYear();
      const before = used[ty] || 0;
      const high = Math.max(
        0,
        Math.min(miles, Number(m.carThreshold) - before),
      );
      used[ty] = before + miles;
      out.set(t.id, r2(high * m.carFirst + (miles - high) * m.carAfter));
    });
  return out;
}

/** Car miles so far in the tax year containing `date` */
export function carMilesInTaxYear(trips, date = new Date()) {
  const ty = taxYear(date);
  return r2(
    trips
      .filter((t) => (t.vehicle || "car") === "car")
      .filter((t) => {
        const d = fromIso(t.tripDate);
        return d && d >= ty.start && d <= ty.end;
      })
      .reduce((s, t) => s + tripMiles(t), 0),
  );
}

/** Weeks in a calendar month (for the flat rate) */
const weeksIn = (y, m) => new Date(y, m + 1, 0).getDate() / 7;

/**
 * Month by month for a financial year (up to this month):
 * [{ month, year, flat, percent, bills, billCount, miles, mileage, unsure }]
 */
export function yearSummary({
  fy,
  bills = [],
  trips = [],
  settings,
  now = new Date(),
}) {
  const acc = accountsSettings(settings);
  const claims = tripClaims(trips, settings);
  const rows = [];
  for (
    let d = new Date(fy.start);
    d <= fy.end && d <= now;
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  ) {
    const y = d.getFullYear();
    const m = d.getMonth();
    const inMonth = (s) => {
      const x = fromIso(s);
      return x && x.getFullYear() === y && x.getMonth() === m;
    };
    const mb = bills.filter((b) => inMonth(b.billDate));
    const mt = trips.filter((t) => inMonth(t.tripDate));
    const billTotal = mb.reduce((s, b) => s + b.amount, 0);
    rows.push({
      month: m,
      year: y,
      flat: r2(weeksIn(y, m) * acc.homeOffice.flatWeekly),
      percent: r2((billTotal * acc.homeOffice.percent) / 100),
      bills: r2(billTotal),
      billCount: mb.length,
      miles: r2(mt.reduce((s, t) => s + tripMiles(t), 0)),
      mileage: r2(mt.reduce((s, t) => s + (claims.get(t.id) || 0), 0)),
      unsure: mt.filter((t) => t.unsure).length,
      noPurpose: mt.filter((t) => !(t.purpose || "").trim()).length,
    });
  }
  return rows;
}

/** Things worth a look before handing over */
export function yearGaps(rows) {
  const gaps = [];
  const noBills = rows.filter((r) => r.billCount === 0);
  if (noBills.length && rows.some((r) => r.billCount))
    gaps.push(
      `No bills for ${noBills.length} month${noBills.length === 1 ? "" : "s"}`,
    );
  const unsure = rows.reduce((s, r) => s + r.unsure, 0);
  if (unsure)
    gaps.push(`${unsure} trip${unsure === 1 ? "" : "s"} marked "Not sure"`);
  const noPurpose = rows.reduce((s, r) => s + r.noPurpose, 0);
  if (noPurpose)
    gaps.push(`${noPurpose} trip${noPurpose === 1 ? "" : "s"} with no purpose`);
  return gaps;
}

/**
 * Estimated home office + mileage for one month, for Reports — or null when
 * estimates are off, or the accountant's figures for that year are in (they
 * are then real expenses).
 */
export function monthEstimate({ month, year, bills, trips, settings }) {
  const hm = homeMileageSettings(settings);
  if (!hm.showEstimates) return null;
  const acc = accountsSettings(settings);
  const fy = financialYear(new Date(year, month, 15), acc);
  if (hm.years[iso(fy.end)]?.expenseIds?.some(Boolean)) return null;
  const row = yearSummary({
    fy: { start: new Date(year, month, 1), end: new Date(year, month + 1, 0) },
    bills,
    trips,
    settings,
  })[0];
  if (!row) return null;
  const home = acc.homeOffice.claimed === "percent" ? row.percent : row.flat;
  return r2(home + row.mileage);
}

export { iso as isoDate, fromIso };
