import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useNotes } from "../context/NotesContext";
import { MONTHS } from "../lib/utils";
import { inMonth, isLinked, sortNotes, scopeLabel } from "../lib/notes";

// "Read these first" — shown where you invoice and pay (P1-21).
//
// Shows the OPEN notes that matter here for the month:
//  - linked to any of `items` (e.g. the routes being invoiced, the person
//    being paid) — for that month, pinned across it, or general; and
//  - not linked to anything, in one of `categories` (e.g. a general
//    "Invoicing" note for October).
//
// items:      [{ type: "route" | "staff" | ..., id }]
// categories: ["invoicing", "route"] etc.
// addLink:    a link for "+ Add note" to start with (optional)
export default function NotesBanner({
  month,
  year,
  items = [],
  categories = [],
  addLink = null,
  max = 5,
}) {
  const { notes = [] } = useApp();
  const { openNote, editNote } = useNotes();

  const list = useMemo(() => {
    if (month == null || year == null || month === "" || year === "") return [];
    const m = Number(month);
    const y = Number(year);
    return sortNotes(
      notes.filter((n) => {
        if (n.status === "resolved") return false;
        const forMonth = inMonth(n, m, y) || n.scope === "general";
        if (!forMonth) return false;
        if (n.links.length === 0)
          // General notes with no link are too broad for a banner
          return n.scope !== "general" && categories.includes(n.category);
        return items.some((it) => isLinked(n, it.type, it.id));
      }),
    );
  }, [notes, month, year, items, categories]);

  if (list.length === 0) return null;
  const important = list.some((n) => n.priority === "important");

  return (
    <div
      className={`rounded-lg border px-3 py-2.5 text-sm ${
        important
          ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800"
          : "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800"
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <p
          className={`font-semibold ${
            important
              ? "text-red-800 dark:text-red-300"
              : "text-amber-800 dark:text-amber-300"
          }`}
        >
          📝 {list.length} note{list.length === 1 ? "" : "s"} for{" "}
          {MONTHS[Number(month)]} {year} — read before you go on
        </p>
        <button
          type="button"
          onClick={() =>
            openNote({
              month: Number(month),
              year: Number(year),
              links: addLink ? [addLink] : [],
            })
          }
          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap py-1"
        >
          + Add note
        </button>
      </div>
      <ul className="space-y-1">
        {list.slice(0, max).map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => editNote(n)}
              className="w-full text-left flex items-start gap-2 rounded px-1 -mx-1 py-1 hover:bg-white/60 dark:hover:bg-gray-800/60"
            >
              <span
                className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                  n.priority === "important" ? "bg-red-500" : "bg-amber-500"
                }`}
              />
              <span className="min-w-0">
                <span className="text-gray-900 dark:text-gray-100 line-clamp-2">
                  {n.body}
                </span>
                <span className="block text-[11px] text-gray-500 dark:text-gray-400 truncate">
                  {scopeLabel(n)}
                  {n.links.length > 0 &&
                    ` · ${n.links.map((l) => l.label).join(", ")}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > max && (
        <Link
          to="/notes"
          className="inline-block mt-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
        >
          +{list.length - max} more in Notes →
        </Link>
      )}
    </div>
  );
}
