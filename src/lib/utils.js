export const uid = () =>
  `${Date.now()}_${Math.random().toString(36).substr(2, 7)}`;

export const fmt = (n) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
    n || 0,
  );

export const fmtD = (d) => (d ? new Date(d).toLocaleDateString("en-GB") : "—");

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const YEARS = Array.from(
  { length: 8 },
  (_, i) => new Date().getFullYear() - 2 + i,
);

export const currentMonth = () => new Date().getMonth();
export const currentYear = () => new Date().getFullYear();

// Returns "March 2026" style label
export const periodLabel = (month, year) => `${MONTHS[month]} ${year}`;

// ── Books start ──────────────────────────────────────────────────────────────
// settings.booksStart = "YYYY-MM", the first month whose records are kept in
// the app. Blank = all months (the default). Months before it pre-date the
// app: their invoices are "brought forward" — they count for money still to
// come in, but not for profit, staff costs or checks.
export const booksStartKey = (settings) => {
  const m = /^(\d{4})-(\d{2})$/.exec(settings?.booksStart || "");
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
};
export const isBeforeBooks = (settings, month, year) => {
  const k = booksStartKey(settings);
  return k != null && Number(year) * 12 + Number(month) < k;
};
export const booksStartLabel = (settings) => {
  const k = booksStartKey(settings);
  return k == null ? "" : `${MONTHS[k % 12]} ${Math.floor(k / 12)}`;
};

// ── Who we invoice (white-label) ─────────────────────────────────────────────
// The default billing recipient's short name (e.g. "WSCC"), else its name,
// else "Client" — for labels, so no client's name is written into the app.
export const clientLabelOf = (billingRecipients) => {
  const r =
    billingRecipients?.find((x) => x.isDefault) || billingRecipients?.[0];
  return r?.shortName || r?.name || "Client";
};

// ── Invoice number matching (B-30) ───────────────────────────────────────────
// One key per invoice: "INV-1407", "1407" and "Route 1407" all match, but a
// revision ("5012-R1") and a credit note ("CN-5012", "CN-5012-2") each keep
// their own key, so they never pick up another invoice's money.
export const invoiceKey = (n) => {
  let s = String(n ?? "")
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!s) return NaN;
  const credit = /^CN/.test(s);
  let tail = "";
  if (credit) {
    s = s.replace(/^CN-?/, "");
    const seq = s.match(/\d\D*-(\d{1,2})$/);
    if (seq) {
      tail = `-${parseInt(seq[1], 10)}`;
      s = s.slice(0, s.length - seq[1].length - 1);
    }
  }
  const rev = s.match(/(?:-?R\d+)+$/);
  if (rev) {
    tail =
      rev[0]
        .match(/R\d+/g)
        .map((r) => `-R${parseInt(r.slice(1), 10)}`)
        .join("") + tail;
    s = s.slice(0, rev.index);
  }
  const m = s.match(/(\d+)\D*$/);
  if (!m) return s;
  return `${credit ? "CN-" : ""}${parseInt(m[1], 10)}${tail}`;
};

// The invoice a remittance line actually pays. When an invoice has been
// replaced by a revision, the money follows on to the live one — WSCC pays
// "1500" and it lands on the corrected invoice, whether that's kept as 1500
// or saved here as 1500-R1. Credit notes keep their own number.
export const liveInvoiceFor = (invoices, number) => {
  const list = invoices || [];
  const k = invoiceKey(number);
  const same = list.filter((i) => invoiceKey(i.invoiceNumber) === k);
  let inv = same.find((i) => !i.isRevised) || same[0] || null;
  const seen = new Set();
  while (inv?.isRevised && inv.revisedBy && !seen.has(inv.id)) {
    seen.add(inv.id);
    // follow the link first — a revision can keep the same number
    const next =
      list.find(
        (i) => i.originalInvoiceId === inv.id && i.type !== "credit_note",
      ) ||
      list.find((i) => i.id !== inv.id && i.invoiceNumber === inv.revisedBy);
    if (!next) break;
    inv = next;
  }
  return inv;
};

