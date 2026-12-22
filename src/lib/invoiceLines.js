// ── Invoice lines and the routes they're for ────────────────────────────────
// Usually an invoice is for one route. Sometimes the council lets several
// routes go on one invoice (a route split into two under one PO, say). Each
// line can then say which route it's for and what it is:
//   routeNumber — the route (empty = worked out from the description, else
//                 the invoice's own route)
//   kind        — "days" (route days), "pa" (the PA, same days again) or
//                 "extra" (a one-off charge — no days)
// An invoice whose lines are all for its own route works exactly as before:
// its days are the invoice's days worked.

import { cleanNum } from "./utils";

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** "days" | "pa" | "extra" — set by hand, else a line starting "PA" is PA */
export const lineKind = (l) =>
  l?.kind ||
  (/^PA\b/i.test(String(l?.description || "").trim()) ? "pa" : "days");

/** The route a line is for: set by hand, else a route number named in its
 *  description ("Holy Trinity - T7A" → T-7A), else the invoice's route */
export const lineRouteNumber = (l, inv, routes = []) => {
  if (l?.routeNumber) return l.routeNumber;
  const words = String(l?.description || "").match(/[A-Za-z]*-?\d+[A-Za-z]?/g);
  if (words) {
    const keys = new Set(words.map(norm));
    const hit = routes.find((r) => r.number && keys.has(norm(r.number)));
    if (hit) return hit.number;
  }
  return inv.routeNumber;
};

/**
 * The routes an invoice covers and the days for each:
 * [{ routeNumber, days, own }]. One route → the invoice's days worked.
 */
export function invoiceRouteDays(inv, routes = []) {
  const own = {
    routeNumber: inv.routeNumber,
    days: Number(inv.daysWorked) || 0,
    own: true,
  };
  const lines = inv.lines?.length > 1 ? inv.lines : null;
  if (!lines) return [own];
  const byRoute = new Map();
  lines.forEach((l) => {
    const rn = lineRouteNumber(l, inv, routes);
    const k = cleanNum(rn);
    if (!byRoute.has(k))
      byRoute.set(k, {
        routeNumber: rn,
        days: 0,
        own: k === cleanNum(inv.routeNumber),
      });
    if (lineKind(l) === "days") byRoute.get(k).days += Number(l.qty) || 0;
  });
  // All its own route's: as before — the days worked (it may have been
  // corrected by hand)
  if (byRoute.size === 1 && byRoute.has(cleanNum(inv.routeNumber)))
    return [own];
  return [...byRoute.values()].map((x) => ({
    ...x,
    days: Math.round(x.days * 100) / 100,
  }));
}

/** Route numbers other than its own that an invoice also covers */
export const otherRoutes = (inv, routes = []) =>
  invoiceRouteDays(inv, routes)
    .filter((x) => !x.own)
    .map((x) => x.routeNumber);
