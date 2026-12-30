import { Link } from "react-router-dom";
import { fmt, cleanNum } from "../../lib/utils";

export default function ActiveRoutesSection({ ctx }) {
  const { routes, staff, pupils, divider } = ctx;
  // Not the ones whose last run day has passed
  const today = new Date().toLocaleDateString("en-CA");
  const active = routes.filter(
    (r) => r.active && (!r.lastRunDay || r.lastRunDay >= today),
  );

  return (
    <>
      <div className="card p-5">
        <div
          className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
        >
          <h3 className="section-title">
            Active routes
            <span className="muted font-normal ml-2">{active.length}</span>
          </h3>
          <Link
            to="/routes"
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            Manage
          </Link>
        </div>
        {active.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-6">
            No routes yet
          </p>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto max-h-80 pr-2">
            {active.map((r) => {
              const driver = staff.find((s) => s.id === r.primaryDriverId);
              const childCount = pupils.filter(
                (p) => p.routeId === r.id && p.status === "active",
              ).length;
              const needsPA = pupils.some(
                (p) =>
                  p.routeId === r.id && p.requiresPA && p.status === "active",
              );
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        Route {cleanNum(r.number)}
                      </p>
                      {r.suspended && (
                        <span className="chip-amber text-xs">Suspended</span>
                      )}
                    </div>
                    <p className="muted">
                      {r.name} · {driver?.name || "No driver"}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {childCount > 0 && (
                        <span className="text-xs text-purple-600 dark:text-purple-400">
                          🧒 {childCount} child
                          {childCount !== 1 ? "ren" : ""}
                        </span>
                      )}
                      {needsPA && (
                        <span className="text-xs text-amber-600 dark:text-amber-400">
                          ⚠ PA required
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    {fmt(r.dailyRate)}/day
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
