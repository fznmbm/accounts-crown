// ── Accounts settings and periods ───────────────────────────────────────────
// Phase 2 (Company Accounts). Every accounts page reads its settings through
// accountsSettings(), so missing values always fall back to sensible
// defaults, and works out VAT periods, the financial year and the tax year
// from here, so they always agree.
//
// Stored in settings.accounts (no table needed).

import { MONTHS_SHORT } from "./utils";

export const ACCOUNTS_DEFAULTS = {
  vatRegistered: true,
  // standard: VAT due on invoices issued · cash: VAT due when paid ·
  // flat: a fixed % of gross takings
  vatScheme: "standard",
  flatRatePercent: "",
  flatRateTurnover: "invoiced", // flat rate: % of invoiced | received
  staffInBox7: true, // driver/PA payments go in Box 7 (no VAT)
  vatStartKey: "", // first return done in the app, "YYYY-MM"; "" = all
  vatPeriodLength: "quarter", // quarter | month | year (annual accounting)
  vatYearEndMonth: 2, // annual accounting: 0-11 month the VAT year ends
  // Which months quarters end in (HMRC "stagger"):
  // 1 = Mar/Jun/Sep/Dec · 2 = Apr/Jul/Oct/Jan · 3 = May/Aug/Nov/Feb
  vatStagger: 1,
  yearEndMonth: 2, // 0-11; 2 = 31 March
  payeFrequency: "none", // none | monthly | quarterly
  p11d: false, // gives benefits in kind → P11D deadlines
  // Confirmation statement review date (Companies House), "" = not set
  confirmationDay: "",
  confirmationMonth: "", // 0-11
  deadlineRemindDays: 14, // company & tax deadlines: flag this many days before
  homeOffice: {
    flatWeekly: 6, // HMRC flat rate, £ a week
    percent: 25, // share of household bills
    claimed: "flat", // flat | percent
  },
  mileage: {
    carFirst: 0.45, // £ a mile, first 10,000 business miles in a tax year
    carAfter: 0.25,
    carThreshold: 10000,
    motorcycle: 0.24,
    bicycle: 0.2,
  },
};

// Starter list for expense categories (P2-08). Each client can rename,
// add or hide them in Expenses → Categories; stored in
// settings.accounts.expenseCategories as [{ name, hidden }].
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Fuel",
  "Vehicle repairs & servicing",
  "Vehicle insurance",
  "Vehicle tax & MOT",
  "Licensing & badges",
  "DBS & training",
  "Phone & internet",
  "Software & subscriptions",
  "Accountancy & legal",
  "Bank charges",
  "Office & stationery",
  "Advertising",
  "Parking & tolls",
  "Uniform & equipment",
  "Use of home",
  "Mileage allowance",
  "Other",
];

/** The expense categories, with the starter list when none are saved */
export const expenseCategories = (settings = {}) => {
  const saved = settings?.accounts?.expenseCategories;
  return Array.isArray(saved) && saved.length
    ? saved
    : DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ name, hidden: false }));
};

export const PAID_FROM = {
  company_bank: "Company bank",
  company_card: "Company card",
  director: "Director (personally)",
  cash: "Cash",
};

/** Split a gross amount at a VAT rate: { net, vat } */
export const splitGross = (gross, rate) => {
  const g = Number(gross) || 0;
  const r = Number(rate) || 0;
  const vat = Math.round(((g * r) / (100 + r)) * 100) / 100;
  return { net: Math.round((g - vat) * 100) / 100, vat };
};

/** Settings with defaults filled in */
export function accountsSettings(settings = {}) {
  const a = settings?.accounts || {};
  return {
    ...ACCOUNTS_DEFAULTS,
    ...a,
    homeOffice: { ...ACCOUNTS_DEFAULTS.homeOffice, ...(a.homeOffice || {}) },
    mileage: { ...ACCOUNTS_DEFAULTS.mileage, ...(a.mileage || {}) },
  };
}

