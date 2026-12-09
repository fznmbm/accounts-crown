import { Link } from "react-router-dom";
import {
  buildDeadlines,
  deadlineAlerts,
  dueText,
  fmtDate,
} from "../../lib/deadlines";

// Deadlines overdue or coming up (P2-16)
const getDeadlineAlerts = (ctx) =>
  deadlineAlerts(
    buildDeadlines({
      settings: ctx.settings,
      vatReturns: ctx.vatReturns || [],
      hmrcPayments: ctx.hmrcPayments || [],
      payrollRuns: ctx.payrollRuns || [],
      showTax: ctx.showTax,
    }),
  );

/** One line for the "hidden but urgent" strip, or null */
export function urgent(ctx) {
  const overdue = getDeadlineAlerts(ctx).filter((x) => x.status === "overdue");
  return overdue.length
    ? `${overdue.length} overdue deadline${overdue.length === 1 ? "" : "s"}`
    : null;
}

export default function DeadlinesSection({ ctx }) {
  const deadlines = getDeadlineAlerts(ctx);
  return (
    <>
      {deadlines.length > 0 && (
        <Link
          to="/deadlines"
          className={`block mb-4 ${deadlines.some((x) => x.status === "overdue") ? "alert-danger" : "alert-warn"}`}
        >
          <div className="text-sm font-medium mb-1">
            ⚠ Deadlines — {deadlines.length} need attention
          </div>
          <ul className="text-xs space-y-0.5">
            {deadlines.slice(0, 5).map((x) => (
              <li key={x.key}>
                <b>{dueText(x)}</b> · {x.title} ({fmtDate(x.due)})
              </li>
            ))}
            {deadlines.length > 5 && <li>…and {deadlines.length - 5} more</li>}
          </ul>
        </Link>
      )}
    </>
  );
}
