// ── Payment slip ────────────────────────────────────────────────────────────
// One page for a driver or PA showing what one payment was for: the work,
// anything brought forward, deductions, what was already paid, this payment
// and what is still to pay. The numbers come from getPayables(), so they
// always agree with the Pay run.

import jsPDF from "jspdf";
import { getPayables } from "./monthStatus";
import { categoryLabel } from "../components/DeductionsPanel";
import { MONTHS, cleanNum, fmt } from "./utils";

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const dmy = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
const same = (a, b) =>
  (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();

/** Everything on the slip, as it stood when this payment was made */
export function getPaymentSlip({
  payment,
  payments,
  allocations,
  staff,
  staffCharges = [],
}) {
  const month = payment.periodMonth ?? payment.month;
  const year = payment.periodYear ?? payment.year;
  // Payments made after this one don't belong on its slip
  const before = (p) =>
    p.date === payment.date
      ? (p.createdAt || 0) < (payment.createdAt || 0)
      : p.date < payment.date;
  const row = getPayables({
    month,
    year,
    allocations,
    staff,
    payments: [
      ...payments.filter((p) => p.id !== payment.id && before(p)),
      payment,
    ],
    staffCharges,
  }).rows.find((r) =>
    payment.isExternal
      ? r.isExternal && same(r.name, payment.externalName)
      : r.staffId === payment.staffId,
  );

  const lines = (row?.earnedLines || []).map((l) => {
    const days = l.days ? `${l.days} day${l.days === 1 ? "" : "s"}` : "";
    // The day rate only when it was the same all month
    const flat =
      l.days && l.rate && Math.abs(l.days * l.rate - l.amount) < 0.01;
    return {
      label: [`Route ${cleanNum(String(l.routeLabel))}`, l.role].join(", "),
      detail: flat ? `${days} at ${fmt(l.rate)}` : days,
      amount: l.amount,
    };
  });

  // Deductions for this month, plus older ones taken off this payment (which
  // the Pay run counts in the balance brought forward)
  const charges = row?.chargesThisMonth || [];
  const older = staffCharges.filter(
    (c) =>
      c.paymentId === payment.id &&
      Number(c.deductYear) * 12 + Number(c.deductMonth) <
        Number(year) * 12 + Number(month),
  );
  const forward = round2(
    (row?.broughtForward || 0) +
      older.reduce((s, c) => s + Number(c.amount), 0),
  );
  const changes = [];
  if (Math.abs(forward) > 0.005)
    changes.push({
      label:
        forward > 0
          ? "Still owed from earlier months"
          : "Overpaid in earlier months",
      amount: forward,
    });
  [...older, ...charges].forEach((c) =>
    changes.push({
      label: `Deduction: ${c.description || categoryLabel(c.category)}${
        c.instalments > 1 ? ` (${c.instalmentNo} of ${c.instalments})` : ""
      }`,
      amount: -Number(c.amount),
    }),
  );
  (row?.paymentsThisMonth || [])
    .filter((p) => p.id !== payment.id)
    .forEach((p) =>
      changes.push({
        label: `Already paid on ${dmy(p.date)}`,
        amount: -Number(p.amount),
      }),
    );

  return {
    name: row?.name || payment.externalName || "Staff",
    phone: row?.phone || "",
    period: `${MONTHS[month]} ${year}`,
    date: dmy(payment.date),
    reference: payment.reference || "",
    amount: Number(payment.amount) || 0,
    earned: row?.earned || 0,
    lines,
    changes,
    left: row?.netToPay || 0, // minus = paid ahead of the work
  };
}

/** The slip as a PDF file, named so it's safe on every device */
export function paymentSlipFile(slip, settings = {}) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 20;
  const R = 190;
  let y = M;
  const room = (need) => {
    if (y + need <= 280) return;
    doc.addPage();
    y = M;
  };
  const font = (size, bold = false, grey = 0) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(grey);
  };
  const money = (n) => (n < 0 ? `- ${fmt(-n)}` : fmt(n));
  const rule = (grey) => {
    doc.setDrawColor(grey);
    doc.line(M, y, R, y);
  };
  const line = (label, amount, { bold = false, size = 10, detail } = {}) => {
    font(size, bold);
    const text = doc.splitTextToSize(label, detail ? 85 : 130);
    room(text.length * 5 + 3);
    doc.text(text, M, y);
    doc.text(money(amount), R, y, { align: "right" });
    if (detail) {
      font(size, false, 90);
      doc.text(detail, M + 90, y);
    }
    y += text.length * 5 + 2;
  };

  // Company
  font(16, true);
  doc.text(settings.companyName || "", M, y);
  y += 6;
  font(9, false, 100);
  [
    ...(settings.address || "").split(/\n|,\s*/),
    [settings.phone, settings.email].filter(Boolean).join(" · "),
  ]
    .filter(Boolean)
    .forEach((l) => {
      doc.text(l, M, y);
      y += 4.5;
    });

  // Who and when
  y += 6;
  font(14, true);
  doc.text("Payment slip", M, y);
  y += 7;
  [
    ["Paid to", slip.name],
    ["Paid on", slip.date],
    ["For work in", slip.period],
    ["Reference", slip.reference],
  ]
    .filter(([, v]) => v)
    .forEach(([k, v]) => {
      font(10, false, 100);
      doc.text(k, M, y);
      font(10);
      doc.text(doc.splitTextToSize(String(v), 120)[0], M + 40, y);
      y += 5.5;
    });

  // How it was worked out
  y += 3;
  rule(200);
  y += 7;
  slip.lines.forEach((l) => line(l.label, l.amount, { detail: l.detail }));
  if (slip.lines.length) {
    rule(225);
    y += 6;
    line(`Earned in ${slip.period}`, slip.earned, { bold: true });
  }
  slip.changes.forEach((c) => line(c.label, c.amount));

  room(22);
  y += 1;
  doc.setFillColor(243, 244, 246);
  doc.rect(M, y - 1, R - M, 11, "F");
  font(12, true);
  doc.text("Paid to you", M + 3, y + 6.2);
  doc.text(fmt(slip.amount), R - 3, y + 6.2, { align: "right" });
  y += 17;
  if (slip.left > 0.01) line("Still to pay", slip.left, { bold: true });
  if (slip.left < -0.01) line("Paid in advance", -slip.left, { bold: true });

  y += 5;
  room(10);
  font(9, false, 120);
  doc.text(
    doc.splitTextToSize(
      "Please keep this for your own records and tax return, and tell us straight away if anything is wrong.",
      R - M,
    ),
    M,
    y,
  );

  const safe = slip.name
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return new File(
    [doc.output("blob")],
    `Payment slip - ${safe} - ${slip.period}.pdf`,
    { type: "application/pdf" },
  );
}
