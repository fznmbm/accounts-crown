// ── VAT pack for the accountant ──────────────────────────────────────────────
// Phase 2 (P2-04). One ZIP per VAT period, built in the browser from the same
// figures the VAT page shows (lib/vat.js):
//   <Company> VAT <period> - summary.pdf   plain-English summary + boxes 1–9
//   sales.csv / money-received.csv          every sale line behind Box 1 and 6
//   costs.csv                               every cost line behind Box 4 and 7
//   left-out.csv                            what isn't in this return, and why
//   corrections.csv, adjustments.csv        only when there are any
//   receipts/                               each expense's receipt, named
//                                           "2026-11-03 Shell 60.00.jpg"
//   missing-receipts.txt                    expenses with no receipt file

import JSZip from "jszip";
import jsPDF from "jspdf";
import { fetchReceipt } from "./receipts";
import { VAT_SCHEMES } from "./accounts";

const REASON_TEXT = {
  not_paid_yet: "Not paid yet - counts when the money arrives",
  next_period: "Paid after the period ended - next return",
  no_vat_receipt: "No VAT receipt - VAT not claimed",
  not_on_vat: "No VAT (outside the scope of VAT)",
  flat_rate: "Flat rate - VAT on costs not claimed",
};

const BOX_TEXT = {
  1: "VAT due on sales",
  2: "VAT due on goods from the EU",
  3: "Total VAT due (1 + 2)",
  4: "VAT reclaimed on costs",
  5: "Net VAT to pay or reclaim",
  6: "Total sales, without VAT",
  7: "Total costs, without VAT",
  8: "Goods sold to the EU",
  9: "Goods bought from the EU",
};

