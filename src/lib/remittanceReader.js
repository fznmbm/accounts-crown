// Reads a remittance advice from its lines of text (see extractLines in
// pdfParser). Clients send different layouts, so:
//   1. known layouts are read exactly ("Format A", "Format B")
//   2. anything else goes to a general reader that looks for your own
//      invoice numbers with an amount on the same line — lines it isn't
//      sure of are marked "check"
// Whatever is read, you check it (and can correct it) before it's saved.

import { invoiceKey } from "./utils";

const MONEY = /£?\s?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?!\d)/g;
const DATE = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;
// An invoice number on a remittance: 4–5 digits, maybe a revision ("1500-R1")
const INV = /^(\d{4,5}(?:-?R\d+)?)$/i;

const money = (s) => parseFloat(String(s).replace(/[£,\s]/g, ""));
const amountsIn = (line) =>
  [...line.matchAll(MONEY)].map((m) => money(m[1])).filter((n) => n > 0);
const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dateFrom = (s) => {
  const m = String(s || "").match(DATE);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
};
// "Payment will be made … two bank working days after 04/12/2026"
const plusWorkingDays = (d, n) => {
  const dt = new Date(d);
  let added = 0;
  while (added < n) {
    dt.setDate(dt.getDate() + 1);
    if (dt.getDay() !== 0 && dt.getDay() !== 6) added++;
  }
  return dt;
};
const firstLine = (lines, re) => lines.find((l) => re.test(l)) || "";
// One line per invoice — the first one read wins
const unique = (items) => {
  const seen = new Set();
  return items.filter((x) => {
    const k = invoiceKey(x.invoiceNumber);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

// ── Format A: "REMITTANCE ADVICE FOR PAYMENT BY BACS" ───────────────────────
// "1537   £1,998.00" · "Payment Number : 114297" · "Payment Total £9,641.22"
// · paid two bank working days after the date given
function formatA(lines, text) {
  if (!/Payment Number\s*:/i.test(text) || !/Payment Total/i.test(text))
    return null;
  const items = [];
  lines.forEach((l) => {
    const m = l.match(/^(\d{4,5}(?:-?R\d+)?)\b.*?£\s?([\d,]+\.\d{2})\s*$/i);
    if (m) items.push({ invoiceNumber: m[1], amount: money(m[2]) });
  });
  if (!items.length) return null;
  const totalLine = firstLine(lines, /Payment Total/i);
  const after = text.match(/after\s+(\d{1,2}\/\d{1,2}\/\d{4})/i)?.[1];
  const base = dateFrom(after) || dateFrom(text);
  return {
    reader: "Format A",
    items: unique(items),
    total: amountsIn(totalLine).pop() ?? null,
    paymentNumber: text.match(/Payment Number\s*:\s*([A-Z0-9-]+)/i)?.[1] || "",
    paymentDate: base ? ymd(after ? plusWorkingDays(base, 2) : base) : "",
  };
}

// ── Format B: "Payment Remittance Advice" (Oracle) ──────────────────────────
// "1549 30/09/2026 GBP 3,337.20 0.00 0.00 3,337.20" — the last column is
// Amount Paid · "Payment Reference Number 109478" · "Payment Date 25/11/2026"
// (the day it's paid) · "Payment Amount 5,339.52"
function formatB(lines, text) {
  if (
    !/Payment Reference Number/i.test(text) ||
    !/Remittance Detail/i.test(text)
  )
    return null;
  const items = [];
  lines.forEach((l) => {
    const m = l.match(
      /^(\S+)\s+\d{1,2}\/\d{1,2}\/\d{4}\s+[A-Z]{3}\s+([\d,.]+)\s+([\d,.]+)\s+([\d,.]+)\s+([\d,]+\.\d{2})\s*$/,
    );
    if (m && INV.test(m[1]))
      items.push({ invoiceNumber: m[1], amount: money(m[5]) });
  });
  if (!items.length) return null;
  return {
    reader: "Format B",
    items: unique(items),
    total: amountsIn(firstLine(lines, /Payment Amount/i)).pop() ?? null,
    paymentNumber:
      text.match(/Payment Reference Number\s*:?\s*([A-Z0-9-]+)/i)?.[1] || "",
    paymentDate: (() => {
      const d = dateFrom(firstLine(lines, /Payment Date/i)) || dateFrom(text);
      return d ? ymd(d) : "";
    })(),
  };
}

// ── General reader: any other layout ────────────────────────────────────────
// A line holding one of your invoice numbers → the last amount on that line
// is what was paid for it. A line starting with an invoice-like number and an
// amount (an invoice not in the app yet) is read too, marked "check".
function general(lines, text, knownInvoices) {
  const known = new Set(
    (knownInvoices || []).map(invoiceKey).filter((k) => !Number.isNaN(k)),
  );
  const items = [];
  lines.forEach((l) => {
    if (/\b(total|balance|vat|subtotal)\b/i.test(l)) return;
    const amounts = amountsIn(l);
    if (!amounts.length) return;
    const tokens = l.split(/\s+/).map((t) => t.replace(/^[#:]+|[:,]+$/g, ""));
    const ours = tokens.find((t) => INV.test(t) && known.has(invoiceKey(t)));
    if (ours) {
      items.push({ invoiceNumber: ours, amount: amounts.pop() });
      return;
    }
    if (INV.test(tokens[0] || ""))
      items.push({
        invoiceNumber: tokens[0],
        amount: amounts.pop(),
        check: true,
      });
  });
  // The total: a line naming it, read in this order
  const totalLine =
    firstLine(
      lines,
      /payment total|total paid|payment amount|amount paid|remittance total/i,
    ) || firstLine(lines, /\btotal\b/i);
  const dateLine =
    firstLine(lines, /payment date|date paid|paid on|value date/i) || text;
  const d = dateFrom(dateLine);
  return {
    reader: "General reader — please check every line",
    items: unique(items),
    total: amountsIn(totalLine).pop() ?? null,
    // "Payment number: 123", "Remittance No RA-55821", "Payment Ref 9876" —
    // whole words only, and the number must have a digit in it
    paymentNumber:
      [
        ...text.matchAll(
          /\b(?:payment|remittance)\s+(?:reference|ref|number|no)\b\.?(?:\s+(?:number|no)\b\.?)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{2,})/gi,
        ),
      ]
        .map((m) => m[1])
        .find((v) => /\d/.test(v)) || "",
    paymentDate: d ? ymd(d) : "",
  };
}

/**
 * Read a remittance from its text lines.
 * knownInvoices: your invoice numbers, so the general reader can find them.
 * Returns { reader, items: [{ invoiceNumber, amount, check? }], total,
 * paymentNumber, paymentDate } — items may be empty when nothing was found.
 */
export function readRemittance(lines, { knownInvoices = [] } = {}) {
  const clean = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const text = clean.join("\n");
  return (
    formatA(clean, text) ||
    formatB(clean, text) ||
    general(clean, text, knownInvoices)
  );
}