// ── Staff pickers (B-31) ─────────────────────────────────────────────────────
// Staff who have left (or are suspended) aren't offered for new work, but stay
// in a dropdown where they're already chosen, so older records still read right.
export const isActiveStaff = (s) => !s?.status || s.status === "active";
export const pickStaff = (list, current) =>
  (list || []).filter((s) => isActiveStaff(s) || s.id === current);
export const staffLabel = (s) =>
  isActiveStaff(s)
    ? s.name
    : `${s.name} (${s.status === "inactive" ? "left" : s.status})`;

/** The VAT rate in Settings, as a percentage. 0 is a real rate; empty = 20 */
export const vatRateOf = (settings) => {
  const v = settings?.vatRate;
  return v === "" || v == null || isNaN(Number(v)) ? 20 : Number(v);
};

// ── Route number helpers ─────────────────────────────────────────────────────
export const cleanNum = (n) =>
  String(n || "")
    .replace(/^route\s+/i, "")
    .trim();

/** The route with this number ("3474", "Route 3474", "R3474" all match) */
export const routeForNumber = (routes, num) => {
  const key = (n) => cleanNum(n).replace(/^R/i, "").toLowerCase();
  const k = key(num);
  return k ? (routes || []).find((r) => key(r.number) === k) : undefined;
};

// ── Route run days ───────────────────────────────────────────────────────────
// A route's first and last run day (either can be empty = no limit). Dates are
// "YYYY-MM-DD", so they compare as text.
const dayKey = (d) =>
  typeof d === "string" ? d.slice(0, 10) : d.toLocaleDateString("en-CA");

/** True when the date is within the route's first and last run days */
export const routeRunsOn = (route, date) => {
  const k = dayKey(date);
  return (
    (!route?.firstRunDay || k >= route.firstRunDay) &&
    (!route?.lastRunDay || k <= route.lastRunDay)
  );
};

/** True when the route runs on at least one day of the month (month 0–11) */
export const routeRunsInMonth = (route, month, year) => {
  const mm = String(month + 1).padStart(2, "0");
  return (
    (!route?.firstRunDay || route.firstRunDay <= `${year}-${mm}-31`) &&
    (!route?.lastRunDay || route.lastRunDay >= `${year}-${mm}-01`)
  );
};

/** "Starts 12 Oct" / "Ends 20 Nov" / "Ended 20 Nov" for a route, or null */
export const routeRunDatesLabel = (route, today = new Date()) => {
  const t = dayKey(today);
  const short = (k) => {
    const d = new Date(`${k}T12:00:00`);
    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      ...(k.slice(0, 4) !== t.slice(0, 4) ? { year: "numeric" } : {}),
    });
  };
  if (route?.firstRunDay && route.firstRunDay > t)
    return { kind: "starts", label: `Starts ${short(route.firstRunDay)}` };
  if (route?.lastRunDay)
    return route.lastRunDay < t
      ? { kind: "ended", label: `Ended ${short(route.lastRunDay)}` }
      : { kind: "ends", label: `Ends ${short(route.lastRunDay)}` };
  return null;
};

// ── Allocation cost helpers ──────────────────────────────────────────────────
// Total cost of a single allocation across all staff
export const getAllocTotalCost = (a) => {
  const coverTotal =
    a.coverEntries?.length > 0
      ? a.coverEntries.reduce((s, c) => s + (Number(c.amount) || 0), 0)
      : Number(a.tempAmount) || 0;
  return (
    (Number(a.regularAmount) || 0) +
    coverTotal +
    (Number(a.paAmount) || 0) +
    (a.additiveEntries || []).reduce((s, e) => s + (Number(e.amount) || 0), 0)
  );
};

