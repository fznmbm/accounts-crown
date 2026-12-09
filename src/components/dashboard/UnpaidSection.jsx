import { Link } from "react-router-dom";
import { fmt, MONTHS } from "../../lib/utils";

const getUnpaid = ({ invoices, month, year }) =>
  invoices.filter(
    (x) =>
      x.month === month &&
      x.year === year &&
      x.status !== "paid" &&
      !x.isRevised &&
      x.type !== "credit_note",
  );

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const n = getUnpaid(ctx).length;
  return n ? `${n} invoice${n === 1 ? "" : "s"} to chase` : null;
}

export default function UnpaidSection({ ctx }) {
  const { month, year } = ctx;
  const unpaid = getUnpaid(ctx);
  return (
    <>
      {unpaid.length > 0 && (
        <div className="alert-warn">
          <div className="flex items-start gap-3">
            <span className="text-amber-500 dark:text-amber-400 text-lg mt-0.5">
              ⚠
            </span>
            <div>
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
                {unpaid.length} invoice{unpaid.length > 1 ? "s" : ""} require
                chasing — {MONTHS[month]} {year}
              </p>
              <div className="flex flex-wrap gap-2">
                {unpaid.map((x) => (
                  <Link
                    key={x.id}
                    to="/invoices"
                    className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-400 px-2.5 py-1 rounded-full hover:bg-amber-50 dark:hover:bg-amber-900/20 transition"
                  >
                    #{x.invoiceNumber}
                    <span className="font-semibold">
                      {fmt((x.total || 0) - (x.paidAmount || 0))} outstanding
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
