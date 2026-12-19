// ── Accountant pack (P2-17) ──────────────────────────────────────────────────
// One ZIP with everything the accountant needs for a period: a summary PDF,
// sales and money received, staff costs and payments, expenses with
// receipts, payroll and HMRC payments, the VAT files (when the period is a
// VAT period) and home & mileage records — plus the "to check" list.
// The sent history lives in settings.accountantPacks.

import JSZip from "jszip";
import jsPDF from "jspdf";
import { accountsSettings, financialYear, recentVatPeriods } from "./accounts";
import { getMonthMoney } from "./money";
import {
  getAllocTotalCost,
  MONTHS,
  MONTHS_SHORT,
  liveInvoiceFor,
  clientLabelOf,
  routeForNumber,
  cleanNum,
} from "./utils";
import { remittancesPDFBlob } from "./remittancePDF";
import {
  monthCosts,
  runNet,
  runToHmrc,
  runCost,
  hmrcObligations,
  HMRC_KINDS,
} from "./payroll";
import { buildVatPeriod, vatSettings } from "./vat";
import { buildVatPack, attachPaths } from "./vatPack";
import { fetchReceipt } from "./receipts";
import {
  tripMiles,
  tripClaims,
  yearSummary,
  yearGaps,
  VEHICLES,
} from "./homeMileage";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const n2 = (n) => (Number(n) || 0).toFixed(2);
const lastDay = (y, m) => new Date(y, m + 1, 0);
const fromIso = (s) => {
  const [y, m, d] = String(s || "")
    .slice(0, 10)
    .split("-")
    .map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
};
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDay = (d) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const gbp = (n) =>
  `£${(Number(n) || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function csv(rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}
// Safe for Windows, Mac and phones: letters, digits, spaces, . _ -
const safe = (s) =>
  String(s || "")
    .replace(/&/g, "and")
    .replace(/[–—]/g, "-")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

// ── Periods ──────────────────────────────────────────────────────────────────

/**
 * The periods to choose from, and which is selected first.
 * Each: { key, kind: "vat"|"month"|"year"|"custom", label, start, end, vat? }
 */
export function packPeriods(settings, now = new Date()) {
  const acc = accountsSettings(settings);
  const out = [];
  if (acc.vatRegistered) {
    recentVatPeriods(vatSettings(settings), 8, now)
      .filter((p) => p.end < now) // ended ones only
      .forEach((p) =>
        out.push({
          key: `vat:${p.key}`,
          kind: "vat",
          group: "VAT periods",
          label: `VAT ${p.label}`,
          start: p.start,
          end: p.end,
          vat: p,
        }),
      );
  }
  for (let i = 1; i <= 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({
      key: `month:${iso(d)}`,
      kind: "month",
      group: "Months",
      label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
      start: d,
      end: lastDay(d.getFullYear(), d.getMonth()),
    });
  }
  const fyNow = financialYear(now, acc);
  for (let i = 0; i < 3; i++) {
    const fy = financialYear(
      new Date(fyNow.end.getFullYear() - i, fyNow.end.getMonth(), 1),
      acc,
    );
    out.push({
      key: `year:${iso(fy.end)}`,
      kind: "year",
      group: "Financial years",
      label: fy.label + (fy.end > now ? " (so far)" : ""),
      start: fy.start,
      end: fy.end,
    });
  }
  const first =
    out.find((p) => p.kind === "vat") || out.find((p) => p.kind === "month");
  return { periods: out, firstKey: first?.key };
}

export const customPeriod = (from, to) => {
  const start = fromIso(from);
  const end = fromIso(to);
  if (!start || !end || end < start) return null;
  return {
    key: `custom:${from}:${to}`,
    kind: "custom",
    label: `${fmtDay(start)} – ${fmtDay(end)}`,
    start,
    end,
  };
};

// ── Gather everything for a period ───────────────────────────────────────────

/**
 * What goes in the pack, with totals, counts and warnings — used both to
 * show the checklist and to build the ZIP.
 */
export function gatherPack(period, data, now = new Date()) {
  const {
    settings,
    invoices = [],
    remittances = [],
    payments = [],
    allocations = [],
    staff = [],
    expenses = [],
    payrollRuns = [],
    hmrcPayments = [],
    vatReturns = [],
    monthCloses = [],
    householdBills = [],
    mileageTrips = [],
  } = data;
  const acc = accountsSettings(settings);
  const inRange = (s) => {
    const d = fromIso(s);
    return d && d >= period.start && d <= period.end;
  };
  // Months the period touches (work-month data is by month)
  const months = [];
  for (
    let d = new Date(period.start.getFullYear(), period.start.getMonth(), 1);
    d <= period.end;
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  )
    months.push({ month: d.getMonth(), year: d.getFullYear() });
  const inMonths = (m, y) =>
    months.some((x) => x.month === Number(m) && x.year === Number(y));
  const staffName = (id) => staff.find((s) => s.id === id)?.name || "";

  const inv = invoices
    .filter((i) => inMonths(i.month, i.year) && !i.isRevised)
    .sort(
      (a, b) =>
        a.year - b.year ||
        a.month - b.month ||
        String(a.invoiceNumber).localeCompare(String(b.invoiceNumber)),
    );
  const rems = remittances
    .filter((r) => inRange(r.paymentDate))
    .sort((a, b) => (a.paymentDate || "").localeCompare(b.paymentDate || ""));
  const pays = payments
    .filter((p) => inRange(p.date))
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const allocs = allocations.filter((a) => inMonths(a.month, a.year));
  const exps = expenses
    .filter((e) => inRange(e.date))
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const runs = payrollRuns
    .filter((p) => inMonths(p.month, p.year))
    .sort((a, b) => a.year - b.year || a.month - b.month);
  const hmrc = hmrcPayments
    .filter((h) => inRange(h.paidDate))
    .sort((a, b) => (a.paidDate || "").localeCompare(b.paidDate || ""));
  const bills = householdBills.filter((b) => inRange(b.billDate));
  const trips = mileageTrips.filter((t) => inRange(t.tripDate));

  // ── Totals, month by month ──
  const monthRows = months.map(({ month, year }) => {
    const m = getMonthMoney({
      month,
      year,
      invoices,
      remittances,
      allocations,
      payments,
      now,
    });
    const c = monthCosts({ month, year, expenses, payrollRuns, settings });
    return {
      month,
      year,
      invoiced: m.invoicedGross,
      netIncome: m.netIncome,
      received: m.received,
      staffCost: m.staffCost,
      staffPaid: m.staffPaid,
      expenses: c.expenses,
      payroll: c.payroll,
      net: r2(m.earnedProfit - c.expenses - c.payroll),
    };
  });
  const tot = (k) => r2(monthRows.reduce((s, r) => s + r[k], 0));
  const totals = {
    invoiced: tot("invoiced"),
    netIncome: tot("netIncome"),
    received: r2(rems.reduce((s, r) => s + (Number(r.total) || 0), 0)),
    staffCost: tot("staffCost"),
    staffPaid: r2(pays.reduce((s, p) => s + (Number(p.amount) || 0), 0)),
    expenses: tot("expenses"),
    payroll: tot("payroll"),
    hmrcPaid: r2(hmrc.reduce((s, h) => s + h.amount, 0)),
    net: tot("net"),
  };

  // ── VAT (only for a VAT period) ──
  const vat = period.vat ? buildVatPeriod(period.vat, { ...data, now }) : null;

  // ── Warnings ──
  const checks = [];
  // (the accountant's home & mileage figures have no receipt by design)
  const noReceipt = exps.filter(
    (e) => !e.receiptPath && e.notes !== "From Home & mileage",
  );
  if (noReceipt.length)
    checks.push({
      level: "warn",
      text: `${noReceipt.length} expense${noReceipt.length === 1 ? " has" : "s have"} no receipt`,
      link: "/expenses",
    });
  const openMonths = months.filter(({ month, year }) => {
    if (lastDay(year, month) >= now) return false; // not over yet
    return (
      monthCloses.find((c) => c.month === month && c.year === year)?.status !==
      "closed"
    );
  });
  if (openMonths.length)
    checks.push({
      level: "warn",
      text: `${openMonths.map((m) => `${MONTHS_SHORT[m.month]} ${m.year}`).join(", ")} not closed on Month Close`,
      link: "/month-close",
    });
  const unpaid = inv.filter(
    (i) => i.type !== "credit_note" && i.status !== "paid",
  );
  if (unpaid.length)
    checks.push({
      level: "warn",
      text: `${unpaid.length} invoice${unpaid.length === 1 ? " is" : "s are"} not fully paid by the council yet`,
      link: "/invoices",
    });
  if (acc.payeFrequency !== "none") {
    const missing = months.filter(
      ({ month, year }) =>
        lastDay(year, month) < now &&
        !payrollRuns.some((p) => p.month === month && p.year === year),
    );
    if (missing.length)
      checks.push({
        level: "warn",
        text: `No payroll entered for ${missing.map((m) => `${MONTHS_SHORT[m.month]} ${m.year}`).join(", ")}`,
        link: "/payroll",
      });
  }
  hmrcObligations({ settings, payrollRuns, vatReturns, hmrcPayments })
    .filter(
      (o) =>
        o.due <= period.end &&
        o.due < now &&
        ["short", "unpaid"].includes(o.status),
    )
    .forEach((o) =>
      checks.push({
        level: "warn",
        text: `${o.label}: ${o.status === "short" ? `${gbp(-o.diff)} short` : "not paid"}`,
        link: "/payroll",
      }),
    );
  const hmRows = yearSummary({
    fy: period,
    bills: householdBills,
    trips: mileageTrips,
    settings,
    now,
  });
  if (bills.length || trips.length)
    yearGaps(hmRows).forEach((g) =>
      checks.push({
        level: "info",
        text: `Home & mileage: ${g}`,
        link: "/home-mileage",
      }),
    );

  // ── A fingerprint, to spot changes after the pack was sent ──
  const fingerprint = [
    inv.length,
    rems.length,
    pays.length,
    exps.length,
    runs.length,
    hmrc.length,
    bills.length,
    trips.length,
    ...Object.values(totals).map(n2),
    exps.filter((e) => e.receiptPath).length,
    vat ? n2(vat.boxes?.[5]) : "",
  ].join("|");

  return {
    period,
    months,
    monthRows,
    totals,
    vat,
    checks,
    fingerprint,
    lists: { inv, rems, pays, allocs, exps, runs, hmrc, bills, trips },
    counts: {
      invoices: inv.length,
      remittances: rems.length,
      staffPayments: pays.length,
      allocations: allocs.length,
      expenses: exps.length,
      receipts: exps.filter((e) => e.receiptPath).length,
      payroll: runs.length,
      hmrc: hmrc.length,
      bills: bills.length,
      trips: trips.length,
    },
    staffName,
  };
}

// ── Build the ZIP ────────────────────────────────────────────────────────────

export const packFileName = (g, company) =>
  `${safe(company) || "Company"} accountant pack ${safe(g.period.label)}.zip`;

/** Returns { blob, fileName, failed } — failed = receipts that couldn't be downloaded */
export async function buildAccountantPack(
  g,
  data,
  { company = "", onProgress } = {},
) {
  const zip = new JSZip();
  const { inv, rems, pays, allocs, exps, runs, hmrc, bills, trips } = g.lists;
  const settings = data.settings;
  const failed = [];

  // ── sales ──
  zip.file(
    "sales/invoices.csv",
    csv([
      [
        "Invoice",
        "Type",
        "Work month",
        "Invoice date",
        "Route",
        "Days",
        "Net",
        "VAT",
        "Total",
        "Status",
        "Paid so far",
      ],
      ...inv.map((i) => [
        i.invoiceNumber,
        i.type === "credit_note" ? "Credit note" : "Invoice",
        `${MONTHS_SHORT[i.month]} ${i.year}`,
        i.invoiceDate,
        `${i.routeNumber || ""} ${i.routeName || ""}`.trim(),
        i.daysWorked,
        n2(i.netTotal),
        n2(i.vat),
        n2(i.total),
        i.status,
        n2(i.paidAmount),
      ]),
    ]),
  );
  // Each remittance line with the route and work month it paid for
  const paidFor = (number) => {
    const i = liveInvoiceFor(data.invoices || [], number);
    if (!i) return ["Invoice not in the app yet", ""];
    const name =
      routeForNumber(data.routes || [], i.routeNumber)?.name ||
      i.routeName ||
      "";
    return [
      `${cleanNum(i.routeNumber)}${name ? ` ${name}` : ""}`,
      `${MONTHS_SHORT[i.month]} ${i.year}`,
    ];
  };
  zip.file(
    "sales/money-received.csv",
    csv([
      [
        "Date received",
        "Remittance",
        "Invoice",
        "Route",
        "Work month",
        "Amount",
      ],
      ...rems.flatMap((r) =>
        (r.items || []).length
          ? r.items.map((it) => [
              r.paymentDate,
              r.paymentNumber,
              it.invoiceNumber,
              ...paidFor(it.invoiceNumber),
              n2(it.amount),
            ])
          : [[r.paymentDate, r.paymentNumber, "", "", "", n2(r.total)]],
      ),
    ]),
  );
  // Remittance records: one page per remittance received in the period
  if (rems.length)
    zip.file(
      "sales/remittances.pdf",
      remittancesPDFBlob(rems, {
        invoices: data.invoices || [],
        routes: data.routes || [],
        settings: settings || {},
        client: clientLabelOf(data.billingRecipients),
      }),
    );

  // ── staff ──
  zip.file(
    "staff/staff-costs.csv",
    csv([
      ["Work month", "Route", "Regular", "PA", "Days", "Cost"],
      ...allocs
        .slice()
        .sort(
          (a, b) =>
            a.year - b.year ||
            a.month - b.month ||
            String(a.routeNumber).localeCompare(String(b.routeNumber)),
        )
        .map((a) => [
          `${MONTHS_SHORT[a.month]} ${a.year}`,
          `${a.routeNumber || ""} ${a.routeName || ""}`.trim(),
          g.staffName(a.regularStaffId),
          g.staffName(a.paStaffId),
          a.totalDays,
          n2(getAllocTotalCost(a)),
        ]),
    ]),
  );
  zip.file(
    "staff/staff-payments.csv",
    csv([
      [
        "Date paid",
        "Paid to",
        "Amount",
        "For month",
        "Type",
        "Reference",
        "Notes",
      ],
      ...pays.map((p) => [
        p.date,
        p.isExternal ? p.externalName : g.staffName(p.staffId),
        n2(p.amount),
        p.periodMonth != null && p.periodYear
          ? `${MONTHS_SHORT[p.periodMonth]} ${p.periodYear}`
          : "",
        p.type,
        p.reference,
        p.notes,
      ]),
    ]),
  );

  // ── expenses + receipts ──
  const receiptName = new Map();
  exps.forEach((e) => {
    if (!e.receiptPath) return;
    const ext = (e.receiptName || "").split(".").pop() || "jpg";
    let name = safe(`${e.date} ${e.supplier || e.category} ${n2(e.gross)}`);
    while ([...receiptName.values()].includes(`${name}.${ext}`)) name += " 2";
    receiptName.set(e.id, `${name}.${ext}`);
  });
  zip.file(
    "expenses/expenses.csv",
    csv([
      [
        "Date",
        "Supplier",
        "Category",
        "Description",
        "Net",
        "VAT",
        "Gross",
        "VAT receipt",
        "Paid from",
        "Receipt file",
        "Notes",
      ],
      ...exps.map((e) => [
        e.date,
        e.supplier,
        e.category,
        e.description,
        n2(e.net),
        n2(e.vat),
        n2(e.gross),
        e.hasVatReceipt ? "Yes" : "No",
        e.paidFrom,
        receiptName.get(e.id) ? `receipts/${receiptName.get(e.id)}` : "",
        e.notes,
      ]),
    ]),
  );

  // ── payroll + HMRC ──
  if (runs.length)
    zip.file(
      "payroll-hmrc/payroll.csv",
      csv([
        [
          "Pay month",
          "Employee",
          "Gross",
          "Tax",
          "Employee NI",
          "Employer NI",
          "Employee pension",
          "Employer pension",
          "Other deductions",
          "Net pay",
          "Owed to HMRC",
          "Cost to company",
        ],
        ...runs.map((p) => [
          `${MONTHS_SHORT[p.month]} ${p.year}`,
          p.employeeName,
          n2(p.gross),
          n2(p.tax),
          n2(p.employeeNi),
          n2(p.employerNi),
          n2(p.employeePension),
          n2(p.employerPension),
          n2(p.otherDeductions),
          n2(runNet(p)),
          n2(runToHmrc(p)),
          n2(runCost(p)),
        ]),
      ]),
    );
  if (hmrc.length)
    zip.file(
      "payroll-hmrc/hmrc-payments.csv",
      csv([
        ["Date paid", "What for", "Period", "Amount", "Reference", "Notes"],
        ...hmrc.map((h) => [
          h.paidDate,
          HMRC_KINDS[h.kind],
          h.periodKey,
          n2(h.amount),
          h.reference,
          h.notes,
        ]),
      ]),
    );

  // ── home & mileage ──
  if (bills.length || trips.length) {
    const claims = tripClaims(data.mileageTrips || [], settings);
    zip.file(
      "home-mileage/bills.csv",
      csv([
        [
          "Date",
          "Type",
          "Supplier",
          "Amount",
          "Covers from",
          "Covers to",
          "Notes",
          "Photo",
        ],
        ...bills.map((b) => [
          b.billDate,
          b.billType,
          b.supplier,
          n2(b.amount),
          b.periodFrom,
          b.periodTo,
          b.notes,
          b.receiptPath
            ? `bills/${safe(`${b.billDate} ${b.billType} ${b.id.slice(0, 4)}`)}`
            : "",
        ]),
      ]),
    );
    zip.file(
      "home-mileage/trips.csv",
      csv([
        [
          "Date",
          "From",
          "To",
          "Purpose",
          "Miles",
          "Return",
          "Total miles",
          "Vehicle",
          "Not sure",
          "Estimate £",
        ],
        ...trips.map((t) => [
          t.tripDate,
          t.fromPlace,
          t.toPlace,
          t.purpose,
          t.miles,
          t.returnTrip ? "Yes" : "",
          tripMiles(t),
          VEHICLES[t.vehicle],
          t.unsure ? "Yes" : "",
          n2(claims.get(t.id)),
        ]),
      ]),
    );
  }

  // ── VAT files (copied from the VAT pack, without its duplicate receipts) ──
  if (g.vat) {
    try {
      const { blob } = await buildVatPack(
        attachPaths(g.vat, data.expenses || []),
        {
          company,
          skipReceipts: true,
        },
      );
      const vz = await JSZip.loadAsync(await blob.arrayBuffer());
      const files = Object.values(vz.files).filter(
        (f) => !f.dir && !f.name.startsWith("receipts/"),
      );
      for (const f of files)
        zip.file(`vat/${f.name}`, await f.async("uint8array"));
    } catch {
      failed.push("VAT files");
    }
  }

  // ── Receipts and bill photos (4 at a time) ──
  const downloads = [
    ...exps
      .filter((e) => e.receiptPath)
      .map((e) => ({
        path: e.receiptPath,
        to: `expenses/receipts/${receiptName.get(e.id)}`,
        label: `${e.date} ${e.supplier}`,
      })),
    ...bills
      .filter((b) => b.receiptPath)
      .map((b) => ({
        path: b.receiptPath,
        to: `home-mileage/bills/${safe(`${b.billDate} ${b.billType} ${b.id.slice(0, 4)}`)}.${(b.receiptName || "").split(".").pop() || "jpg"}`,
        label: `${b.billDate} ${b.billType} bill`,
      })),
  ];
  let done = 0;
  onProgress?.(0, downloads.length);
  for (let i = 0; i < downloads.length; i += 4) {
    await Promise.all(
      downloads.slice(i, i + 4).map(async (d) => {
        try {
          zip.file(d.to, await fetchReceipt(d.path));
        } catch {
          failed.push(d.label);
        }
        onProgress?.(++done, downloads.length);
      }),
    );
  }

  // ── to-check.txt and the summary ──
  zip.file(
    "to-check.txt",
    [
      `Things to check — ${g.period.label}`,
      "",
      ...(g.checks.length
        ? g.checks.map((c) => `- ${c.text}`)
        : ["Nothing flagged."]),
      ...(failed.length
        ? ["", "Couldn't be included:", ...failed.map((f) => `- ${f}`)]
        : []),
    ].join("\r\n"),
  );
  zip.file("Summary.pdf", summaryPdf(g, company, failed).output("arraybuffer"));

  const blob = await zip.generateAsync({ type: "blob" });
  return { blob, fileName: packFileName(g, company), failed };
}

// ── Summary PDF ──────────────────────────────────────────────────────────────

function summaryPdf(g, company, failed) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 16;
  let y = 20;
  const line = (label, value, bold) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.text(label, M, y);
    if (value != null) doc.text(value, 194, y, { align: "right" });
    y += 6.5;
  };
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(`${company || "Company"} — accountant pack`, M, y);
  y += 8;
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  doc.text(
    `${g.period.label}  (${fmtDay(g.period.start)} to ${fmtDay(g.period.end)})`,
    M,
    y,
  );
  y += 5;
  doc.setFontSize(9);
  doc.setTextColor(110);
  const note = doc.splitTextToSize(
    `Made ${fmtDay(new Date())}. Work-month figures (invoices, staff costs, payroll) cover the whole months in the period.`,
    178,
  );
  doc.text(note, M, y);
  doc.setTextColor(0);
  doc.setFontSize(11);
  y += 6 + note.length * 4;

  const t = g.totals;
  line("Money", null, true);
  line("Invoiced (work months, incl. VAT)", gbp(t.invoiced));
  line("Income after credit notes (excl. VAT)", gbp(t.netIncome));
  line("Money received from the council", gbp(t.received));
  line("Staff costs earned (drivers and PAs)", gbp(t.staffCost));
  line("Staff payments made", gbp(t.staffPaid));
  line("Company expenses", gbp(t.expenses));
  line("Payroll (cost to company)", gbp(t.payroll));
  line("Paid to HMRC", gbp(t.hmrcPaid));
  y += 1;
  line("Net profit (income - staff - expenses - payroll)", gbp(t.net), true);
  y += 4;

  if (g.vat) {
    line(`VAT — ${g.vat.period.label}`, null, true);
    [1, 4, 5, 6, 7].forEach((b) => {
      const v = g.vat.boxes?.[b];
      if (v != null) line(`Box ${b}`, gbp(v));
    });
    y += 4;
  }

  line("What's in the pack", null, true);
  const c = g.counts;
  [
    `sales/ — ${c.invoices} invoices and credit notes, ${c.remittances} remittances (remittances.pdf: a record of each)`,
    `staff/ — ${c.allocations} route allocations, ${c.staffPayments} payments`,
    `expenses/ — ${c.expenses} expenses, ${c.receipts} receipts`,
    `payroll-hmrc/ — ${c.payroll} payroll months, ${c.hmrc} HMRC payments`,
    ...(g.vat ? ["vat/ — the VAT return files"] : []),
    ...(c.bills || c.trips
      ? [`home-mileage/ — ${c.bills} bills, ${c.trips} trips (estimates only)`]
      : []),
  ].forEach((s) => line(s));
  y += 4;

  const checks = [
    ...g.checks.map((x) => x.text),
    ...failed.map((f) => `Couldn't be included: ${f}`),
  ];
  if (checks.length) {
    line("To check", null, true);
    checks.forEach((s) => {
      const parts = doc.splitTextToSize(`• ${s}`, 178);
      parts.forEach((p) => {
        if (y > 280) {
          doc.addPage();
          y = 20;
        }
        doc.text(p, M, y);
        y += 5.5;
      });
    });
  }
  return doc;
}