// ── Cover PAs ────────────────────────────────────────────────────────────────
// Cover PAs are kept in allocation.coverEntries with role "pa"; anything else
// in coverEntries is a cover driver. Totals and pay treat both the same.
export const isPaCover = (c) => c?.role === "pa";

// Days each PA worked, from attendance records already filtered to one route,
// month and its run days. Split runs count 0.5 each for the AM and PM PA.
export const paDaysFromAttendance = (records = []) => {
  const byPA = {};
  const add = (id, name, days) => {
    const key = id || (name ? `name:${name.trim().toLowerCase()}` : null);
    if (!key) return;
    if (!byPA[key])
      byPA[key] = {
        staffId: id || "",
        name: name || "",
        isExternal: !id,
        days: 0,
      };
    byPA[key].days += days;
  };
  records.forEach((a) => {
    if (a.isSplitRun) {
      if (a.amPaId || a.amPaName) add(a.amPaId, a.amPaName, 0.5);
      if (a.pmPaId || a.pmPaName) add(a.pmPaId, a.pmPaName, 0.5);
      return;
    }
    const days = a.daysValue ?? 1;
    if (a.paId) add(a.paId, a.paName, days);
    else if (a.isExternalPA && a.externalPAName)
      add(null, a.externalPAName, days);
    else if (a.paName) add(null, a.paName, days);
  });
  return Object.values(byPA);
};

// Amount earned by a specific staff member from a single allocation.
// Adds up EVERY role they have on it (main driver, cover, PA, additive
// bands) — someone can be cover and also get an additive band.
export const getAllocAmountForStaff = (a, staffId) => {
  if (!staffId) return 0;
  let total = 0;
  if (a.regularStaffId === staffId) total += Number(a.regularAmount) || 0;
  if (a.coverEntries?.length > 0) {
    a.coverEntries
      .filter((c) => c.staffId === staffId)
      .forEach((c) => {
        total += Number(c.amount) || 0;
      });
  } else if (a.tempStaffId === staffId) {
    total += Number(a.tempAmount) || 0; // older allocations: single cover
  }
  if (a.paStaffId === staffId) total += Number(a.paAmount) || 0;
  (a.additiveEntries || [])
    .filter((e) => e.staffId === staffId)
    .forEach((e) => {
      total += Number(e.amount) || 0;
    });
  return Math.round(total * 100) / 100;
};

// Human-readable detail of what a staff member earned from an allocation
// (every role they had on it, joined with " + ")
export const getAllocDetailForStaff = (a, staffId) => {
  if (!staffId) return "";
  const parts = [];
  if (a.regularStaffId === staffId)
    parts.push(`${a.regularDays} days × ${fmt(a.regularRate)}`);
  if (a.coverEntries?.length > 0) {
    a.coverEntries
      .filter((c) => c.staffId === staffId)
      .forEach((e) =>
        parts.push(
          `${e.days} days × ${fmt(e.rate)} (${isPaCover(e) ? "cover PA" : "cover"})`,
        ),
      );
  } else if (a.tempStaffId === staffId) {
    parts.push(`${a.tempDays} days × ${fmt(a.tempRate)} (cover)`);
  }
  if (a.paStaffId === staffId)
    parts.push(`${a.paDays} days × ${fmt(a.paRate)} (PA)`);
  (a.additiveEntries || [])
    .filter((e) => e.staffId === staffId)
    .forEach((e) =>
      parts.push(`${e.days} days × ${fmt(e.rate)} (${e.description})`),
    );
  return parts.join(" + ");
};

/**
 * A copy of a record that's safe to put in a page we write ourselves (print
 * views): anything typed by an applicant or driver shows as plain text.
 */
export const safeForHtml = (value) => {
  if (typeof value === "string")
    return value.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  if (Array.isArray(value)) return value.map(safeForHtml);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, safeForHtml(v)]),
    );
  return value;
};
