// Applying remittances to invoices.
//
// Rule: every remittance line counts for its invoice — when the invoice is in
// the app. A line for an invoice not imported yet ("waiting") is kept on the
// remittance and counts the moment that invoice is imported, generated or
// added, so an invoice already paid never shows as unpaid.
//
// Matching (B-30): "INV-1407", "001407" and "1407" are the same invoice;
// "1407-R1" and "CN-1407" are separate. A line naming a replaced invoice pays
// its live revision — see liveInvoiceFor in lib/utils.

import { invoiceKey, liveInvoiceFor } from "./utils";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const statusFor = (paid, total) =>
  paid <= 0.005 ? "unpaid" : paid >= Number(total) - 0.02 ? "paid" : "partial";

/**
 * Adds (sign 1) or takes off (sign -1) a remittance's lines from the invoices
 * they pay. Every remittance adds to what's been received, so two part
 * payments of £6,000 show £12,000 received (B-16).
 */
export const applyRemittance = (invoices, rem, sign) => {
  const byId = new Map();
  (rem.items || []).forEach((it) => {
    const target = liveInvoiceFor(invoices, it.invoiceNumber);
    if (target)
      byId.set(
        target.id,
        (byId.get(target.id) || 0) + (Number(it.amount) || 0),
      );
  });
  return invoices.map((inv) => {
    if (!byId.has(inv.id)) return inv;
    const paid = r2((Number(inv.paidAmount) || 0) + sign * byId.get(inv.id));
    return {
      ...inv,
      paidAmount: Math.max(0, paid),
      status: statusFor(paid, inv.total),
      remittanceId:
        sign > 0
          ? rem.id
          : inv.remittanceId === rem.id
            ? null
            : inv.remittanceId,
    };
  });
};

/** A remittance's lines whose invoice isn't in the app yet */
export const waitingLines = (rem, invoices) =>
  (rem.items || []).filter((it) => !liveInvoiceFor(invoices, it.invoiceNumber));

/**
 * New invoices (not saved yet) with any payments already received for them —
 * remittance lines that were waiting for these invoices. `existing` is the
 * invoice list before they're added: a number already there has had its
 * lines applied, so it's left alone.
 * Returns { invoices, applied: [{ invoiceNumber, amount, paymentNumber }] }.
 */
export function withWaitingPayments(fresh, existing, remittances) {
  const applied = [];
  const out = fresh.map((inv) => {
    if (inv.type === "credit_note") return inv;
    const k = invoiceKey(inv.invoiceNumber);
    if (Number.isNaN(k) || liveInvoiceFor(existing, inv.invoiceNumber))
      return inv;
    let paid = Number(inv.paidAmount) || 0;
    let remittanceId = inv.remittanceId || null;
    (remittances || []).forEach((rem) =>
      (rem.items || []).forEach((it) => {
        if (invoiceKey(it.invoiceNumber) !== k) return;
        const amount = Number(it.amount) || 0;
        paid += amount;
        remittanceId = rem.id;
        applied.push({
          invoiceNumber: inv.invoiceNumber,
          amount,
          paymentNumber: rem.paymentNumber,
        });
      }),
    );
    if (paid === (Number(inv.paidAmount) || 0)) return inv;
    paid = r2(paid);
    return {
      ...inv,
      paidAmount: paid,
      status: statusFor(paid, inv.total),
      remittanceId,
    };
  });
  return { invoices: out, applied };
}

/**
 * What's already been paid on an invoice, remittance by remittance:
 * [{ rem, amount }] — lines naming it (or a replaced number it took over).
 */
export const paymentsFor = (invoice, remittances, invoices) =>
  (remittances || []).flatMap((rem) =>
    (rem.items || [])
      .filter(
        (it) => liveInvoiceFor(invoices, it.invoiceNumber)?.id === invoice.id,
      )
      .map((it) => ({ rem, amount: Number(it.amount) || 0 })),
  );

// A remittance's lines as "invoice=amount", in order — to compare two
const lineSet = (rem) =>
  (rem.items || [])
    .map((it) => `${invoiceKey(it.invoiceNumber)}=${r2(it.amount)}`)
    .sort()
    .join("|");

/**
 * A saved remittance that looks like this one — the same invoices with the
 * same amounts, or the same total paid on the same day. Catches one saved
 * twice when the payment number doesn't match (left blank, or entered by
 * hand and then uploaded). Returns { rem, why } or null.
 */
export function findSimilarRemittance(checked, remittances) {
  const lines = lineSet(checked);
  for (const rem of remittances || []) {
    if (lines && lineSet(rem) === lines)
      return {
        rem,
        why: `same ${(rem.items || []).length} invoice${(rem.items || []).length === 1 ? "" : "s"} with the same amounts`,
      };
    if (
      rem.paymentDate === checked.paymentDate &&
      Math.abs((Number(rem.total) || 0) - (Number(checked.total) || 0)) < 0.01
    )
      return { rem, why: "same total paid on the same day" };
  }
  return null;
}
