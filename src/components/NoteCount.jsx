import { useApp } from "../context/AppContext";
import { useNotes } from "../context/NotesContext";
import { notesFor } from "../lib/notes";

// 📝 with the number of open notes for a route, staff member or invoice.
// Tap to see them and add one. Shown faintly when there are none, so you
// can still add the first note from the row.
//   <NoteCount type="route" item={route} month={m} year={y} />
export default function NoteCount({ type, item, month, year, className = "" }) {
  const { notes = [] } = useApp();
  const { showNotesFor } = useNotes();
  if (!item?.id) return null;

  const open = notesFor(notes, { type, id: item.id });
  const important = open.some((n) => n.priority === "important");

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation(); // don't also open the row
        showNotesFor({ type, item, month, year });
      }}
      title={
        open.length
          ? `${open.length} open note${open.length === 1 ? "" : "s"}`
          : "Add a note"
      }
      aria-label={open.length ? `${open.length} open notes` : "Add a note"}
      className={`inline-flex items-center justify-center gap-0.5 min-w-[2rem] h-7 px-1.5 rounded-full text-xs font-semibold transition-colors flex-shrink-0 ${
        open.length === 0
          ? "text-gray-300 dark:text-gray-600 hover:text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
          : important
            ? "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-900/60"
            : "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/60"
      } ${className}`}
    >
      <span aria-hidden="true">📝</span>
      {open.length > 0 && <span>{open.length}</span>}
    </button>
  );
}
