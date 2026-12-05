// ── Statement of work recorded by the office (P1-10) ────────────────────────
// For cover and external drivers/PAs who aren't asked to submit an invoice.
// The office records what they did; this PDF is their copy: who, which
// month, each route with role, days and amount, the total, and who recorded
// it. Not an invoice and not a payment — payments are made from Pay run.

import jsPDF from "jspdf";
import { MONTHS, cleanNum } from "./utils";

const gbp = (n) =>
  `£${(Number(n) || 0).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
const dmy = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

/** e.g. "Statement - Ali Khan - November 2026.pdf" (safe on every device) */
export const statementFileName = (sub) =>
  `Statement - ${String(sub.staffName || "Staff")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()} - ${MONTHS[sub.month]} ${sub.year}.pdf`;

/**
 * Builds the statement PDF for one office-recorded submission.
 * sub: a submission with status "office_recorded" (officeDetails.lines,
 *      invoiceAmount, notes). settings: company details.
 * Returns a Blob.
 */
export function generateOfficeStatementBlob({ sub, settings = {} }) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 20;
  const W = 210 - M * 2;
  const details = sub.officeDetails || {};
  const lines = details.lines || [];
  let y = M;

  // ── Company ──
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

  // ── Title ──
  y += 6;
  doc.setTextColor(0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("Statement of work", M, y);
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  [
    ["Name", sub.staffName || ""],
    ["Month", `${MONTHS[sub.month]} ${sub.year}`],
    ["Recorded by the office", dmy(details.recordedAt || sub.submittedAt)],
  ].forEach(([k, v]) => {
    doc.setTextColor(100);
    doc.text(k, M, y);
    doc.setTextColor(0);
    doc.text(String(v), M + 50, y);
    y += 5.5;
  });

  // ── Table: route · role · days · amount ──
  y += 4;
  const cols = [
    ["Route", M + 2, "left"],
    ["Role", M + 72, "left"],
    ["Days", M + 130, "right"],
    ["Amount", M + W, "right"],
  ];
  doc.setFillColor(243, 244, 246);
  doc.rect(M, y - 4.5, W, 7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  cols.forEach(([h, x, align]) => doc.text(h, x, y, { align }));
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const rows = lines.length
    ? lines
    : [
        {
          routeLabel: "As agreed",
          role: "",
          days: null,
          amount: sub.invoiceAmount,
        },
      ];
  rows.forEach((l) => {
    if (y > 260) {
      doc.addPage();
      y = M;
    }
    const route = doc.splitTextToSize(cleanNum(String(l.routeLabel || "")), 66);
    doc.text(route, M + 2, y);
    doc.text(String(l.role || ""), M + 72, y);
    if (l.days != null)
      doc.text(String(l.days), M + 130, y, { align: "right" });
    doc.text(gbp(l.amount), M + W, y, { align: "right" });
    y += 6 * Math.max(1, route.length);
    doc.setDrawColor(229, 231, 235);
    doc.line(M, y - 4, M + W, y - 4);
  });

  // ── Total ──
  y += 2;
  doc.setFont("helvetica", "bold");
  doc.text("Total", M + 72, y);
  doc.text(gbp(sub.invoiceAmount), M + W, y, { align: "right" });
  y += 10;

  // ── Note and small print ──
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  if (sub.notes) {
    doc.setTextColor(60);
    doc.splitTextToSize(`Note: ${sub.notes}`, W).forEach((l) => {
      doc.text(l, M, y);
      y += 4.5;
    });
    y += 3;
  }
  doc.setTextColor(120);
  doc
    .splitTextToSize(
      "This statement records the work you did for us this month, so you don't need to send an invoice for it. It is not a payment confirmation. Please keep it for your own records and tax return, and tell us straight away if anything is wrong.",
      W,
    )
    .forEach((l) => {
      doc.text(l, M, y);
      y += 4.5;
    });

  return doc.output("blob");
}
