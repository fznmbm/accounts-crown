import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import Modal, { FormField, ModalFooter } from "./Modal";
import { MONTHS } from "../lib/utils";

// Asks "why are you changing a closed month?" when attendance, allocations
// or invoices in a closed month are about to change (P1-04). The app's
// save waits for the answer: a reason lets the change through and goes in
// the Audit log; Cancel stops it.
//
// One reason covers that month for 15 minutes, so a run of edits (e.g. a
// day of attendance) only asks once.
const REMEMBER_MS = 15 * 60 * 1000;

export default function MonthLock() {
  const { registerMonthLock } = useApp();
  const [ask, setAsk] = useState(null); // { periods, what, resolve }
  const [reason, setReason] = useState("");
  const remembered = useRef(new Map()); // closeId → { reason, until }

  useEffect(() => {
    if (!registerMonthLock) return;
    registerMonthLock(({ periods, what }) => {
      const now = Date.now();
      // Remembered per month AND per kind of change (attendance /
      // allocations / invoices), so each gets its own reason
      const known = periods.map((c) =>
        remembered.current.get(`${c.id}:${what}`),
      );
      if (known.every((k) => k && k.until > now)) {
        return Promise.resolve(known[0].reason);
      }
      return new Promise((resolve) => {
        setReason("");
        setAsk({ periods, what, resolve });
      });
    });
    return () => registerMonthLock(null);
  }, [registerMonthLock]);

  if (!ask) return null;

  const names = ask.periods
    .map((c) => `${MONTHS[c.month]} ${c.year}`)
    .join(", ");
  const finish = (value) => {
    if (value != null) {
      ask.periods.forEach((c) =>
        remembered.current.set(`${c.id}:${ask.what}`, {
          reason: value,
          until: Date.now() + REMEMBER_MS,
        }),
      );
    }
    if (value == null)
      toast(
        `Not changed — ${names} ${ask.periods.length === 1 ? "is" : "are"} closed.`,
      );
    ask.resolve(value);
    setAsk(null);
  };

  return (
    <Modal
      title={`🔒 ${names} ${ask.periods.length === 1 ? "is" : "are"} closed`}
      onClose={() => finish(null)}
      size="sm"
    >
      <div className="space-y-3 text-sm">
        <p className="text-gray-600 dark:text-gray-300">
          You're changing {ask.what} in a closed month. Say why — it goes in the
          Audit log with the change. (One reason covers this month for the next
          15 minutes.)
        </p>
        <FormField label="Reason *">
          <textarea
            className="input"
            rows={3}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. WSCC queried Route 115's days — corrected the register"
          />
        </FormField>
      </div>
      <ModalFooter>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => finish(null)}
        >
          Cancel — don't change it
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!reason.trim()}
          onClick={() => finish(reason.trim())}
        >
          Make the change
        </button>
      </ModalFooter>
    </Modal>
  );
}
