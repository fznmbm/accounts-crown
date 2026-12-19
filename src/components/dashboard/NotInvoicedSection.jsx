import { Link } from "react-router-dom";
import { getInvoiceGaps, holdReasonLabel } from "../../lib/invoiceGaps";
import { fmt, MONTHS_SHORT, cleanNum } from "../../lib/utils";

// Months worked but not invoiced, and months on hold — last 12 months,
// whatever month the dashboard is showing (same rules as Invoices)
const getGaps = ({ routes, invoices, attendance = [], invoiceHolds = [] }) => {
  const gaps = getInvoiceGaps({ routes, invoices, attendance, invoiceHolds });
  const missedCells = gaps.rows.flatMap(({ route, cells }) =>
    cells.filter((c) => c.status === "missed").map((c) => ({ route, ...c })),
  );
  const heldCells = gaps.rows
    .flatMap(({ route, cells }) =>
      cells.filter((c) => c.status === "hold").map((c) => ({ route, ...c })),
    )
    .map((c) => ({
      ...c,
      daysHeld: Math.floor((Date.now() - (c.hold.createdAt || 0)) / 86400000),
    }))
    .sort((a, b) => b.daysHeld - a.daysHeld);
  return { gaps, missedCells, heldCells };
};

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const { missedCells, gaps } = getGaps(ctx);
  if (missedCells.length)
    return `${missedCells.length} month${missedCells.length === 1 ? "" : "s"} worked but not invoiced`;
  if (gaps.summary.holdsOver30)
    return `${gaps.summary.holdsOver30} invoice hold${gaps.summary.holdsOver30 === 1 ? "" : "s"} over 30 days`;
  return null;
}

export default function NotInvoicedSection({ ctx }) {
  const { gaps, missedCells, heldCells } = getGaps(ctx);
  // Opens Invoices → Not invoiced (all routes)
  const openGaps = () => localStorage.setItem("inv_view", "gaps");
  return (
    <>
      {(missedCells.length > 0 || heldCells.length > 0) && (
        <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4">
          <div className="flex items-start gap-3">
            <span className="text-red-500 dark:text-red-400 text-lg mt-0.5">
              !
            </span>
            <div className="flex-1 min-w-0 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
                <p className="text-sm font-semibold text-red-800 dark:text-red-300">
                  {missedCells.length > 0 && (
                    <>
                      {missedCells.length} month
                      {missedCells.length === 1 ? "" : "s"} worked but not
                      invoiced — about {fmt(gaps.summary.missedValue)} + VAT
                    </>
                  )}
                  {missedCells.length > 0 && heldCells.length > 0 && " · "}
                  {heldCells.length > 0 && (
                    <span className="text-purple-800 dark:text-purple-300">
                      {heldCells.length} on hold
                      {gaps.summary.holdsOver30 > 0 && (
                        <span className="text-red-700 dark:text-red-400">
                          {" "}
                          ({gaps.summary.holdsOver30} over 30 days)
                        </span>
                      )}
                    </span>
                  )}
                </p>
                <Link
                  to="/invoices"
                  onClick={openGaps}
                  className="text-xs font-medium text-red-700 dark:text-red-400 hover:underline whitespace-nowrap py-1"
                >
                  View in Not invoiced →
                </Link>
              </div>

              {missedCells.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {missedCells.slice(0, 8).map((c) => (
                    <Link
                      key={`${c.route.id}-${c.year}-${c.month}`}
                      to="/invoices"
                      state={{ holdRouteId: c.route.id }}
                      className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 px-2.5 py-1.5 rounded-full hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                    >
                      Route {cleanNum(c.route.number)} · {MONTHS_SHORT[c.month]}{" "}
                      {String(c.year).slice(2)}
                      {c.estValue > 0 && (
                        <span className="font-semibold">{fmt(c.estValue)}</span>
                      )}
                    </Link>
                  ))}
                  {missedCells.length > 8 && (
                    <Link
                      to="/invoices"
                      onClick={openGaps}
                      className="text-xs text-red-700 dark:text-red-400 px-2 py-1.5 hover:underline"
                    >
                      +{missedCells.length - 8} more
                    </Link>
                  )}
                </div>
              )}

              {heldCells.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {heldCells.slice(0, 8).map((c) => {
                    const old = c.daysHeld > 30;
                    return (
                      <Link
                        key={`${c.route.id}-${c.year}-${c.month}`}
                        to="/invoices"
                        state={{ holdRouteId: c.route.id }}
                        title={c.hold.note || undefined}
                        className={`inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border px-2.5 py-1.5 rounded-full transition ${
                          old
                            ? "border-red-300 dark:border-red-700 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                            : "border-purple-200 dark:border-purple-700 text-purple-700 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20"
                        }`}
                      >
                        ⏸ Route {cleanNum(c.route.number)} ·{" "}
                        {MONTHS_SHORT[c.month]} {String(c.year).slice(2)} ·{" "}
                        {holdReasonLabel(c.hold.reason, ctx.clientLabel)}
                        <span className="font-semibold">{c.daysHeld}d</span>
                      </Link>
                    );
                  })}
                  {heldCells.length > 8 && (
                    <Link
                      to="/invoices"
                      onClick={openGaps}
                      className="text-xs text-purple-700 dark:text-purple-400 px-2 py-1.5 hover:underline"
                    >
                      +{heldCells.length - 8} more
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
