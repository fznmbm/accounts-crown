// ── Month Close ──────────────────────────────────────────────────────────────
// The 7 steps of a month, what's still to sort out, and which earlier months
// are still open. Used by the Month Close page (and later the Dashboard), so
// they always agree. Built on the shared rules in invoiceGaps, monthStatus,
// money and notes.
//
// Steps (agreed in the audit plan, 30 Nov 2026):
//  1 Attendance        every active route has a register (never August)
//  2 Allocations       every route that ran has one allocation, in step
//                      with attendance (no duplicates, nothing out of date)
//  3 WSCC invoices     nothing worked-but-not-invoiced (holds allowed, listed)
//  4 Submissions       nobody to chase, nothing left to record
//  5 Reconcile         submissions match allocations (within £1)
//  6 WSCC paid         everything invoiced has been received
//  7 Staff paid        nobody still owed for the month
// Important notes for the month must be ticked as read before closing.

import { MONTHS, MONTHS_SHORT, cleanNum, fmt, isBeforeBooks } from "./utils";
import { getInvoiceGaps, HOLD_REASONS } from "./invoiceGaps";
import { getExpectedSubmissions, getPayables } from "./monthStatus";
import { getMonthMoney } from "./money";
import { invoicesToRevise } from "./invoiceCheck";
import { preInvoiceCheck } from "./preInvoiceCheck";
import { checkClaim } from "./claimCheck";
import { notesFor, pk } from "./notes";
import {
  calcAllocation,
  routeMonthRecords,
  allocationDrift,
  holidayRuns,
  lostHolidayDays,
} from "./allocationCalc";

const DAY = 86400000;

/** The close record for a month, if it's closed (reopened ones don't count) */
export const closeFor = (monthCloses = [], month, year) =>
  monthCloses.find(
    (c) => c.month === month && c.year === year && c.status === "closed",
  ) || null;

export const isMonthClosed = (monthCloses, month, year) =>
  !!closeFor(monthCloses, month, year);

const step = (key, label, link, done, total, extra = {}) => ({
  key,
  label,
  link,
  done,
  total,
  status:
    total === 0
      ? "none"
      : done >= total
        ? extra.warn
          ? "warn"
          : "done"
        : "todo",
  ...extra,
});

/**
 * Everything about closing one month.
 * Pass the arrays straight from useApp(); month is 0-11.
 */
