import { Link } from "react-router-dom";
import {
  fmt,
  currentMonth,
  currentYear,
  getAllocAmountForStaff,
} from "../../lib/utils";

export default function StaffBalancesSection({ ctx }) {
  const { staff, allocations, payments, staffCharges = [], divider } = ctx;
  // Deductions due up to this month count, as in the Staff Ledger, so both
  // screens show the same balance
  const nowKey = currentYear() * 12 + currentMonth();
  const rows = staff
    .map((s) => {
      const earned = allocations.reduce(
        (sum, a) => sum + getAllocAmountForStaff(a, s.id),
        0,
      );
      const paid = payments
        .filter((p) => p.staffId === s.id)
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const deducted = staffCharges
        .filter(
          (c) =>
            c.staffId === s.id &&
            !c.isExternal &&
            c.status !== "waived" &&
            c.deductYear * 12 + c.deductMonth <= nowKey,
        )
        .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
      return { s, earned, paid, deducted, balance: earned - paid - deducted };
    })
    // Nothing earned, paid or deducted yet: nothing to show
    .filter((r) => r.earned || r.paid || r.deducted)
    // Anyone owed or overpaid first, biggest first
    .sort(
      (a, b) =>
        Math.round(Math.abs(b.balance) * 100) -
          Math.round(Math.abs(a.balance) * 100) ||
        a.s.name.localeCompare(b.s.name),
    );
  const unsettled = rows.filter((r) => Math.abs(r.balance) > 0.01).length;

  return (
    <>
      <div className="card p-5">
        <div
          className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
        >
          <h3 className="section-title">
            Staff balances
            {rows.length > 0 && (
              <span className="muted font-normal ml-2">
                {unsettled
                  ? `${unsettled} not settled`
                  : `All ${rows.length} settled`}
              </span>
            )}
          </h3>
          <Link
            to="/staff-ledger"
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            Full ledger
          </Link>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
            Nothing earned or paid yet
          </p>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto max-h-80 pr-2">
            {rows.map(({ s, earned, paid, deducted, balance }) => {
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
                    {balance > 0.01 ? (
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
