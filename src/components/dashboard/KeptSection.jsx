import { fmt, MONTHS_SHORT } from "../../lib/utils";

export default function KeptSection({ ctx }) {
  const { money, month, clientLabel } = ctx;

  return (
    <>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
        <span>
          Kept so far:{" "}
          <b
            className={
              money.keptSoFar >= 0
                ? "text-green-700 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }
          >
            {fmt(money.keptSoFar)}
          </b>
          {!money.complete && (
            <span className="text-gray-500 dark:text-gray-400">
              {" "}
              ({fmt(money.earnedProfit)} when everything's in and paid)
            </span>
          )}
        </span>
        <span>
          Bank in {MONTHS_SHORT[month]}:{" "}
          <b className="text-green-700 dark:text-green-400">
            +{fmt(money.cashIn)}
          </b>{" "}
          in ·{" "}
          <b className="text-gray-900 dark:text-gray-100">
            −{fmt(money.cashOut)}
          </b>{" "}
          out to staff
        </span>
        {money.usualDaysToPay != null && (
          <span className="text-gray-500 dark:text-gray-400">
            {clientLabel} usually pays in {money.usualDaysToPay} days
          </span>
        )}
      </div>
    </>
  );
}
