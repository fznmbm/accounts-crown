import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import Modal, { FormField, FormGrid, ModalFooter } from "./Modal";
import { uid, fmt, MONTHS } from "../lib/utils";

// Records payments for several people in one go, after they've been paid in
// the bank app. Each person gets their own payment, exactly as if it had been
// entered on the payment form: deductions due are taken off and marked.
//
//   people    — rows from getPayables(), all with something to pay
//   routesFor — (staffId, month, year) → the allocations a payment covers

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export default function MarkPaid({
  people,
  month,
  year,
  routesFor,
  onClose,
  onSaved,
}) {
  const {
    payments,
    setPayments,
    staffCharges = [],
    setStaffCharges,
    addAuditEntry,
  } = useApp();
  const [date, setDate] = useState(
    () => new Date().toISOString().split("T")[0],
  );
  const [reference, setReference] = useState(`${MONTHS[month]} ${year} pay`);
  const [amounts, setAmounts] = useState(() =>
    Object.fromEntries(people.map((r) => [r.key, r.netToPay.toFixed(2)])),
  );
  const [saving, setSaving] = useState(false);

  const amountOf = (r) => round2(parseFloat(amounts[r.key]));
  const total = round2(people.reduce((s, r) => s + amountOf(r), 0));
  const invalid = people.filter((r) => !(amountOf(r) > 0));
  const word = people.length === 1 ? "payment" : "payments";

  const save = async () => {
    if (saving) return;
    if (!date) return toast.error("Enter the date they were paid.");
    if (invalid.length)
      return toast.error(`Enter an amount for ${invalid[0].name}.`);
    setSaving(true);
    const now = Date.now();
    const chargeTo = new Map(); // deduction id → payment it came off
    const records = people.map((r, i) => {
      const id = uid();
      r.outstandingCharges.forEach((c) => chargeTo.set(c.id, id));
      const amount = amountOf(r);
      return {
        id,
        staffId: r.isExternal ? "" : r.staffId,
        isExternal: r.isExternal,
        externalName: r.isExternal ? r.name : "",
        amount,
        date,
        type: amount < r.netToPay - 0.005 ? "partial" : "regular",
        month,
        year,
        reference: reference.trim(),
        notes: "",
        allocationIds: r.isExternal
          ? []
          : routesFor(r.staffId, month, year).map((a) => a.id),
        periodMonth: month,
        periodYear: year,
        createdAt: now + i,
      };
    });
    // All saved together. The form stays open if it fails (message shown)
    if (!(await setPayments([...payments, ...records]))) {
      setSaving(false);
      return;
    }
    records.forEach((p, i) =>
      addAuditEntry(
        "create",
        "payment",
        p.id,
        `Payment to ${people[i].name} — ${fmt(p.amount)}`,
      ),
    );
    if (chargeTo.size) {
      const ok = await setStaffCharges(
        staffCharges.map((c) =>
          chargeTo.has(c.id)
            ? { ...c, status: "deducted", paymentId: chargeTo.get(c.id) }
            : c,
        ),
      );
      if (!ok) {
        toast.error(
          "The payments were saved, but the deductions weren't marked. Open the Deductions tab and check them.",
          { duration: 15000 },
        );
        onSaved(records);
        return;
      }
    }
    toast.success(
      `${records.length} ${word} recorded, ${fmt(total)} in total.${
        chargeTo.size
          ? ` ${chargeTo.size} deduction${chargeTo.size > 1 ? "s" : ""} taken off.`
          : ""
      }`,
    );
    onSaved(records);
  };

  return (
    <Modal
      title={`Mark as paid: ${MONTHS[month]} ${year}`}
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-4">
        <FormGrid cols={2}>
          <FormField label="Paid on" hint="Date it left the bank">
            <input
              type="date"
              className="input"
              aria-label="Paid on"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </FormField>
          <FormField label="Reference">
            <input
              className="input"
              aria-label="Reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </FormField>
        </FormGrid>

        <div>
          <p className="label mb-1">Amount paid</p>
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {people.map((r) => {
              const amount = amountOf(r);
              const gap = round2(r.netToPay - amount);
              const off = r.outstandingCharges.reduce(
                (s, c) => s + c.amount,
                0,
              );
              return (
                <li
                  key={r.key}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                      {r.name}
                    </p>
                    {off > 0 && (
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        After {fmt(off)} deduction
                        {r.outstandingCharges.length > 1 ? "s" : ""}
                      </p>
                    )}
                    {!(amount > 0) ? (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        Enter an amount
                      </p>
                    ) : gap > 0.005 ? (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        {fmt(gap)} stays to pay
                      </p>
                    ) : gap < -0.005 ? (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        {fmt(-gap)} more than they're owed
                      </p>
                    ) : null}
                  </div>
                  <div className="relative w-32 flex-shrink-0">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">
                      £
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      className="input pl-7 text-right"
                      aria-label={`Amount paid to ${r.name}`}
                      value={amounts[r.key]}
                      onChange={(e) =>
                        setAmounts((all) => ({
                          ...all,
                          [r.key]: e.target.value,
                        }))
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between pt-3 border-t border-gray-200 dark:border-gray-600 text-sm font-semibold text-gray-900 dark:text-gray-100">
            <span>
              Total ({people.length} {people.length === 1 ? "person" : "people"}
              )
            </span>
            <span>{fmt(total)}</span>
          </div>
        </div>
      </div>
      <ModalFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={saving}
          onClick={save}
        >
          {saving ? "Saving…" : `Record ${people.length} ${word}`}
        </button>
      </ModalFooter>
    </Modal>
  );
}
