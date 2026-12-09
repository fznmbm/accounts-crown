import { Link } from "react-router-dom";
import { MONTHS, cleanNum } from "../../lib/utils";

// Routes with invoices this month but no allocation
const getMissing = ({ invoices, allocations, month, year }) =>
  invoices
    .filter((x) => x.month === month && x.year === year)
    .filter(
      (inv) =>
        !allocations.some(
          (a) =>
            cleanNum(a.routeNumber) === cleanNum(inv.routeNumber) &&
            a.month === month &&
            a.year === year,
        ),
    );

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const n = getMissing(ctx).length;
  return n ? `${n} invoice${n === 1 ? "" : "s"} with no allocation` : null;
}

export default function NoAllocationSection({ ctx }) {
  const { month, year } = ctx;
  const missingAllocations = getMissing(ctx);
  return (
    <>
      {missingAllocations.length > 0 && (
        <div className="alert-info">
          <div className="flex items-start gap-3">
            <span className="text-blue-500 dark:text-blue-400 text-lg mt-0.5">
              ℹ
            </span>
            <div>
              <p className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-2">
                {missingAllocations.length} invoice
                {missingAllocations.length > 1 ? "s" : ""} have no allocation —
                staff costs unknown for {MONTHS[month]} {year}
              </p>
              <div className="flex flex-wrap gap-2">
                {missingAllocations.map((x) => (
                  <Link
                    key={x.id}
                    to="/allocations"
                    className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-400 px-2.5 py-1 rounded-full hover:bg-blue-50 dark:hover:bg-blue-900/20 transition"
                  >
                    Route {x.routeNumber} — {x.routeName}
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