// £ with pence; plain hyphen for minus (PDF fonts have no "−")
const gbp = (n) => {
  const v = Number(n) || 0;
  const s = Math.abs(v).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${v < 0 ? "-" : ""}£${s}`;
};
const whole = (n) => `£${(Number(n) || 0).toLocaleString("en-GB")}`;
const ymd = (d) => (d ? new Date(d).toLocaleDateString("en-CA") : "");
const dmy = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
const n2 = (n) => (Number(n) || 0).toFixed(2);

function csv(rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM so Excel opens £ and accents correctly
  return "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

// Safe for Windows, Mac and phones: letters, digits, spaces, . _ -
const safe = (s) =>
  String(s || "")
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

const extFor = (blob, path) => {
  const fromPath = String(path || "").match(/\.([a-z0-9]{2,5})$/i)?.[1];
  if (fromPath) return fromPath.toLowerCase();
  if (blob.type === "application/pdf") return "pdf";
  if (blob.type === "image/png") return "png";
  return "jpg";
};

/** The ZIP's file name, e.g. "Crown Cars VAT Sep-Nov 2026.zip" */
export const packName = (v, company) =>
  `${safe(company) || "VAT"} VAT ${safe(v.period.label.replace(/–/g, "-"))}`;

/**
 * Builds the pack. Returns { blob, fileName, missing, failed }.
 * onProgress(done, total) is called as receipts download.
 */
export async function buildVatPack(
  v,
  { company = "", onProgress, skipReceipts = false } = {},
) {
  const zip = new JSZip();
  const base = packName(v, company);
  const scheme = v.scheme;

  // ── Sales ──
  const cashLike = v.lines.out.some((l) => l.ref?.type === "remittance");
  zip.file(
    cashLike ? "money-received.csv" : "sales.csv",
    csv([
      cashLike
        ? [
            "Date received",
            "Invoice",
            "Remittance",
            "Amount received",
            "Net",
            "VAT inside",
          ]
        : ["Invoice date", "Invoice", "Route", "Total", "Net", "VAT"],
      ...v.lines.out.map((l) => [
        ymd(l.date),
        l.label,
        l.sub,
        n2(l.gross),
        n2(l.net),
        n2(l.vat),
      ]),
    ]).concat(
      scheme === "flat"
        ? `\r\n\r\nFlat rate ${v.flatRate}% of ${n2(v.lines.out.reduce((s, l) => s + l.gross, 0))} = ${n2(v.collected)}`
        : "",
    ),
  );

  // ── Receipts: costs in the return, plus costs with no VAT (4 at a time) ──
  const expenseLines = [
    ...v.lines.in,
    ...v.excluded.filter(
      (l) => l.kind === "expense" && l.reason === "not_on_vat",
    ),
  ].filter((l) => l.kind === "expense");
  const used = new Set();
  const wanted = [];
  expenseLines.forEach((l) => {
    if (!l.receiptPath || wanted.some((w) => w.id === l.ref.id)) return;
    const stem = safe(`${ymd(l.date)} ${l.label} ${n2(l.gross)}`);
    let name = stem;
    for (let i = 2; used.has(name); i++) name = `${stem} (${i})`;
    used.add(name);
    wanted.push({ id: l.ref.id, name, path: l.receiptPath });
  });

  const receiptName = new Map(); // expense id → file name in the ZIP
  const failed = [];
  let done = 0;
  onProgress?.(0, wanted.length);
  // The accountant pack (P2-17) adds receipts itself
  const queue = skipReceipts ? [] : [...wanted];
  const worker = async () => {
    while (queue.length) {
      const w = queue.shift();
      try {
        const blob = await fetchReceipt(w.path);
        const file = `${w.name}.${extFor(blob, w.path)}`;
        zip.file(`receipts/${file}`, blob);
        receiptName.set(w.id, file);
      } catch (e) {
        failed.push({ ...w, error: e.message });
      }
      onProgress?.(++done, wanted.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);

  // Costs in this return with no receipt saved
  const missing = v.lines.in.filter(
    (l) => l.kind === "expense" && !l.receiptPath,
  );

  // ── Costs ──
  zip.file(
    "costs.csv",
    csv([
      [
        "Date",
        "Supplier / payee",
        "Category",
        "Net",
        "VAT",
        "Total",
        "VAT claimed",
        "Receipt file",
      ],
      ...v.lines.in.map((l) => [
        ymd(l.date),
        l.label,
        l.sub,
        n2(l.net),
        n2(l.vatMissing ?? l.vat),
        n2(l.gross),
        l.vatMissing ? "No - no VAT receipt" : l.vat > 0 ? "Yes" : "No VAT",
        l.kind !== "expense"
          ? ""
          : receiptName.get(l.ref.id)
            ? `receipts/${receiptName.get(l.ref.id)}`
            : l.receiptPath
              ? skipReceipts
                ? "In expenses/receipts"
                : "COULDN'T DOWNLOAD"
              : "MISSING",
      ]),
    ]),
  );

  // ── Left out ──
  if (v.excluded.length)
    zip.file(
      "left-out.csv",
      csv([
        ["Why", "Date", "Item", "Detail", "Amount", "VAT"],
        ...v.excluded.map((l) => [
          REASON_TEXT[l.reason] || l.reason,
          ymd(l.date),
          l.label,
          l.sub,
          n2(l.gross),
          n2(l.vat),
        ]),
      ]),
    );

  if (v.corrections.length)
    zip.file(
      "corrections.csv",
      csv([
        ["From return", "Item", "Change", "VAT owed (+) / claimed (-)"],
        ...v.corrections.map((c) => [
          c.fromLabel,
          c.label,
          c.change,
          n2(c.side === "out" ? c.vat : -c.vat),
        ]),
      ]),
    );

  if (v.adjustments.length)
    zip.file(
      "adjustments.csv",
      csv([
        ["Box", "Amount", "What it's for", "Added"],
        ...v.adjustments.map((a) => [
          a.box,
          n2(a.amount),
          a.label,
          ymd(a.date),
        ]),
      ]),
    );

  if (missing.length || failed.length)
    zip.file(
      "missing-receipts.txt",
      [
        ...missing.map(
          (l) =>
            `No receipt saved: ${ymd(l.date)} ${l.label} ${gbp(l.gross)} (${l.sub})`,
        ),
        ...failed.map((f) => `Couldn't download: ${f.name} — ${f.error}`),
      ].join("\r\n"),
    );

  // ── Summary PDF ──
  zip.file(
    `${base} - summary.pdf`,
    summaryPdf(v, company, { missing, failed }),
  );

  const blob = await zip.generateAsync({ type: "blob" });
  return { blob, fileName: `${base}.zip`, missing, failed };
}

/** Adds each expense's receiptPath to its lines, so the pack can download it */
export function attachPaths(v, expenses) {
  const byId = new Map(expenses.map((e) => [e.id, e.receiptPath]));
  const add = (l) =>
    l.kind === "expense"
      ? { ...l, receiptPath: byId.get(l.ref.id) || null }
      : l;
  return {
    ...v,
    lines: { ...v.lines, in: v.lines.in.map(add) },
    excluded: v.excluded.map(add),
  };
}

// ── The summary PDF ──────────────────────────────────────────────────────────

