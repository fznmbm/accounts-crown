import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { useNotes } from "../context/NotesContext";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import { MONTHS, YEARS, currentMonth, currentYear } from "../lib/utils";
import {
  NOTE_CATEGORIES,
  LINK_TYPES,
  inMonth,
  sortNotes,
  scopeLabel,
  dueReminders,
} from "../lib/notes";

// All notes in one place: search, filter, open, resolve.
// Filters are remembered on this device.

const saved = (k, d) => {
  try {
    return localStorage.getItem(`notes_${k}`) ?? d;
  } catch {
    return d;
  }
};
const remember = (k, v) => {
  try {
    localStorage.setItem(`notes_${k}`, v);
  } catch {
    /* private mode */
  }
};

export default function Notes() {
  const { notes, setNotes } = useApp();
  const { user } = useAuth();
  const { openNote, editNote } = useNotes();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(() => saved("status", "open"));
  const [period, setPeriod] = useState(() => saved("period", "all")); // all | month | general
  const [month, setMonth] = useState(currentMonth());
  const [year, setYear] = useState(currentYear());
  const [category, setCategory] = useState(() => saved("category", "all"));
  const [linkType, setLinkType] = useState(() => saved("link", "all"));
  const [importantOnly, setImportantOnly] = useState(
    () => saved("important", "0") === "1",
  );

  const pick = (setter, key) => (e) => {
    setter(e.target.value);
    remember(key, e.target.value);
  };

  const due = useMemo(() => dueReminders(notes), [notes]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortNotes(
      notes.filter((n) => {
        if (status !== "all" && n.status !== status) return false;
        if (period === "general" && n.scope !== "general") return false;
        if (
          period === "month" &&
          !inMonth(n, month, year, { includeResolved: status !== "open" })
        )
          return false;
        if (category !== "all" && n.category !== category) return false;
        if (linkType !== "all" && !n.links.some((l) => l.type === linkType))
          return false;
        if (importantOnly && n.priority !== "important") return false;
        if (q) {
          const hay = [n.body, ...n.links.map((l) => l.label)]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    );
  }, [
    notes,
    search,
    status,
    period,
    month,
    year,
    category,
    linkType,
    importantOnly,
  ]);

  const openCount = notes.filter((n) => n.status !== "resolved").length;

  const resolve = async (n) => {
    const ok = await setNotes(
      notes.map((x) =>
        x.id === n.id
          ? {
              ...x,
              status: "resolved",
              resolvedAt: Date.now(),
              resolvedBy: user?.email || "",
            }
          : x,
      ),
      {
        action: "update",
        id: n.id,
        label: `Note resolved: ${n.body.slice(0, 60)}`,
      },
    );
    if (ok === false) return;
    toast.success("Note resolved.", {
      action: {
        label: "Undo",
        onClick: () =>
          setNotes(
            notes.map((x) =>
              x.id === n.id
                ? { ...x, status: "open", resolvedAt: null, resolvedBy: "" }
                : x,
            ),
          ),
      },
    });
  };

  const clearFilters = () => {
    setSearch("");
    [
      [setStatus, "status", "open"],
      [setPeriod, "period", "all"],
      [setCategory, "category", "all"],
      [setLinkType, "link", "all"],
    ].forEach(([s, k, v]) => {
      s(v);
      remember(k, v);
    });
    setImportantOnly(false);
    remember("important", "0");
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Notes"
        subtitle={`${openCount} open · ${notes.length} in total`}
        actions={
          <button className="btn-primary" onClick={() => openNote()}>
            + New note
          </button>
        }
      />

      <div className="page-body space-y-4">
        {/* Reminders that have come due */}
        {due.length > 0 && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-4">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
              🔔 {due.length} reminder{due.length === 1 ? "" : "s"} due
            </p>
            <div className="flex flex-wrap gap-2">
              {due.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => editNote(n)}
                  className="text-left text-xs bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-300 px-2.5 py-1.5 rounded-full max-w-full truncate hover:bg-amber-100 dark:hover:bg-amber-900/30"
                >
                  {new Date(n.remindOn).toLocaleDateString("en-GB")} ·{" "}
                  {n.body.slice(0, 50)}
                  {n.body.length > 50 && "…"}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="card p-3 space-y-3">
          <input
            className="input"
            type="search"
            placeholder="Search notes and links…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            <select
              className="input"
              value={status}
              onChange={pick(setStatus, "status")}
              aria-label="Status"
            >
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
              <option value="all">Open and resolved</option>
            </select>
            <select
              className="input"
              value={period}
              onChange={pick(setPeriod, "period")}
              aria-label="Month"
            >
              <option value="all">Any month</option>
              <option value="month">For a month…</option>
              <option value="general">General only</option>
            </select>
            <select
              className="input"
              value={category}
              onChange={pick(setCategory, "category")}
              aria-label="Category"
            >
              <option value="all">All categories</option>
              {Object.entries(NOTE_CATEGORIES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={linkType}
              onChange={pick(setLinkType, "link")}
              aria-label="Linked to"
            >
              <option value="all">Linked to anything</option>
              {Object.entries(LINK_TYPES).map(([v, l]) => (
                <option key={v} value={v}>
                  Linked to a {l.toLowerCase()}
                </option>
              ))}
            </select>
            <label className="col-span-2 lg:col-span-1 flex items-center gap-2 px-1 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 rounded"
                checked={importantOnly}
                onChange={(e) => {
                  setImportantOnly(e.target.checked);
                  remember("important", e.target.checked ? "1" : "0");
                }}
              />
              Important only
            </label>
          </div>
          {period === "month" && (
            <div className="flex gap-2">
              <select
                className="input flex-1 sm:flex-none sm:w-40"
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                aria-label="Which month"
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={i}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                className="input w-28"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                aria-label="Which year"
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <p className="hidden sm:block self-center text-xs text-gray-500 dark:text-gray-400">
                Includes notes pinned across this month.
              </p>
            </div>
          )}
        </div>

        {/* List */}
        {list.length === 0 ? (
          <EmptyState
            icon="📝"
            title={notes.length === 0 ? "No notes yet" : "No notes match"}
            description={
              notes.length === 0
                ? "Jot down anything that affects a month, a route or a person — press N or + Note on any page."
                : "Try different filters."
            }
            action={
              notes.length === 0 ? (
                <button className="btn-primary" onClick={() => openNote()}>
                  + New note
                </button>
              ) : (
                <button className="btn-secondary" onClick={clearFilters}>
                  Clear filters
                </button>
              )
            }
          />
        ) : (
          <div className="space-y-2">
            {list.map((n) => {
              const important = n.priority === "important";
              const resolved = n.status === "resolved";
              return (
                <div
                  key={n.id}
                  className={`card p-0 overflow-hidden border-l-4 ${
                    important
                      ? "border-l-red-500"
                      : n.scope === "pinned"
                        ? "border-l-purple-400"
                        : "border-l-gray-200 dark:border-l-gray-700"
                  } ${resolved ? "opacity-60" : ""}`}
                >
                  <div className="flex items-start gap-2 p-3 sm:p-4">
                    <button
                      type="button"
                      onClick={() => editNote(n)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <p
                        className={`text-sm text-gray-900 dark:text-gray-100 whitespace-pre-line line-clamp-4 ${
                          resolved ? "line-through" : ""
                        }`}
                      >
                        {n.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {important && (
                          <span className="text-[11px] font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-900/30 px-2 py-0.5 rounded-full">
                            Important
                          </span>
                        )}
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full ${
                            n.scope === "pinned"
                              ? "bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300"
                              : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                          }`}
                        >
                          {n.scope === "pinned" && "📌 "}
                          {scopeLabel(n)}
                        </span>
                        <span className="text-[11px] bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 px-2 py-0.5 rounded-full">
                          {NOTE_CATEGORIES[n.category] || n.category}
                        </span>
                        {n.links.map((l) => (
                          <span
                            key={`${l.type}:${l.id}`}
                            className="text-[11px] bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full max-w-[14rem] truncate"
                          >
                            {l.label}
                          </span>
                        ))}
                        {n.remindOn && !resolved && (
                          <span className="text-[11px] text-amber-700 dark:text-amber-400">
                            🔔{" "}
                            {new Date(n.remindOn).toLocaleDateString("en-GB")}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1.5">
                        Added{" "}
                        {new Date(n.createdAt).toLocaleDateString("en-GB")}
                        {resolved &&
                          ` · resolved ${new Date(n.resolvedAt).toLocaleDateString("en-GB")}${n.resolvedBy ? ` by ${n.resolvedBy}` : ""}`}
                      </p>
                    </button>
                    {!resolved && (
                      <button
                        type="button"
                        onClick={() => resolve(n)}
                        className="btn-secondary text-xs flex-shrink-0"
                        title="Mark as resolved"
                      >
                        ✓<span className="hidden sm:inline"> Resolve</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
