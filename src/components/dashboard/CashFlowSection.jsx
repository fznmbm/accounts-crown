import { Link } from "react-router-dom";
import { fmt, MONTHS } from "../../lib/utils";

export default function CashFlowSection({ ctx }) {
  const { money, month, year, clientLabel, divider } = ctx;

  return (
    <>
      <div className="card p-5">
        <div
          className={`flex items-center justify-between mb-4 pb-3 ${divider}`}
        >
          <div>
            <h3 className="section-title">
              Cash flow — {MONTHS[month]} {year}
            </h3>
            <p className="muted mt-0.5">
              Expected income vs committed staff costs
            </p>
          </div>
          <Link
            to="/allocations"
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            Manage allocations
          </Link>
        </div>

        {(() => {
          // Same figures as the cards above (lib/money.js)
          const expectedFromWSCC = money.stillToCome;
          const alreadyReceived = money.received;
          const totalOwedStaff = money.staffCost;
          const alreadyPaidStaff = money.staffPaid;
          const stillOwedStaff = money.staffStillOwed;
          // Earned profit: net income minus staff cost earned
          const netPosition = money.earnedProfit;
          const canPayStaff = expectedFromWSCC >= stillOwedStaff;

          return (
            <div className="space-y-4">
              {/* Bar visual */}
              <div className="space-y-2">
                {/* WSCC income bar */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-gray-500 dark:text-gray-400">
                      {clientLabel} income
                    </span>
                    <span className="font-medium text-gray-900 dark:text-gray-100">
                      {fmt(alreadyReceived + expectedFromWSCC)}
                    </span>
                  </div>
                  <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div className="h-full flex rounded-full overflow-hidden">
                      <div
                        className="bg-green-500 dark:bg-green-600 transition-all"
                        style={{
                          width: `${alreadyReceived + expectedFromWSCC > 0 ? (alreadyReceived / (alreadyReceived + expectedFromWSCC)) * 100 : 0}%`,
                        }}
                      />
                      <div
                        className="bg-green-200 dark:bg-green-900 transition-all"
                        style={{
                          width: `${alreadyReceived + expectedFromWSCC > 0 ? (expectedFromWSCC / (alreadyReceived + expectedFromWSCC)) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-4 mt-1">
                    <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                      <span className="w-2 h-2 rounded-full bg-green-500 dark:bg-green-600 inline-block" />
                      {clientLabel} received {fmt(alreadyReceived)}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                      <span className="w-2 h-2 rounded-full bg-green-200 dark:bg-green-900 inline-block" />
                      {clientLabel} expected {fmt(expectedFromWSCC)}
                    </span>
                  </div>
                </div>

                {/* Staff cost bar */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-gray-500 dark:text-gray-400">
                      Staff costs
                    </span>
                    <span className="font-medium text-gray-900 dark:text-gray-100">
                      {fmt(totalOwedStaff)}
                    </span>
                  </div>
                  <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div className="h-full flex rounded-full overflow-hidden">
                      <div
                        className="bg-blue-500 dark:bg-blue-600 transition-all"
                        style={{
                          width: `${totalOwedStaff > 0 ? (alreadyPaidStaff / totalOwedStaff) * 100 : 0}%`,
                        }}
                      />
                      <div
                        className="bg-blue-200 dark:bg-blue-900 transition-all"
                        style={{
                          width: `${totalOwedStaff > 0 ? (stillOwedStaff / totalOwedStaff) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-4 mt-1">
                    <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                      <span className="w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-600 inline-block" />
                      Paid {fmt(alreadyPaidStaff)}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                      <span className="w-2 h-2 rounded-full bg-blue-200 dark:bg-blue-900 inline-block" />
                      Still owed {fmt(stillOwedStaff)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Summary row */}
              <div className="flex items-center justify-between pt-3 border-t border-gray-100 dark:border-gray-700">
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Earned profit (ex-VAT)
                  </p>
                  <p
                    className={`text-lg font-semibold ${netPosition >= 0 ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
                  >
                    {netPosition >= 0 ? "+" : ""}
                    {fmt(netPosition)}
                  </p>
                </div>
                <div className="text-right">
                  {totalOwedStaff === 0 ? (
                    <span className="chip-gray">No allocations this month</span>
                  ) : canPayStaff ? (
                    <span className="chip-green">✓ Safe to pay staff</span>
                  ) : (
                    <span className="chip-red">
                      ⚠ Await {clientLabel} payment first
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </>
  );
}
