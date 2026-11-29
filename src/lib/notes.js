// ── Notes ────────────────────────────────────────────────────────────────────
// The rules for which notes show where. Used by the note modal, the Notes
// page, the banners in the invoice generator and Staff Payments, the counts
// on rows and (later) Month Close — so they always agree.
//
// Scope (agreed 29 Nov 2026):
//  - month:   shows in that one month only.
//  - pinned:  shows every month from its start month, until it's resolved or
//             its end month passes. Once resolved it still shows in the
//             months it covered (history), but not in later months.
//  - general: not tied to a month. Shows on the Notes page and next to the
//             items it's linked to, never in a month's list.

import { MONTHS_SHORT, cleanNum, fmt } from "./utils";

export const NOTE_SCOPES = {
  month: "This month",
  pinned: "Pinned (every month until resolved)",
  general: "General (no month)",
};

export const NOTE_CATEGORIES = {
  invoicing: "Invoicing",
  payments: "Payments",
  route: "Route",
  staff: "Staff",
  compliance: "Compliance",
  other: "Other",
};

export const LINK_TYPES = {
  route: "Route",
  staff: "Staff",
  invoice: "Invoice",
  payment: "Payment",
  submission: "Submission",
};

export const pk = (year, month) => Number(year) * 12 + Number(month);

const resolvedPk = (note) => {
  if (!note.resolvedAt) return null;
  const d = new Date(note.resolvedAt);
  return pk(d.getFullYear(), d.getMonth());
};

/** Does this note belong to the given month? (general notes never do) */
export function inMonth(note, month, year, { includeResolved = false } = {}) {
  if (note.scope === "general" || note.month == null || note.year == null)
    return false;
  const p = pk(year, month);
  const start = pk(note.year, note.month);
  const resolved = note.status === "resolved";

  if (note.scope === "month") {
    if (p !== start) return false;
    return includeResolved || !resolved;
  }

  // pinned
  if (p < start) return false;
  if (note.endMonth != null && note.endYear != null) {
    if (p > pk(note.endYear, note.endMonth)) return false;
  }
  if (resolved) {
    if (!includeResolved) return false;
    // History: only the months up to when it was resolved
    const r = resolvedPk(note);
    return r == null || p <= r;
  }
  return true;
}

/** Is the note linked to this item? */
export const isLinked = (note, type, id) =>
  (note.links || []).some((l) => l.type === type && l.id === id);

/**
 * Notes for a month and/or an item.
 *  - month + year: only notes that belong to that month
 *  - type + id:    only notes linked to that item
 *  - includeGeneral: with type + id, also general notes for that item
 *  - includeResolved: also resolved ones (history)
 * Sorted: important first, then newest first.
 */
export function notesFor(
  notes = [],
  {
    month = null,
    year = null,
    type = null,
    id = null,
    includeGeneral = false,
    includeResolved = false,
  } = {},
) {
  const byMonth = month != null && year != null;
  return sortNotes(
    notes.filter((n) => {
      if (type && id && !isLinked(n, type, id)) return false;
      if (byMonth) {
        if (inMonth(n, month, year, { includeResolved })) return true;
        return (
          includeGeneral &&
          n.scope === "general" &&
          (includeResolved || n.status !== "resolved")
        );
      }
      return includeResolved || n.status !== "resolved";
    }),
  );
}

/** Number of open notes for an item (optionally only those in a month) */
export const countFor = (notes, type, id, month = null, year = null) =>
  notesFor(notes, { type, id, month, year, includeGeneral: true }).length;

/** Open notes whose reminder date has come (today or earlier) */
export const dueReminders = (notes = [], today = new Date()) => {
  const t = today.toISOString().split("T")[0];
  return sortNotes(
    notes.filter(
      (n) => n.status !== "resolved" && n.remindOn && n.remindOn <= t,
    ),
  );
};

export const sortNotes = (list) =>
  [...list].sort(
    (a, b) =>
      (b.priority === "important") - (a.priority === "important") ||
      (b.createdAt || 0) - (a.createdAt || 0),
  );

/** "Oct 2026" · "Pinned from Sep 2026 until Dec 2026" · "General" */
export function scopeLabel(note) {
  if (note.scope === "general" || note.month == null) return "General";
  const start = `${MONTHS_SHORT[note.month]} ${note.year}`;
  if (note.scope === "month") return start;
  const end =
    note.endMonth != null && note.endYear != null
      ? ` until ${MONTHS_SHORT[note.endMonth]} ${note.endYear}`
      : "";
  return `Pinned from ${start}${end}`;
}

/**
 * A link record, with a label kept in case the item is deleted later.
 * For payments and submissions pass { ...item, staffName } so the label
 * shows who it's for.
 */
export function makeLink(type, item) {
  if (!item) return null;
  const label = {
    route: () =>
      `Route ${cleanNum(item.number)}${item.name ? ` · ${item.name}` : ""}`,
    staff: () => item.name || "Staff member",
    invoice: () =>
      `Invoice #${item.invoiceNumber}${item.routeNumber ? ` · Route ${cleanNum(item.routeNumber)}` : ""}`,
    payment: () =>
      `Payment ${fmt(item.amount || 0)}${item.staffName ? ` · ${item.staffName}` : ""}`,
    submission: () =>
      `Submission${item.staffName ? ` · ${item.staffName}` : ""}${item.month != null ? ` · ${MONTHS_SHORT[item.month]} ${item.year}` : ""}`,
  }[type];
  return { type, id: item.id, label: label ? label() : LINK_TYPES[type] };
}