export const VAT_SCHEMES = {
  standard: "Standard (VAT due on invoices issued)",
  cash: "Cash accounting (VAT due when you're paid)",
  flat: "Flat rate (a fixed % of takings)",
};

export const STAGGERS = {
  1: "Mar · Jun · Sep · Dec",
  2: "Apr · Jul · Oct · Jan",
  3: "May · Aug · Nov · Feb",
};

const lastDay = (y, m) => new Date(y, m + 1, 0);
const fmtDay = (d) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

// The 0-11 months a VAT period can end in
export const vatEndMonths = (acc) =>
  acc.vatPeriodLength === "month"
    ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    : acc.vatPeriodLength === "year"
      ? [Number(acc.vatYearEndMonth ?? 2)]
      : [0, 1, 2, 3].map((i) => (Number(acc.vatStagger) + 1 + i * 3) % 12);

// Months in one VAT period
const periodMonths = (acc) =>
  acc.vatPeriodLength === "month" ? 1 : acc.vatPeriodLength === "year" ? 12 : 3;

/**
 * The VAT period containing a month.
 * Returns { key, start, end, label, dueDate, months: [{month, year}] }.
 * key is "YYYY-MM" of the end month (1-based), e.g. "2026-11".
 */
export function vatPeriodFor(month, year, acc) {
  const ends = vatEndMonths(acc);
  let y = Number(year);
  let m = Number(month);
  // walk forward to the first end month
  let guard = 0;
  while (!ends.includes(m) && guard++ < 12) {
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  const len = periodMonths(acc);
  const end = lastDay(y, m);
  const start = new Date(y, m - len + 1, 1);
  const months = [];
  for (let i = len - 1; i >= 0; i--) {
    const d = new Date(y, m - i, 1);
    months.push({ month: d.getMonth(), year: d.getFullYear() });
  }
  // Return and payment due 1 month and 7 days after the period ends;
  // annual accounting: 2 months after the VAT year ends
  const dueDate = len === 12 ? lastDay(y, m + 2) : new Date(y, m + 2, 7);
  const sy = start.getFullYear();
  const label =
    len === 1
      ? `${MONTHS_SHORT[m]} ${y}`
      : sy === y
        ? `${MONTHS_SHORT[start.getMonth()]}–${MONTHS_SHORT[m]} ${y}`
        : `${MONTHS_SHORT[start.getMonth()]} ${sy}–${MONTHS_SHORT[m]} ${y}`;
  return {
    key: `${y}-${String(m + 1).padStart(2, "0")}`,
    start,
    end,
    label,
    dueDate,
    months,
  };
}

/** The last `count` VAT periods up to and including the current one, newest first */
export function recentVatPeriods(acc, count = 8, now = new Date()) {
  const out = [];
  let p = vatPeriodFor(now.getMonth(), now.getFullYear(), acc);
  for (let i = 0; i < count; i++) {
    out.push(p);
    const before = new Date(p.start.getFullYear(), p.start.getMonth() - 1, 1);
    p = vatPeriodFor(before.getMonth(), before.getFullYear(), acc);
  }
  return out;
}

/** The company's financial year containing a date */
export function financialYear(date, acc) {
  const d = new Date(date);
  const endM = Number(acc.yearEndMonth);
  let endY = d.getFullYear();
  if (d.getMonth() > endM) endY += 1;
  const end = lastDay(endY, endM);
  const start = new Date(endY - 1, endM + 1, 1);
  return { start, end, label: `Year to ${fmtDay(end)}` };
}

/** The UK tax year (6 April – 5 April) containing a date */
export function taxYear(date) {
  const d = new Date(date);
  const y =
    d.getMonth() > 3 || (d.getMonth() === 3 && d.getDate() >= 6)
      ? d.getFullYear()
      : d.getFullYear() - 1;
  return {
    start: new Date(y, 3, 6),
    end: new Date(y + 1, 3, 5),
    label: `${y}/${String((y + 1) % 100).padStart(2, "0")}`,
  };
}

export { fmtDay };
