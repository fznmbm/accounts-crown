// ── Remittance record PDF ────────────────────────────────────────────────────
// The app's record of a payment received: payment number, the date it was
// paid into the bank, the total, and every line — invoice, route, work month
// and amount. One page per remittance. Used for a single remittance
// (Remittances → PDF) and for all of a period's (the Accountant pack).
// Built from what's saved, so it's there for every remittance — read from a
// PDF or entered by hand.

import jsPDF from "jspdf";
import {
  MONTHS_SHORT,
  cleanNum,
  liveInvoiceFor,
  routeForNumber,
} from "./utils";

const gbp = (n) =>
  `£${(Number(n) || 0).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
const dmy = (s) => {
  const [y, m, d] = String(s || "")
    .slice(0, 10)
    .split("-")
    .map(Number);
  return y
    ? new Date(y, m - 1, d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
};
const byHand = (rem) => /^Entered by hand/i.test(rem.fileName || "");
const safe = (s) =>
  String(s || "")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** "Remittance 114297 - 2026-12-08.pdf" (safe on every device) */
export const remittanceFileName = (rem) =>
  `Remittance ${safe(rem.paymentNumber) || "no ref"} - ${String(rem.paymentDate || "").slice(0, 10)}.pdf`;

// One remittance on the current page of doc
function drawRemittance(doc, rem, { invoices, routes, settings, client }) {
  const M = 20;
  const W = 210 - M * 2;
  let y = M;

  // ── Company ──
  doc.setTextColor(0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(settings.companyName || "", M, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(100);
  [
    ...(settings.address || "").split(/\n|,\s*/).filter(Boolean),
    [settings.phone, settings.email].filter(Boolean).join(" · "),
  ]
    .filter(Boolean)
    .forEach((l) => {
      doc.text(l, M, y);
      y += 4.5;
    });

  // ── Title and details ──
  y += 6;
  doc.setTextColor(0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("Remittance record", M, y);
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  [
    ["From", client],
    ["Payment number", rem.paymentNumber || "—"],
    ["Paid into the bank", dmy(rem.paymentDate)],
    ["Total paid", gbp(rem.total)],
    [
      "Recorded",
      byHand(rem)
        ? "Entered by hand"
        : `Read from ${rem.fileName || "the remittance PDF"}`,
    ],
  ].forEach(([k, v]) => {
    doc.setTextColor(100);
    doc.text(k, M, y);
    doc.setTextColor(0);
    doc.text(String(v), M + 45, y);
    y += 5.5;
  });

  // ── Lines: invoice · route · work month · amount ──
  y += 4;
  const cols = [
    ["Invoice", M + 2, "left"],
    ["Route", M + 28, "left"],
    ["Work month", M + 128, "left"],
    ["Amount", M + W, "right"],
  ];
  const header = () => {
    doc.setFillColor(243, 244, 246);
    doc.rect(M, y - 4.5, W, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(0);
    cols.forEach(([h, x, align]) => doc.text(h, x, y, { align }));
    y += 7;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
  };
  header();
  let waiting = 0;
  (rem.items || []).forEach((it) => {
    if (y > 265) {
      doc.addPage();
      y = M;
      header();
    }
    const inv = liveInvoiceFor(invoices, it.invoiceNumber);
    const name = inv
      ? routeForNumber(routes, inv.routeNumber)?.name || inv.routeName || ""
      : "";
    const route = inv
      ? `${cleanNum(inv.routeNumber)}${name ? ` — ${name}` : ""}`
      : "Invoice not in the app yet *";
    if (!inv) waiting++;
    const routeLines = doc.splitTextToSize(route, 96);
    doc.setTextColor(0);
    doc.text(`#${it.invoiceNumber}`, M + 2, y);
    doc.setTextColor(inv ? 0 : 150);
    doc.text(routeLines, M + 28, y);
    doc.setTextColor(0);
    if (inv) doc.text(`${MONTHS_SHORT[inv.month]} ${inv.year}`, M + 128, y);
    doc.text(gbp(it.amount), M + W, y, { align: "right" });
    y += 6 * Math.max(1, routeLines.length);
    doc.setDrawColor(229, 231, 235);
    doc.line(M, y - 4, M + W, y - 4);
  });

  // ── Total, and a check that the lines add up ──
  const linesTotal =
    Math.round(
      (rem.items || []).reduce((s, it) => s + (Number(it.amount) || 0), 0) *
        100,
    ) / 100;
  y += 2;
  doc.setFont("helvetica", "bold");
  doc.text("Total", M + 128, y);
  doc.text(gbp(rem.total), M + W, y, { align: "right" });
  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(100);
  const notes = [];
  if (Math.abs(linesTotal - (Number(rem.total) || 0)) >= 0.01)
    notes.push(
      `The lines add up to ${gbp(linesTotal)}, not the ${gbp(rem.total)} total on the remittance.`,
    );
  if (waiting)
    notes.push(
      `* ${waiting} line${waiting === 1 ? " is" : "s are"} for an invoice not in the app yet — it counts as paid when the invoice is added.`,
    );
  notes.forEach((n) =>
    doc.splitTextToSize(n, W).forEach((l) => {
      doc.text(l, M, y);
      y += 4.5;
    }),
  );

  // ── Small print ──
  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(
    `Record of a payment received, from ${settings.companyName || "the company"}'s accounts — not the payer's own remittance advice.`,
    M,
    287,
  );
}

/**
 * PDF of one or more remittances, one page each (in date order).
 * ctx: { invoices, routes, settings, client }. Returns a Blob.
 */
export function remittancesPDFBlob(rems, ctx) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const list = [...rems].sort((a, b) =>
    String(a.paymentDate || "").localeCompare(String(b.paymentDate || "")),
  );
  list.forEach((rem, i) => {
    if (i > 0) doc.addPage();
    drawRemittance(doc, rem, {
      invoices: ctx.invoices || [],
      routes: ctx.routes || [],
      settings: ctx.settings || {},
      client: ctx.client || "Client",
    });
  });
  return doc.output("blob");
}
