import { useMemo, useState } from "react";
import { useApp } from "../context/AppContext";
import { useNotes } from "../context/NotesContext";
import Modal, { ModalFooter } from "./Modal";
import { notesFor, makeLink, scopeLabel, NOTE_CATEGORIES } from "../lib/notes";

// All notes for one route, staff member or invoice — opened from its 📝 icon.
// target: { type, item, month?, year? } (month/year only pre-fill new notes)
export default function NotesListModal({ target, onClose }) {
  const { notes = [] } = useApp();
  const { openNote, editNote } = useNotes();
  const [showResolved, setShowResolved] = useState(false);

  const link = makeLink(target.type, target.item);
  const list = useMemo(
    () =>
      notesFor(notes, {
        type: target.type,
        id: target.item.id,
        includeResolved: showResolved,
      }),
    [notes, target.type, target.item.id, showResolved],
  );
  const resolvedCount = useMemo(
    () =>
      notesFor(notes, {
        type: target.type,
        id: target.item.id,
        includeResolved: true,
      }).filter((n) => n.status === "resolved").length,
    [notes, target.type, target.item.id],
  );

  return (
    <Modal title={`Notes · ${link.label}`} onClose={onClose} size="md">
      {list.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 py-4 text-center">
          No {showResolved ? "" : "open "}notes for this yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((n) => {
            const resolved = n.status === "resolved";
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => editNote(n)}
                  className={`w-full text-left rounded-lg border border-l-4 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-800/60 border-gray-200 dark:border-gray-700 ${
                    n.priority === "important"
                      ? "border-l-red-500"
                      : n.scope === "pinned"
                        ? "border-l-purple-400"
                        : "border-l-gray-200 dark:border-l-gray-700"
                  } ${resolved ? "opacity-60" : ""}`}
                >
                  <p
                    className={`text-sm text-gray-900 dark:text-gray-100 whitespace-pre-line line-clamp-3 ${
                      resolved ? "line-through" : ""
                    }`}
                  >
                    {n.body}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                    {n.priority === "important" && (
                      <span className="text-red-600 dark:text-red-400 font-semibold">
                        Important ·{" "}
                      </span>
                    )}
                    {n.scope === "pinned" && "📌 "}
                    {scopeLabel(n)} · {NOTE_CATEGORIES[n.category]}
                    {resolved && " · resolved"}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {resolvedCount > 0 && (
        <label className="flex items-center gap-2 mt-3 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
          <input
            type="checkbox"
            className="w-4 h-4 rounded"
            checked={showResolved}
            onChange={(e) => setShowResolved(e.target.checked)}
          />
          Show {resolvedCount} resolved
        </label>
      )}
      <ModalFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={() =>
            openNote({
              links: [link],
              ...(target.month != null && {
                month: target.month,
                year: target.year,
              }),
            })
          }
        >
          + Add note
        </button>
      </ModalFooter>
    </Modal>
  );
}
