import { Link } from "react-router-dom";
import { fmt, fmtD } from "../../lib/utils";

export default function RemittancesSection({ ctx }) {
  const { remittances, divider } = ctx;
  const recentRem = [...remittances]
    .sort(
      (a, b) =>
        String(b.paymentDate || "").localeCompare(
          String(a.paymentDate || ""),
        ) || b.createdAt - a.createdAt,
    )
    .slice(0, 5);
  return (
    <>
      <div className="card p-5">
        <div
          className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
        >
          <h3 className="section-title">Recent remittances</h3>
          <Link
            to="/remittances"
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            View all
          </Link>
        </div>
        {recentRem.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
            No remittances yet
          </p>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto max-h-80 pr-2">
            {recentRem.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between py-3"
              >
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Payment #{r.paymentNumber}
                  </p>
                  <p className="muted mt-0.5">
                    {r.items?.length || 0} invoice
                    {r.items?.length === 1 ? "" : "s"} · {fmtD(r.paymentDate)}
                  </p>
                </div>
                <span className="text-sm font-semibold text-green-700 dark:text-green-400">
                  {fmt(r.total)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