function summaryPdf(v, company, { missing, failed }) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 16;
  const W = 210 - M * 2;
  let y = M;

  const need = (h) => {
    if (y + h > 297 - M) {
      doc.addPage();
      y = M;
    }
  };
  const text = (s, { size = 10, bold = false, color = 0, gap = 5 } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(String(s), W);
    lines.forEach((ln) => {
      need(gap);
      doc.text(ln, M, y);
      y += gap;
    });
  };
  const row = (left, right, { bold = false, size = 10 } = {}) => {
    need(6);
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(0);
    const l = doc.splitTextToSize(String(left), W - 40);
    doc.text(l[0], M, y);
    doc.text(String(right), M + W, y, { align: "right" });
    y += 6;
  };
  const rule = () => {
    need(4);
    doc.setDrawColor(200);
    doc.line(M, y - 3, M + W, y - 3);
    y += 2;
  };
  const heading = (s) => {
    y += 3;
    text(s, { size: 12, bold: true, gap: 6 });
  };

  // Title
  text(
    `${company ? company + " - " : ""}VAT return ${v.period.label.replace(/–/g, "-")}`,
    {
      size: 16,
      bold: true,
      gap: 8,
    },
  );
  text(
    `${dmy(v.period.start)} to ${dmy(v.period.end)} · ${VAT_SCHEMES[v.scheme] || v.scheme} · due ${dmy(v.period.dueDate)}`,
    { color: 90 },
  );
  text(`Status: ${v.status.label}. Prepared ${dmy(new Date())}.`, {
    color: 90,
  });

  // Headline
  y += 2;
  const owed = v.owed;
  text(
    owed > 0.004
      ? `VAT to pay: ${gbp(owed)}`
      : owed < -0.004
        ? `VAT to reclaim: ${gbp(-owed)}`
        : "Nothing to pay",
    { size: 14, bold: true, gap: 7 },
  );

  // Where it comes from
  heading("Where it comes from");
  row("VAT collected on sales", gbp(v.collected));
  row("VAT claimed back on costs", gbp(-v.claimed));
  if (v.corrections.length)
    row("Corrections to earlier returns", gbp(v.correctionTotal));
  if (v.adjustments.length)
    v.adjustments.forEach((a) =>
      row(`Adjustment (Box ${a.box}): ${a.label}`, gbp(a.amount)),
    );
  rule();
  row("Net VAT", gbp(owed), { bold: true });

  // Boxes
  heading("VAT return boxes");
  [1, 2, 3, 4, 5, 6, 7, 8, 9].forEach((b) =>
    row(
      `Box ${b}  ${BOX_TEXT[b]}`,
      b >= 6 ? whole(v.boxes[b]) : gbp(v.boxes[b]),
      {
        bold: b === 5,
      },
    ),
  );
  if (v.filed) {
    y += 2;
    text(
      `Filed figures: Box 5 ${gbp(v.filed[5])}${v.row?.filedAt ? ` on ${dmy(v.row.filedAt)}` : ""}${v.row?.hmrcReference ? `, HMRC reference ${v.row.hmrcReference}` : ""}.`,
      { color: 90 },
    );
  }

  // How it's worked out
  heading("How it's worked out");
  const notes = {
    cash: "Cash accounting: sales count on the date the money was received (from remittances); costs count on the date they were paid. Credit notes are reflected in the amounts paid.",
    standard:
      "Standard accounting: sales count by invoice date; costs by the date on the receipt.",
    flat: `Flat rate ${v.flatRate}% of VAT-inclusive turnover. VAT on costs is not claimed except on single capital assets of £2,000 or more.`,
  };
  text(notes[v.scheme] || "", { color: 60 });
  text(
    "VAT is only claimed where there is a VAT receipt. Driver and PA payments (no VAT) are in Box 7. Vehicle tax, MOT and council licence fees are left off the return.",
    { color: 60 },
  );

  // Left out
  if (v.excluded.length) {
    heading("Not in this return");
    const groups = {};
    v.excluded.forEach((l) => {
      groups[l.reason] = groups[l.reason] || { n: 0, vat: 0, gross: 0 };
      groups[l.reason].n++;
      groups[l.reason].vat += Number(l.vat) || 0;
      groups[l.reason].gross += Number(l.gross) || 0;
    });
    Object.entries(groups).forEach(([r, g]) =>
      row(
        `${REASON_TEXT[r] || r} (${g.n})`,
        r === "not_on_vat" || r === "flat_rate"
          ? gbp(g.gross)
          : `VAT ${gbp(g.vat)}`,
      ),
    );
  }

  // Checks
  const checks = v.checks.filter((c) => c.id !== "running");
  if (checks.length) {
    heading("Points to note");
    checks.forEach((c) => text(`- ${c.text}`));
  }

  // Receipts
  heading("Receipts");
  text(
    missing.length || failed.length
      ? `${missing.length} expense${missing.length === 1 ? "" : "s"} without a receipt file${failed.length ? `, ${failed.length} couldn't be downloaded` : ""} — see missing-receipts.txt.`
      : "Every expense in this return has its receipt in the receipts folder.",
  );

  // Footer page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Page ${i} of ${pages}`, 210 - M, 297 - 8, { align: "right" });
  }
  return doc.output("arraybuffer");
}
