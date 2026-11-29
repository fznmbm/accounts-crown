import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import NoteModal from "../components/NoteModal";

// Opens the note form from anywhere (the + Note button, the N key, a 📝
// icon on a row). Pages say what you're looking at with useNoteContext(),
// so a new note starts with that month and route or staff member filled in.

const NotesContext = createContext(null);

export function NotesProvider({ children }) {
  const [open, setOpen] = useState(null); // { note } or { initial }
  const [pageCtx, setPageCtx] = useState(null);

  const openNote = useCallback(
    (initial = {}) => {
      const ctx = pageCtx || {};
      setOpen({
        initial: {
          ...(ctx.month != null && { month: ctx.month, year: ctx.year }),
          links: ctx.links || [],
          ...initial,
        },
      });
    },
    [pageCtx],
  );
  const editNote = useCallback((note) => setOpen({ note }), []);
  const close = useCallback(() => setOpen(null), []);

  // N = new note, except while typing or when a window is already open
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (
        t &&
        (t.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))
      )
        return;
      if (open || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      openNote();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openNote]);

  const value = useMemo(
    () => ({ openNote, editNote, setPageCtx }),
    [openNote, editNote],
  );

  return (
    <NotesContext.Provider value={value}>
      {children}
      {open && (
        <NoteModal note={open.note} initial={open.initial} onClose={close} />
      )}
    </NotesContext.Provider>
  );
}

export const useNotes = () => {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error("useNotes must be used inside NotesProvider");
  return ctx;
};

/**
 * Tell the note form what this page is showing, e.g.
 *   useNoteContext({ month, year, links: [makeLink("route", route)] })
 * Cleared when the page closes.
 */
export function useNoteContext(ctx) {
  const { setPageCtx } = useNotes();
  const key = JSON.stringify(ctx || null);
  useEffect(() => {
    setPageCtx(ctx ? JSON.parse(key) : null);
    return () => setPageCtx(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setPageCtx]);
}
