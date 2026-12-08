// ── Deadlines (P2-16) ────────────────────────────────────────────────────────
// Company and tax deadlines worked out from Settings (year end, VAT quarters,
// PAYE), plus the operator's own deadlines (licences, insurance, vehicle
// inspections…). Stored in settings.deadlines — no table needed:
//   { done: { [key]: { doneAt, note } }, custom: [ … ], trackFrom: "YYYY-MM-DD" }
// VAT deadlines tick themselves from the VAT page (vat_returns).

import { accountsSettings, vatPeriodFor } from "./accounts";
import { hmrcObligations } from "./payroll";

const DAY = 86400000;
const lastDay = (y, m) => new Date(y, m + 1, 0);
const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const iso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
export const fromIso = (s) => {
  const [y, m, d] = String(s || "")
    .slice(0, 10)
    .split("-")
    .map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
};
const fmt = (d) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const DEADLINE_TYPES = {
  licence: "Licence",
  insurance: "Insurance",
  vehicle: "Vehicle",
  company: "Company",
  other: "Other",
};

export const REPEATS = {
  none: "Doesn't repeat",
  6: "Every 6 months",
  12: "Every year",
  24: "Every 2 years",
  36: "Every 3 years",
  60: "Every 5 years",
  custom: "Every … months",
};

// One-tap starters for "Add your own"
export const STARTERS = [
  {
    group: "Company",
    name: "Operator licence",
    type: "licence",
    repeat: "12",
    authority: true,
  },
  {
    group: "Company",
    name: "Company insurance",
    type: "insurance",
    repeat: "12",
  },
  {
    group: "Company",
    name: "Employers' & public liability insurance",
    type: "insurance",
    repeat: "12",
  },
  {
    group: "Company",
    name: "ICO data protection fee",
    type: "company",
    repeat: "12",
  },
  {
    group: "My taxi",
    name: "Taxi vehicle licence",
    type: "vehicle",
    repeat: "12",
    authority: true,
  },
  {
    group: "My taxi",
    name: "Taxi driver licence",
    type: "licence",
    repeat: "36",
    authority: true,
  },
  { group: "My taxi", name: "Taxi insurance", type: "insurance", repeat: "12" },
  {
    group: "My taxi",
    name: "6-month vehicle inspection",
    type: "vehicle",
    repeat: "6",
    authority: true,
  },
];

export const repeatMonths = (c) =>
  c.repeat === "custom"
    ? Math.max(1, Number(c.repeatMonths) || 0)
    : c.repeat && c.repeat !== "none"
      ? Number(c.repeat)
      : 0;

/** The next due date after a renewal: same day, n months on */
export const addMonths = (date, n) => {
  const d = new Date(date);
  const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  t.setDate(Math.min(day, lastDay(t.getFullYear(), t.getMonth()).getDate()));
  return t;
};

export function deadlineSettings(settings = {}) {
  const d = settings?.deadlines || {};
  return {
    done: d.done || {},
    custom: Array.isArray(d.custom) ? d.custom : [],
  };
}

// ── Company & tax ────────────────────────────────────────────────────────────

/**
 * Statutory deadlines due between `from` and `to`.
 * Each: { key, group:"tax", kind, title, sub, rule, due }
 */
