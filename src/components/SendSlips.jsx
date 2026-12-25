import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import Modal, { ModalFooter } from "./Modal";
import { fmt } from "../lib/utils";
import { getPaymentSlip, paymentSlipFile } from "../lib/paymentSlip";
import { downloadFile, sendFile, waNumber } from "../lib/shareFile";

// Payment slips to send, one person at a time: straight after a pay run, or
// for one payment from the Payments list.
//
//   list — the payments
export default function SendSlips({ list, onClose }) {
  const { payments, allocations, staff, staffCharges, settings } = useApp();
  const [sent, setSent] = useState([]); // payment ids already opened

  const slips = useMemo(
    () =>
      list.map((payment) => ({
        id: payment.id,
        slip: getPaymentSlip({
          payment,
          payments,
          allocations,
          staff,
          staffCharges,
        }),
      })),
    [list, payments, allocations, staff, staffCharges],
  );
  const many = slips.length > 1;

  const send = async ({ id, slip }) => {
    const company = settings?.companyName;
    const how = await sendFile({
      file: paymentSlipFile(slip, settings),
      phone: slip.phone,
      text: `Hi ${slip.name.split(" ")[0]}, we've paid you ${fmt(slip.amount)} for ${slip.period}. Here is your payment slip.${company ? ` Thanks, ${company}` : ""}`,
    });
    if (how === "cancelled") return;
    setSent((all) => [...all, id]);
    if (how === "downloaded")
      toast.info(
        waNumber(slip.phone)
          ? "Slip downloaded. Attach it in the WhatsApp chat."
          : `Slip downloaded. No mobile number is saved for ${slip.name}, so pick them in WhatsApp and attach it.`,
        { duration: 8000 },
      );
  };

  return (
    <Modal
      title={many ? "Send payment slips" : "Payment slip"}
      onClose={onClose}
      size={many ? "lg" : "md"}
    >
      {many && (
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">
          Send them one at a time, or close and send them later from the
          Payments tab.
        </p>
      )}
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {slips.map((s) => (
          <li
            key={s.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 py-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {s.slip.name} · {fmt(s.slip.amount)}
                {sent.includes(s.id) && (
                  <span className="ml-2 text-xs font-medium text-green-600 dark:text-green-400">
                    ✓ Opened
                  </span>
                )}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {s.slip.period}
                {s.slip.left > 0.01 && ` · ${fmt(s.slip.left)} still to pay`}
                {!waNumber(s.slip.phone) && (
                  <span className="text-amber-600 dark:text-amber-400">
                    {" "}
                    · no mobile number saved
                  </span>
                )}
              </p>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              <button
                type="button"
                className="btn-secondary flex-1 sm:flex-none"
                onClick={() => downloadFile(paymentSlipFile(s.slip, settings))}
              >
                Download
              </button>
              <button
                type="button"
                className="btn-secondary flex-1 sm:flex-none"
                onClick={() => send(s)}
              >
                💬 Send slip
              </button>
            </div>
          </li>
        ))}
      </ul>
      <ModalFooter>
        <button type="button" className="btn-primary" onClick={onClose}>
          {many ? "Done" : "Close"}
        </button>
      </ModalFooter>
    </Modal>
  );
}
