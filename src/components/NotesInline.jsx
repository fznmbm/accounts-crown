import { useMemo } from "react";
import { useApp } from "../context/AppContext";
import { useNotes } from "../context/NotesContext";
import { notesFor, makeLink, scopeLabel } from "../lib/notes";

// Open notes for one route or person, shown inside a page (Staff Ledger,
// Allocations). With month + year: only notes for that month (including
// pinned ones and general notes for the item). Without: all open notes.
//   <NotesInline type="staff" item={person} />
//   <NotesInline type="route" item={route} month={m} year={y} compact />
// compact: no box and nothing at all when there are no notes.
export default function NotesInline({
  type,
  item,
  month = null,
  year = null,
  compact = false,
}) {
  const { notes = [] } = useApp();
  const { openNote, editNote } = useNotes();

  const list = useMemo(
    () =>
      item?.id
        ? notesFor(notes, {
            type,
            id: item.id,
            month,
            year,
            includeGeneral: true,
          })
        : [],
    [notes, type, item?.id, month, year],
  );

  if (!item?.id) return null;
  if (compact && list.length === 0) return null;

  const add = () =>
    openNote({
      links: [makeLink(type, item)],
      ...(month != null && { month, year }),
    });

  const rows = (
    <ul className="space-y-1">
      {list.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              editNote(n);
            }}
            className="w-full text-left flex items-start gap-2 rounded px-1 -mx-1 py-1 hover:bg-gray-50 dark:hover:bg-gray-800/60"
          >
            <span
              className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                n.priority === "important" ? "bg-red-500" : "bg-amber-500"
              }`}
            />
            <span className="min-w-0 text-sm">
              <span className="text-gray-900 dark:text-gray-100 line-clamp-2">
                {n.body}
              </span>
              <span className="block text-[11px] text-gray-500 dark:text-gray-400">
                {n.scope === "pinned" && "📌 "}
                {scopeLabel(n)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  if (compact) return <div className="mt-1.5">{rows}</div>;

  return (
    <div className="card p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
          📝 Notes
          {list.length > 0 && (
            <span className="ml-1.5 text-xs font-normal text-gray-500 dark:text-gray-400">
              {list.length} open
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={add}
          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline py-1"
        >
          + Add note
        </button>
      </div>
      {list.length > 0 ? (
        <div className="mt-2">{rows}</div>
      ) : (
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
          No open notes.
        </p>
      )}
    </div>
  );
}
