import { Link } from "react-router-dom";
import { invoicesToRevise } from "../../lib/invoiceCheck";
import { MONTHS_SHORT, cleanNum } from "../../lib/utils";

// WSCC invoices whose days no longer match attendance (any month)
const getList = ({ invoices, routes, attendance, staff, holidays }) =>
  invoicesToRevise({ invoices, routes, attendance, staff, holidays });

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const n = getList(ctx).length;
  return n ? `${n} invoice${n === 1 ? "" : "s"} to revise` : null;
}

export default function InvoiceCheckSection({ ctx }) {
  const list = getList(ctx);
  const client = ctx.clientLabel || "Client";
  if (!list.length) return null;
  return (
    <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300 mb-2">
            ⚠ {list.length} {client} invoice{list.length !== 1 ? "s" : ""} no
            longer match attendance
          </p>
          <div className="flex flex-wrap gap-2">
            {list.slice(0, 8).map((x) => (
              <Link
                key={x.invoice.id}
                to="/invoices"
                className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 px-2.5 py-1 rounded-full hover:bg-red-50 dark:hover:bg-red-900/20 transition"
              >
                #{x.invoice.invoiceNumber} · Route {cleanNum(x.route.number)} ·{" "}
                {MONTHS_SHORT[x.invoice.month]}: {x.invoiced} → {x.recorded}{" "}
                days
              </Link>
            ))}
            {list.length > 8 && (
              <Link
                to="/invoices"
                className="text-xs text-red-700 dark:text-red-400 px-1 py-1 hover:underline"
              >
                +{list.length - 8} more
              </Link>
            )}
          </div>
        </div>
        <Link
          to="/invoices"
          className="btn-ghost text-xs flex-shrink-0 self-end sm:self-auto"
        >
          Review →
        </Link>
      </div>
    </div>
  );
}
