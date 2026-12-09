import { Link } from "react-router-dom";
import {
  fmt,
  currentMonth,
  currentYear,
  getAllocAmountForStaff,
} from "../../lib/utils";

export default function StaffBalancesSection({ ctx }) {
  const { staff, allocations, payments, staffCharges = [], divider } = ctx;

  return (
    <>
      <div className="card p-5 flex flex-col max-h-72">
        <div
          className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
        >
          <h3 className="section-title">Staff balances</h3>
          <Link
            to="/staff-ledger"
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            Full ledger
          </Link>
        </div>
        {staff.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
            No staff added yet
          </p>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto flex-1">
            {staff.map((s) => {
              const earned = allocations.reduce(
                (sum, a) => sum + getAllocAmountForStaff(a, s.id),
                0,
              );
              const paid = payments
                .filter((p) => p.staffId === s.id)
                .reduce((sum, p) => sum + p.amount, 0);
              // Deductions due up to this month count, as in the Staff
              // Ledger, so both screens show the same balance
              const nowKey = currentYear() * 12 + currentMonth();
              const deducted = staffCharges
                .filter(
                  (c) =>
                    c.staffId === s.id &&
                    !c.isExternal &&
                    c.status !== "waived" &&
                    c.deductYear * 12 + c.deductMonth <= nowKey,
                )
                .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
              const balance = earned - paid - deducted;
              const paidText = `${fmt(paid)} paid${deducted ? ` + ${fmt(deducted)} deducted` : ""} of ${fmt(earned)}`;
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between py-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 avatar text-xs flex-shrink-0">
                      {s.name[0]}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {s.name}
                      </p>
                      <p className="muted capitalize">
                        {s.type?.replace("_", " ")}
                      </p>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0 pl-2">
                    {earned === 0 ? (
                      <span className="muted text-xs">—</span>
                    ) : balance > 0.01 ? (
                      <div>
                        <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                          Owe {fmt(balance)}
                        </p>
                        <p className="muted">{paidText}</p>
                      </div>
                    ) : balance < -0.01 ? (
                      <div>
                        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                          Overpaid {fmt(Math.abs(balance))}
                        </p>
                        <p className="muted">{paidText}</p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-sm font-semibold text-green-700 dark:text-green-400">
                          ✓ Settled
                        </p>
                        <p className="muted">{fmt(paid)} paid</p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