export function getMonthClose({
  month,
  year,
  routes = [],
  attendance = [],
  holidays = [],
  allocations = [],
  invoices = [],
  invoiceHolds = [],
  submissions = [],
  staff = [],
  payments = [],
  staffCharges = [],
  remittances = [],
  notes = [],
  monthCloses = [],
  mustSubmitTypes = null,
  client = "Client", // who we invoice, e.g. "WSCC" (clientLabelOf)
  now = new Date(),
}) {
  const m = Number(month);
  const y = Number(year);
  const label = `${MONTHS[m]} ${y}`;
  const exceptions = [];
  // severity: "todo" blocks a clean close; "info" is listed but doesn't
  const add = (stepKey, text, action, severity = "todo", kind = stepKey) =>
    exceptions.push({ step: stepKey, kind, text, action, severity });

  // ── 1–3 from the invoice-gap rules ─────────────────────────────────────
  const gaps = getInvoiceGaps({
    routes,
    invoices,
    attendance,
    invoiceHolds,
    months: [{ month: m, year: y }],
    now: now.getTime(),
  });
  const cells = gaps.rows.map(({ route, cells: [c] }) => ({ route, ...c }));
  const routeName = (r) => `Route ${cleanNum(r.number)}`;

  // 1 Attendance
  // Routes expected to have a register: those that have one this month,
  // plus active routes flagged as missing one (from their first register on)
  const hasRegister = (r) =>
    attendance.some((a) => a.routeId === r.id && a.month === m && a.year === y);
  const activeCells = cells.filter(
    (c) =>
      c.route.active &&
      !c.route.suspended &&
      (hasRegister(c.route) || c.status === "no_register"),
  );
  const noRegister = cells.filter((c) => c.status === "no_register");
  noRegister.forEach((c) =>
    add("attendance", `${routeName(c.route)} has no register`, {
      label: "Open attendance",
      to: "/attendance",
    }),
  );
  const s1 =
    m === 7
      ? step("attendance", "Attendance", "/attendance", 0, 0, {
          detail: "August — no school runs",
        })
      : step(
          "attendance",
          "Attendance",
          "/attendance",
          activeCells.length - noRegister.length,
          activeCells.length,
          {
            detail: `${activeCells.length - noRegister.length} / ${activeCells.length} routes have a register`,
          },
        );

  // Days recorded as run on a holiday (B-25) — listed, not blocking: a route
  // can genuinely run on a day that's a holiday for others
  const hol = holidayRuns(attendance, holidays, m, y);
  if (hol.length)
    add(
      "attendance",
      `${hol.length} day${hol.length === 1 ? "" : "s"} recorded as run on a holiday (${[
        ...new Set(
          hol.map((a) =>
            routeName(
              routes.find((r) => r.id === a.routeId) || { number: "?" },
            ),
          ),
        ),
      ].join(", ")}) — check they really ran`,
      { label: "Open attendance", to: "/attendance" },
      "info",
      "holiday_runs",
    );

  // …and the reverse: a day marked as holiday that the calendar doesn't have
  const lost = lostHolidayDays(attendance, holidays, m, y);
  if (lost.length)
    add(
      "attendance",
      `${lost.length} day${lost.length === 1 ? "" : "s"} marked as holiday but not in the Holiday Calendar (${[
        ...new Set(
          lost.map((a) =>
            routeName(
              routes.find((r) => r.id === a.routeId) || { number: "?" },
            ),
          ),
        ),
      ].join(", ")}) — add them to the calendar or mark as run`,
      { label: "Open attendance", to: "/attendance" },
      "info",
      "holiday_lost",
    );

  s1.items = activeCells.map((c) =>
    c.status === "no_register"
      ? { state: "bad", text: `${routeName(c.route)} — no register` }
      : {
          state: "ok",
          text: `${routeName(c.route)} — ${c.days} day${c.days === 1 ? "" : "s"} run`,
        },
  );

  // 2 Allocations — every route that ran
  const ran = cells.filter((c) => c.days > 0);
  const hasAlloc = (r) =>
    allocations.some(
      (a) =>
        a.month === m &&
        a.year === y &&
        (a.routeId === r.id || cleanNum(a.routeNumber) === cleanNum(r.number)),
    );
  const unallocated = ran.filter((c) => !hasAlloc(c.route));
  unallocated.forEach((c) =>
    add(
      "allocations",
      `${routeName(c.route)} ran ${c.days} day${c.days === 1 ? "" : "s"} but has no allocation`,
      { label: "Open allocations", to: "/allocations" },
    ),
  );

  // One allocation per route, in step with the attendance register
  const monthAllocs = allocations.filter((a) => a.month === m && a.year === y);
  const allocCount = (r) =>
    monthAllocs.filter((a) => a.routeId === r.id).length;
  const isStale = (r) => {
    const a = monthAllocs.find((x) => x.routeId === r.id);
    if (!a) return false;
    const calc = calcAllocation({
      route: r,
      records: routeMonthRecords(attendance, r, m, y),
      staff,
      month: m,
      year: y,
    });
    return !!calc && allocationDrift(a, calc).length > 0;
  };
  const allocProblem = (c) =>
    !hasAlloc(c.route)
      ? "no allocation"
      : allocCount(c.route) > 1
        ? `${allocCount(c.route)} allocations (duplicate)`
        : isStale(c.route)
          ? "allocation out of date with attendance"
          : null;
  const problems = new Map(ran.map((c) => [c.route.id, allocProblem(c)]));
  ran
    .filter((c) => hasAlloc(c.route) && problems.get(c.route.id))
    .forEach((c) =>
      add(
        "allocations",
        `${routeName(c.route)} — ${problems.get(c.route.id)}`,
        allocCount(c.route) > 1
          ? { label: "Open allocations", to: "/allocations" }
          : { label: "Update on Attendance", to: "/attendance" },
      ),
    );
  const okCount = ran.filter((c) => !problems.get(c.route.id)).length;
  const s2 = step(
    "allocations",
    "Allocations",
    "/allocations",
    okCount,
    ran.length,
    {
      detail: `${okCount} / ${ran.length} routes that ran are allocated and up to date`,
    },
  );

  s2.items = ran.map((c) =>
    problems.get(c.route.id)
      ? {
          state: "bad",
          text: `${routeName(c.route)} — ran ${c.days} days, ${problems.get(c.route.id)}`,
        }
      : {
          state: "ok",
          text: `${routeName(c.route)} — ran ${c.days} days, allocated`,
        },
  );

  // 3 WSCC invoices
  const invoiced = cells.filter((c) => ["paid", "unpaid"].includes(c.status));
  const missed = cells.filter((c) => c.status === "missed");
  const held = cells.filter((c) => c.status === "hold");
  missed.forEach((c) =>
    add(
      "invoices",
      `${routeName(c.route)} worked but not invoiced (about ${fmt(c.estValue)} + VAT)`,
      {
        label: "Generate invoice",
        to: "/invoices",
        state: { holdRouteId: c.route.id },
      },
    ),
  );
  held.forEach((c) => {
    const daysHeld = Math.floor(
      (now.getTime() - (c.hold.createdAt || now.getTime())) / DAY,
    );
    add(
      "invoices",
      `${routeName(c.route)} on hold — ${HOLD_REASONS[c.hold.reason] || c.hold.reason} (${daysHeld} days)`,
      {
        label: "Open hold",
        to: "/invoices",
        state: { holdRouteId: c.route.id },
      },
      daysHeld > 30 ? "todo" : "info",
      "hold",
    );
  });
  // Invoices whose days no longer match attendance — revise, credit or check
  invoicesToRevise({
    invoices,
    routes,
    attendance,
    staff,
    holidays,
    month: m,
    year: y,
  }).forEach((x) =>
    add(
      "invoices",
      `Invoice #${x.invoice.invoiceNumber} (${routeName(x.route)}) has ${x.invoiced} day${x.invoiced === 1 ? "" : "s"}, attendance now ${x.recorded} — revise it or mark it as checked`,
      { label: "Open invoices", to: "/invoices" },
      "todo",
      "revise",
    ),
  );
  // Pre-invoice check: attendance against each route's schedule — listed
  // (it can be genuine), not blocking
  let preIssues = 0;
  routes
    .filter((r) =>
      attendance.some(
        (a) => a.routeId === r.id && a.month === m && a.year === y,
      ),
    )
    .forEach((r) =>
      preInvoiceCheck({
        route: r,
        attendance,
        holidays,
        month: m,
        year: y,
      }).issues.forEach((i) => {
        preIssues++;
        add(
          "invoices",
          `${routeName(r)}: ${i.text}`,
          { label: "Open attendance", to: "/attendance" },
          "info",
          "pre_invoice",
        );
      }),
    );
  const toReviseCount = exceptions.filter((e) => e.kind === "revise").length;
  const needInvoice = invoiced.length + missed.length + held.length;
  const s3 = step(
    "invoices",
    `${client} invoices`,
    "/invoices",
    invoiced.length + held.length,
    needInvoice,
    {
      warn: held.length > 0 || toReviseCount > 0 || preIssues > 0,
      detail: [
        `${invoiced.length} sent`,
        held.length && `${held.length} on hold`,
        missed.length && `${missed.length} missing`,
        toReviseCount && `${toReviseCount} to revise`,
        preIssues &&
          `${preIssues} attendance check${preIssues === 1 ? "" : "s"}`,
      ]
        .filter(Boolean)
        .join(" · "),
    },
  );

  s3.items = [...invoiced, ...held, ...missed]
    .sort(
      (a, b) =>
        (parseInt(cleanNum(a.route.number)) || 0) -
        (parseInt(cleanNum(b.route.number)) || 0),
    )
    .map((c) =>
      c.status === "hold"
        ? {
            state: "warn",
            text: `${routeName(c.route)} — on hold (${HOLD_REASONS[c.hold.reason] || c.hold.reason})`,
          }
        : c.status === "missed"
          ? {
              state: "bad",
              text: `${routeName(c.route)} — not invoiced (ran ${c.days} days)`,
            }
          : {
              state: "ok",
              text: `${routeName(c.route)} — #${c.invoice.invoiceNumber}, ${c.status === "paid" ? "paid" : "awaiting payment"}`,
            },
    );

  // ── 4–5 staff submissions ──────────────────────────────────────────────
  const subs = getExpectedSubmissions({
    month: m,
    year: y,
    allocations,
    staff,
    submissions,
    mustSubmitTypes,
  });
  const toDo = subs.people.filter(
    (p) => p.needsChasing || (p.canRecordByOffice && !p.received),
  );
  toDo.forEach((p) =>
    add(
      "submissions",
      p.needsChasing
        ? `${p.name} hasn't submitted their invoice (${fmt(p.expectedAmount)})${p.overdue ? " — overdue" : ""}`
        : `${p.name} — record their ${fmt(p.expectedAmount)} (no invoice needed)`,
      {
        label: p.needsChasing ? "Send reminder" : "Record",
        to: "/invoice-submissions",
      },
    ),
  );
  const s4 = step(
    "submissions",
    "Staff claims",
    "/invoice-submissions",
    subs.summary.expected - toDo.length,
    subs.summary.expected,
    {
      detail: `${subs.summary.received} / ${subs.summary.expected} received`,
    },
  );

  const SUB_LABEL = {
    approved: "approved",
    submitted: "submitted",
    office_recorded: "recorded by office",
    recalled: "recalled",
    rejected: "rejected",
    missing: "not received",
  };
  s4.items = subs.people.map((p) => ({
    state: p.received ? "ok" : p.needsChasing ? "bad" : "warn",
    text: `${p.name} (${p.category}) — ${SUB_LABEL[p.status] || p.status}, ${fmt(p.expectedAmount)}`,
  }));

  const withAmount = subs.people.filter(
    (p) => p.received && p.submission && p.submission.invoiceAmount != null,
  );
  // Portal claims are checked day by day against attendance (claim check);
  // office-recorded ones by total against allocations
  const isPortal = (p) =>
    p.submission.staffId &&
    ["submitted", "approved", "recalled"].includes(p.submission.status);
  const checkOf = new Map(
    withAmount
      .filter(isPortal)
      .map((p) => [
        p,
        checkClaim({ submission: p.submission, attendance, routes, staff }),
      ]),
  );
  const differs = (p) =>
    checkOf.has(p)
      ? !checkOf.get(p).matches
      : Math.abs(Number(p.submission.invoiceAmount) - p.expectedAmount) > 1;
  const mismatched = withAmount.filter(differs);
  mismatched.forEach((p) => {
    const c = checkOf.get(p);
    add(
      "reconcile",
      c
        ? `${p.name}: ${c.rows.length} day${c.rows.length === 1 ? " differs" : "s differ"} from attendance (claimed ${fmt(c.claimed)}, recorded ${fmt(c.recorded)})`
        : `${p.name} submitted ${fmt(p.submission.invoiceAmount)}, allocations say ${fmt(p.expectedAmount)}`,
      { label: "Check", to: "/invoice-submissions" },
    );
  });
  const s5 = step(
    "reconcile",
    "Claim check",
    "/invoice-submissions",
    withAmount.length - mismatched.length,
    withAmount.length,
    {
      detail: mismatched.length
        ? `${mismatched.length} claim${mismatched.length === 1 ? " differs" : "s differ"} from attendance`
        : `${withAmount.length} submission${withAmount.length === 1 ? "" : "s"} match`,
    },
  );

  s5.items = withAmount.map((p) => {
    const c = checkOf.get(p);
    if (c)
      return c.matches
        ? {
            state: "ok",
            text: `${p.name} — ${fmt(c.claimed)} matches attendance`,
          }
        : {
            state: "bad",
            text: `${p.name} — ${c.rows.length} day${c.rows.length === 1 ? " differs" : "s differ"} (claimed ${fmt(c.claimed)}, recorded ${fmt(c.recorded)})`,
          };
    const diff = Number(p.submission.invoiceAmount) - p.expectedAmount;
    return Math.abs(diff) > 1
      ? {
          state: "bad",
          text: `${p.name} — submitted ${fmt(p.submission.invoiceAmount)}, allocations ${fmt(p.expectedAmount)} (${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))})`,
        }
      : {
          state: "ok",
          text: `${p.name} — ${fmt(p.submission.invoiceAmount)} matches`,
        };
  });

  // ── 6–7 money ───────────────────────────────────────────────────────────
  const money = getMonthMoney({
    month: m,
    year: y,
    invoices,
    remittances,
    allocations,
    payments,
    now,
  });
  invoices
    .filter(
      (i) =>
        i.month === m &&
        i.year === y &&
        !i.isRevised &&
        i.type !== "credit_note" &&
        (Number(i.total) || 0) - (Number(i.paidAmount) || 0) > 0.01,
    )
    .forEach((i) =>
      add(
        "paid",
        `Invoice #${i.invoiceNumber} (Route ${cleanNum(i.routeNumber)}) — ${fmt((Number(i.total) || 0) - (Number(i.paidAmount) || 0))} not received${money.overdue ? " · overdue" : ""}`,
        { label: "View invoices", to: "/invoices" },
        money.overdue ? "todo" : "info",
      ),
    );
  const pct = (a, b) => (b > 0 ? Math.min(1, a / b) : 0);
  const paidItems = invoices
    .filter(
      (i) =>
        i.month === m &&
        i.year === y &&
        !i.isRevised &&
        i.type !== "credit_note",
    )
    .sort(
      (a, b) =>
        (parseInt(a.invoiceNumber) || 0) - (parseInt(b.invoiceNumber) || 0),
    )
    .map((i) => {
      const left = (Number(i.total) || 0) - (Number(i.paidAmount) || 0);
      return {
        state: left > 0.01 ? (money.overdue ? "bad" : "warn") : "ok",
        text: `#${i.invoiceNumber} Route ${cleanNum(i.routeNumber)} — ${fmt(i.paidAmount || 0)} of ${fmt(i.total)}${left > 0.01 ? ` (${fmt(left)} to come)` : ""}`,
      };
    });
  const s6 = {
    key: "paid",
    label: `${client} paid`,
    link: "/remittances",
    progress: pct(money.received, money.invoicedGross),
    status:
      money.invoicedGross <= 0.01
        ? "none"
        : money.stillToCome <= 0.01
          ? "done"
          : "todo",
    detail: `${fmt(money.received)} of ${fmt(money.invoicedGross)}`,
    items: paidItems,
  };

  const pay = getPayables({
    month: m,
    year: y,
    allocations,
    staff,
    payments,
    staffCharges,
  });
  // People who earned this month and are still owed
  const owed = pay.rows.filter((r) => r.earned > 0 && r.netToPay > 0.01);
  owed.forEach((r) =>
    add("staff", `${r.name} is owed ${fmt(r.netToPay)}`, {
      label: "Record payment",
      to: "/payments",
    }),
  );
  const s7 = {
    key: "staff",
    label: "Staff paid",
    link: "/payments",
    progress: pct(money.staffPaid, money.staffCost),
    status:
      money.staffCost <= 0.01 ? "none" : owed.length === 0 ? "done" : "todo",
    detail: `${fmt(money.staffPaid)} of ${fmt(money.staffCost)}${owed.length ? ` · ${owed.length} still owed` : ""}`,
    items: pay.rows
      .filter((r) => r.earned > 0)
      .map((r) => ({
        state: r.netToPay > 0.01 ? "bad" : "ok",
        text: `${r.name} — earned ${fmt(r.earned)}, paid ${fmt(r.paid)}${r.deductions > 0 ? `, deductions ${fmt(r.deductions)}` : ""}${r.netToPay > 0.01 ? ` · owed ${fmt(r.netToPay)}` : r.netToPay < -0.01 ? ` · overpaid ${fmt(-r.netToPay)}` : " · settled"}`,
      })),
  };

  // Progress for the count-based steps
  [s1, s2, s3, s4, s5].forEach((s) => {
    s.progress = s.total > 0 ? s.done / s.total : 0;
  });
  // In the order the month is worked: attendance, allocations, client
  // invoices, staff claims, claim check, money in and out
  const steps = [s1, s2, s3, s4, s5, s6, s7];

  // ── Notes (P1-20) ──────────────────────────────────────────────────────
  const monthNotes = notesFor(notes, { month: m, year: y });
  const importantUnread = monthNotes.filter(
    (n) =>
      n.priority === "important" && !(n.readMonths || []).includes(pk(y, m)),
  );

  const closed = closeFor(monthCloses, m, y);
  const outstanding = exceptions.filter((e) => e.severity === "todo");
  const allDone = steps.every((s) => s.status !== "todo");

  return {
    month: m,
    year: y,
    label,
    steps,
    exceptions,
    outstanding: outstanding.length,
    money,
    notes: monthNotes,
    importantUnread,
    allDone,
    // Can close straight away; otherwise a written reason is needed.
    // Important notes must always be read first.
    canClose: allDone && importantUnread.length === 0,
    needsReason: !allDone,
    blockedByNotes: importantUnread.length > 0,
    closed,
  };
}