function statutory(acc, from, to) {
  const out = [];
  const inRange = (d) => d >= from && d <= to;
  const add = (x) => inRange(x.due) && out.push({ group: "tax", ...x });

  // VAT — every period whose due date falls in range
  if (acc.vatRegistered) {
    let p = vatPeriodFor(from.getMonth(), from.getFullYear() - 1, acc);
    for (let i = 0; i < 40 && p.dueDate <= to; i++) {
      add({
        key: `vat:${p.key}`,
        kind: "vat",
        periodKey: p.key,
        title: `VAT return and payment — ${p.label}`,
        rule:
          acc.vatPeriodLength === "year"
            ? "2 months after the VAT year ends"
            : "1 month and 7 days after the period ends",
        due: p.dueDate,
        link: "/vat",
      });
      const next = new Date(p.end.getFullYear(), p.end.getMonth() + 1, 1);
      p = vatPeriodFor(next.getMonth(), next.getFullYear(), acc);
    }
  }

  // PAYE — tax months end on the 5th; payment due on the 22nd
  const y0 = from.getFullYear() - 1;
  const y1 = to.getFullYear() + 1;
  if (acc.payeFrequency === "monthly" || acc.payeFrequency === "quarterly") {
    const q = acc.payeFrequency === "quarterly";
    for (let y = y0; y <= y1; y++)
      for (let m = 0; m < 12; m++) {
        if (q && ![0, 3, 6, 9].includes(m)) continue; // 5 Jan/Apr/Jul/Oct
        const end = new Date(y, m, 5);
        const start = new Date(y, m - (q ? 3 : 1), 6);
        add({
          key: `paye:${iso(end)}`,
          kind: "paye",
          title: `PAYE payment — ${q ? "quarter" : "tax month"} ${start.getDate()} ${start.toLocaleDateString("en-GB", { month: "short" })} to 5 ${end.toLocaleDateString("en-GB", { month: "short" })}`,
          rule: "22nd after the period ends (paying online)",
          due: new Date(y, m, 22),
        });
      }
    for (let y = y0; y <= y1; y++) {
      add({
        key: `paye-ye:${y}`,
        kind: "paye",
        title: `Payroll year end — final submission (FPS/EPS) for ${y - 1}/${String(y % 100).padStart(2, "0")}`,
        rule: "By 19 April after the tax year ends",
        due: new Date(y, 3, 19),
      });
      add({
        key: `p60:${y}`,
        kind: "paye",
        title: `P60s to employees for ${y - 1}/${String(y % 100).padStart(2, "0")}`,
        rule: "By 31 May after the tax year ends",
        due: new Date(y, 4, 31),
      });
    }
  }
  if (acc.p11d)
    for (let y = y0; y <= y1; y++) {
      add({
        key: `p11d:${y}`,
        kind: "paye",
        title: `P11D and P11D(b) — benefits for ${y - 1}/${String(y % 100).padStart(2, "0")}`,
        rule: "By 6 July after the tax year ends",
        due: new Date(y, 6, 6),
      });
      add({
        key: `class1a:${y}`,
        kind: "paye",
        title: `Class 1A National Insurance on benefits for ${y - 1}/${String(y % 100).padStart(2, "0")}`,
        rule: "By 22 July (paying online)",
        due: new Date(y, 6, 22),
      });
    }

  // Year-end deadlines — for each financial year end
  const endM = Number(acc.yearEndMonth);
  for (let y = y0 - 1; y <= y1; y++) {
    const fy = lastDay(y, endM);
    const label = `year to ${fmt(fy)}`;
    const accountsDue = lastDay(y, endM + 9);
    add({
      key: `accounts:${iso(fy)}`,
      kind: "company",
      title: `Annual accounts to Companies House — ${label}`,
      rule: "9 months after the year end",
      due: accountsDue,
    });
    add({
      key: `ct:${iso(fy)}`,
      kind: "ct",
      title: `Corporation Tax payment — ${label}`,
      rule: "9 months and 1 day after the year end",
      due: new Date(accountsDue.getTime() + DAY),
    });
    add({
      key: `ct600:${iso(fy)}`,
      kind: "ct",
      title: `Company tax return (CT600) — ${label}`,
      rule: "12 months after the year end",
      due: lastDay(y + 1, endM),
    });
  }

  // Confirmation statement — 14 days after the review date each year
  const cd = Number(acc.confirmationDay);
  const cm = acc.confirmationMonth;
  if (cd && cm !== "" && cm != null)
    for (let y = y0; y <= y1; y++) {
      const review = new Date(y, Number(cm), cd);
      add({
        key: `cs:${y}`,
        kind: "company",
        title: `Confirmation statement (review date ${fmt(review)})`,
        rule: "Within 14 days of the review date",
        due: new Date(review.getTime() + 14 * DAY),
      });
    }

  return out;
}

// ── Everything, with status ──────────────────────────────────────────────────

/**
 * All deadlines from "Track deadlines from" to 12 months ahead, with status.
 * opts: { settings, vatReturns, showTax, now }
 * Each item: { key, group: "tax"|"own", title, sub, rule, due, remindDays,
 *   status: "done"|"overdue"|"soon"|"upcoming", daysLeft, done, custom }
 */
