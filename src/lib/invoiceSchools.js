// ── Invoices by school ──────────────────────────────────────────────────────
import { routeForNumber } from "./utils";

/** The school an invoice is for: its route's school, else the route's name */
export const schoolOf = (inv, routes) => {
  const r = routeForNumber(routes, inv.routeNumber);
  return (r?.school || r?.name || inv.routeName || "").trim() || "No school";
};

/** [{ school, invoices, total, owed }] in name order. Spelling that differs
 *  only by capitals or spaces is the same school */
export function groupBySchool(invoices, routes) {
  const groups = new Map();
  invoices.forEach((inv) => {
    const school = schoolOf(inv, routes);
    const k = school.toLowerCase().replace(/[^a-z0-9]/g, "");
    const g = groups.get(k) || {
      key: k,
      school,
      invoices: [],
      total: 0,
      owed: 0,
    };
    g.invoices.push(inv);
    // A replaced invoice is listed, but its money is on the new one
    if (!inv.isRevised) {
      g.total += Number(inv.total) || 0;
      g.owed += (Number(inv.total) || 0) - (Number(inv.paidAmount) || 0);
    }
    groups.set(k, g);
  });
  return [...groups.values()].sort((a, b) => a.school.localeCompare(b.school));
}