/**
 * Earlier months that aren't closed yet and still have something to sort
 * out — the strip across the top of Month Close. Looks back up to 12
 * complete months, never before the first month with any allocations or
 * invoices. Newest last.
 */
export function getOpenMonths(data, { now = new Date(), back = 12 } = {}) {
  const { allocations = [], invoices = [], monthCloses = [] } = data;
  const keys = [
    ...allocations.map((a) => pk(a.year, a.month)),
    ...invoices.map((i) => pk(i.year, i.month)),
  ].filter((k) => Number.isFinite(k));
  if (keys.length === 0) return [];
  const first = Math.min(...keys);
  const thisMonth = pk(now.getFullYear(), now.getMonth());

  const out = [];
  for (let k = Math.max(first, thisMonth - back); k < thisMonth; k++) {
    const month = k % 12;
    const year = Math.floor(k / 12);
    if (isMonthClosed(monthCloses, month, year)) continue;
    // Before Books start: brought forward, not a month to close
    if (isBeforeBooks(data.settings, month, year)) continue;
    const s = getMonthClose({ ...data, month, year, now });
    out.push({
      month,
      year,
      short: `${MONTHS_SHORT[month]} ${year}`,
      outstanding: s.outstanding,
      allDone: s.allDone,
      summary: summarise(s),
    });
  }
  return out;
}

// "1 invoice on hold · 3 submissions missing" — the strip's one-liner
function summarise(s) {
  const bits = [];
  const count = (kind) => s.exceptions.filter((e) => e.kind === kind).length;
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const missedInv = count("invoices");
  const held = count("hold");
  if (missedInv) bits.push(`${plural(missedInv, "invoice")} not sent`);
  if (held) bits.push(`${plural(held, "invoice")} on hold`);
  const revise = count("revise");
  if (revise) bits.push(`${plural(revise, "invoice")} to revise`);
  const sub = count("submissions");
  if (sub) bits.push(`${plural(sub, "submission")} missing`);
  if (s.money.stillToCome > 0.01)
    bits.push(`${fmt(s.money.stillToCome)} still to come`);
  const staffOwed = count("staff");
  if (staffOwed) bits.push(`${plural(staffOwed, "person", "people")} to pay`);
  const other =
    s.outstanding -
    s.exceptions.filter(
      (e) =>
        e.severity === "todo" &&
        ["invoices", "hold", "revise", "submissions", "staff", "paid"].includes(
          e.kind,
        ),
    ).length;
  if (other > 0) bits.push(`${other} other to check`);
  if (!bits.length && s.allDone) bits.push("ready to close");
  return bits.join(" · ");
}