export function buildDeadlines({
  settings,
  vatReturns = [],
  hmrcPayments = [],
  payrollRuns = [],
  showTax = true,
  now = new Date(),
}) {
  const acc = accountsSettings(settings);
  const { done, custom } = deadlineSettings(settings);
  const today = startOfDay(now);
  // Look back only as far as "Track deadlines from" (default 3 months), so
  // older deadlines the accountant already dealt with don't show as overdue
  const from =
    fromIso(settings?.deadlines?.trackFrom) ||
    new Date(today.getFullYear(), today.getMonth() - 3, today.getDate());
  const to = new Date(
    today.getFullYear() + 1,
    today.getMonth(),
    today.getDate(),
  );
  const remindTax = Number(acc.deadlineRemindDays) || 14;
  const vatByKey = Object.fromEntries(vatReturns.map((r) => [r.periodKey, r]));
  // What's owed and paid per PAYE period / year end (Payroll & HMRC)
  const owed = Object.fromEntries(
    hmrcObligations({ settings, payrollRuns, vatReturns, hmrcPayments }).map(
      (o) => [`${o.kind}:${o.key}`, o],
    ),
  );

  const items = [];
  if (showTax)
    statutory(acc, from, to).forEach((x) => {
      let d = done[x.key] || null;
      let note = "";
      // PAYE and Corporation Tax tick themselves once a payment is recorded
      // on Payroll & HMRC (P2-15); a part payment leaves it open
      const o =
        x.key.startsWith("paye:") || x.key.startsWith("ct:")
          ? owed[x.key]
          : null;
      if (!d && o?.payments.length) {
        if (o.status === "short")
          note = `Paid £${o.paid.toFixed(2)} — £${(-o.diff).toFixed(2)} short`;
        else
          d = {
            doneAt: o.payments
              .map((h) => h.paidDate)
              .sort()
              .pop(),
            auto: true,
            note: `Paid £${o.paid.toFixed(2)} (Payroll & HMRC)`,
          };
      }
      if (x.kind === "vat") {
        const row = vatByKey[x.periodKey];
        if (!d && row?.status === "paid")
          d = { doneAt: row.paidAt || row.filedAt, auto: true };
        else if (!d && row?.status === "filed")
          note = "Filed — payment still due";
        else if (!d && acc.vatStartKey && x.periodKey < acc.vatStartKey)
          d = { auto: true, note: "Filed outside the app" };
      }
      items.push({ ...x, remindDays: remindTax, done: d, note });
    });

  custom.forEach((c) => {
    const due = fromIso(c.dueDate);
    if (!due) return;
    items.push({
      key: `own:${c.id}`,
      group: "own",
      kind: c.type || "other",
      title: c.name,
      sub: [c.authority, DEADLINE_TYPES[c.type]].filter(Boolean).join(" · "),
      rule: !repeatMonths(c)
        ? ""
        : c.repeat === "custom"
          ? `Every ${repeatMonths(c)} months`
          : REPEATS[c.repeat],
      due,
      remindDays: Number(c.remindDays) || 30,
      done: c.doneAt ? { doneAt: c.doneAt, note: c.doneNote } : null,
      custom: c,
    });
  });

  return items
    .map((x) => {
      const daysLeft = Math.round((startOfDay(x.due) - today) / DAY);
      const status = x.done
        ? "done"
        : daysLeft < 0
          ? "overdue"
          : daysLeft <= x.remindDays
            ? "soon"
            : "upcoming";
      return { ...x, daysLeft, status };
    })
    .sort((a, b) => a.due - b.due);
}

/** What the Dashboard should flag: overdue or due soon, not done */
export const deadlineAlerts = (items) =>
  items.filter((x) => x.status === "overdue" || x.status === "soon");

export const dueText = (x) =>
  x.status === "done"
    ? "Done"
    : x.daysLeft < 0
      ? `Overdue ${-x.daysLeft} day${x.daysLeft === -1 ? "" : "s"}`
      : x.daysLeft === 0
        ? "Due today"
        : `Due in ${x.daysLeft} day${x.daysLeft === 1 ? "" : "s"}`;

export { iso as isoDate, fmt as fmtDate };
