import { Link } from "react-router-dom";
import { fmt, isBeforeBooks, MONTHS_SHORT } from "../../lib/utils";

// Months before the books start aren't reviewed here. Oldest month first
const toReview = ({ submissions, settings }) =>
  submissions
    .filter(
      (s) =>
        s.status === "submitted" && !isBeforeBooks(settings, s.month, s.year),
    )
    .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const n = toReview(ctx).length;
  return n ? `${n} staff invoice${n === 1 ? "" : "s"} to review` : null;
}

export default function SubmissionsSection({ ctx }) {
  return (
    <>
      {(() => {
        const pending = toReview(ctx);
        if (pending.length === 0) return null;
        const total = pending.reduce((s, x) => s + (x.invoiceAmount || 0), 0);
        return (
          <div className="rounded-xl border p-4 bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span className="text-lg mt-0.5">📄</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
                    {pending.length} invoice submission
                    {pending.length !== 1 ? "s" : ""} awaiting review —{" "}
                    {fmt(total)} total claimed
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {pending.slice(0, 6).map((s) => (
                      <Link
                        key={s.id}
                        to="/invoice-submissions"
                        className="inline-flex items-center gap-1 text-xs bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-400 px-2.5 py-1 rounded-full hover:bg-amber-50 dark:hover:bg-amber-900/20 transition"
                      >
                        <span className="font-semibold">
                          {s.staffName?.split(" ")[0]}
                        </span>
                        <span>
                          — {MONTHS_SHORT[s.month]} {s.year}
                        </span>
                        <span className="opacity-75">
                          {fmt(s.invoiceAmount)}
                        </span>
                      </Link>
                    ))}
                    {pending.length > 6 && (
                      <Link
                        to="/invoice-submissions"
                        className="text-xs text-amber-600 dark:text-amber-400 hover:underline px-1"
                      >
                        +{pending.length - 6} more…
                      </Link>
                    )}
                  </div>
                </div>
              </div>
              <Link
                to="/invoice-submissions"
                className="btn-ghost text-xs flex-shrink-0 self-end sm:self-auto"
              >
                Review all →
              </Link>
            </div>
          </div>
        );
      })()}
    </>
  );
}
