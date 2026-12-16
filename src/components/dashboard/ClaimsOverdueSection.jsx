import { Link } from "react-router-dom";
import { getExpectedSubmissions } from "../../lib/monthStatus";
import { MONTHS_SHORT, fmt, isBeforeBooks } from "../../lib/utils";

// Staff claims not in by the end of their month — the last 3 months
const getOverdue = ({ allocations, staff, submissions, settings }) => {
  const now = new Date();
  const out = [];
  for (let back = 1; back <= 3; back++) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const month = d.getMonth();
    const year = d.getFullYear();
    if (isBeforeBooks(settings, month, year)) continue;
    getExpectedSubmissions({
      month,
      year,
      allocations,
      staff,
      submissions,
      mustSubmitTypes: settings?.mustSubmitTypes,
      now,
    })
      .people.filter((p) => p.overdue)
      .forEach((p) => out.push({ ...p, month, year }));
  }
  return out;
};

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const n = getOverdue(ctx).length;
  return n ? `${n} staff claim${n === 1 ? "" : "s"} overdue` : null;
}

export default function ClaimsOverdueSection({ ctx }) {
  const list = getOverdue(ctx);
  if (!list.length) return null;
  return (
    <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300 mb-2">
            ⚠ {list.length} staff claim{list.length !== 1 ? "s" : ""} overdue —
            due by the end of their month
          </p>
          <div className="flex flex-wrap gap-2">
            {list.slice(0, 10).map((p) => (
              <Link
                key={`${p.key}-${p.year}-${p.month}`}
                to="/invoice-submissions"
                className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 px-2.5 py-1 rounded-full hover:bg-red-50 dark:hover:bg-red-900/20 transition"
              >
                <span className="font-semibold">{p.name}</span>
                <span>
                  · {MONTHS_SHORT[p.month]} {p.year}
                </span>
                <span className="opacity-75">{fmt(p.expectedAmount)}</span>
              </Link>
            ))}
            {list.length > 10 && (
              <Link
                to="/invoice-submissions"
                className="text-xs text-red-700 dark:text-red-400 px-1 py-1 hover:underline"
              >
                +{list.length - 10} more
              </Link>
            )}
          </div>
        </div>
        <Link
          to="/invoice-submissions"
          className="btn-ghost text-xs flex-shrink-0 self-end sm:self-auto"
        >
          Chase →
        </Link>
      </div>
    </div>
  );
}
