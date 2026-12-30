import { Link } from "react-router-dom";
import Badge from "../Badge";
import { fmt, MONTHS_SHORT, cleanNum } from "../../lib/utils";

export default function MonthInvoicesSection({ ctx }) {
  const { invoices, month, year, divider } = ctx;
  // Still to be paid first
  const mi = invoices
    .filter((x) => x.month === month && x.year === year)
    .sort((a, b) => (a.status === "paid") - (b.status === "paid"));
  return (
    <>
      <div className="card p-5">
        <div
          className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
        >
          <h3 className="section-title">
            Invoices — {MONTHS_SHORT[month]} {year}
            <span className="muted font-normal ml-2">{mi.length}</span>
          </h3>
          <Link
            to="/invoices"
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            View all
          </Link>
        </div>
        {mi.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
            No invoices this month
          </p>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto max-h-80 pr-2">
            {mi.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between py-3"
              >
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    #{inv.invoiceNumber}
                  </p>
                  <p className="muted">
                    Route {cleanNum(inv.routeNumber)} · {inv.routeName}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge type={inv.status} />
                  <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {fmt(inv.total)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
