import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../context/ConfirmContext";
import Modal, { FormField, FormGrid, ModalFooter } from "./Modal";
import {
  MONTHS,
  YEARS,
  currentMonth,
  currentYear,
  cleanNum,
  uid,
} from "../lib/utils";
import {
  NOTE_SCOPES,
  NOTE_CATEGORIES,
  LINK_TYPES,
  makeLink,
  scopeLabel,
} from "../lib/notes";

// Category a note gets from the first thing it's linked to
const CATEGORY_FOR_LINK = {
  route: "route",
  staff: "staff",
  invoice: "invoicing",
  payment: "payments",
  submission: "payments",
};

const short = (text, n = 60) =>
  text.length > n ? `${text.slice(0, n - 1)}…` : text;

/**
 * Add or edit a note.
 *  note:    an existing note to edit, or null to add one
 *  initial: values for a new note, e.g. { month, year, links, scope }
 */
export default function NoteModal({ note = null, initial = {}, onClose }) {
  const { notes, setNotes, routes, staff, invoices, payments, submissions } =
    useApp();
  const { user } = useAuth();
  const showConfirm = useConfirm();

  const [form, setForm] = useState(() =>
    note
      ? { ...note }
      : {
          body: "",
          links: [],
          scope: "month",
          month: currentMonth(),
          year: currentYear(),
          endMonth: null,
          endYear: null,
          category: "other",
          priority: "normal",
          remindOn: "",
          ...initial,
        },
  );
  const [linkType, setLinkType] = useState("route");
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const staffName = useMemo(() => {
    const m = new Map((staff || []).map((s) => [s.id, s.name]));
    return (id) => m.get(id) || "";
  }, [staff]);

  // What can be linked, for the chosen type. Invoices, payments and
  // submissions are limited to the note's month (newest 100 for general).
  const options = useMemo(() => {
    const inMonth = (x) =>
      form.scope === "general" ||
      (x.month === Number(form.month) && x.year === Number(form.year));
    const newest = (list) => list.slice(0, 100);
    switch (linkType) {
      case "route":
        return [...(routes || [])]
          .sort(
            (a, b) =>
              (parseInt(cleanNum(a.number)) || 0) -
              (parseInt(cleanNum(b.number)) || 0),
          )
          .map((r) => makeLink("route", r));
      case "staff":
        return [...(staff || [])]
          .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
          .map((s) => makeLink("staff", s));
      case "invoice":
        return newest(
          (invoices || [])
            .filter(inMonth)
            .sort(
              (a, b) =>
                (parseInt(b.invoiceNumber) || 0) -
                (parseInt(a.invoiceNumber) || 0),
            ),
        ).map((i) => makeLink("invoice", i));
      case "payment":
        return newest(
          (payments || [])
            .filter(inMonth)
            .sort((a, b) => (b.date || "").localeCompare(a.date || "")),
        ).map((p) =>
          makeLink("payment", { ...p, staffName: staffName(p.staffId) }),
        );
      case "submission":
        return newest(
          (submissions || [])
            .filter(inMonth)
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
        ).map((s) => makeLink("submission", s));
      default:
        return [];
    }
  }, [
    linkType,
    form.scope,
    form.month,
    form.year,
    routes,
    staff,
    invoices,
    payments,
    submissions,
    staffName,
  ]);

  const addLink = (id) => {
    const link = options.find((o) => o.id === id);
    if (!link) return;
    setForm((f) => {
      if (f.links.some((l) => l.type === link.type && l.id === link.id))
        return f;
      return {
        ...f,
        links: [...f.links, link],
        // First link sets the category, if you haven't chosen one
        category:
          f.links.length === 0 && f.category === "other"
            ? CATEGORY_FOR_LINK[link.type] || "other"
            : f.category,
      };
    });
  };
  const removeLink = (link) =>
    set(
      "links",
      form.links.filter((l) => !(l.type === link.type && l.id === link.id)),
    );

  const save = async (patch = {}, auditText) => {
    const body = (form.body || "").trim();
    if (!body) {
      toast.error("Write the note first.");
      return;
    }
    setSaving(true);
    const rec = {
      ...form,
      ...patch,
      body,
      id: note?.id || uid(),
      createdAt: note?.createdAt || Date.now(),
      status: patch.status || form.status || "open",
    };
    if (rec.scope !== "pinned") {
      rec.endMonth = null;
      rec.endYear = null;
    }
    const next = note
      ? notes.map((n) => (n.id === note.id ? rec : n))
      : [...notes, rec];
    const ok = await setNotes(next, {
      action: note ? "update" : "create",
      id: rec.id,
      label: auditText || `Note ${note ? "updated" : "added"}: ${short(body)}`,
      changes: {
        Scope: scopeLabel(rec),
        ...(rec.links.length && {
          "Linked to": rec.links.map((l) => l.label).join(", "),
        }),
        ...(rec.priority === "important" && { Priority: "Important" }),
      },
    });
    setSaving(false);
    if (ok === false) return;
    toast.success(
      patch.status === "resolved"
        ? "Note resolved."
        : patch.status === "open"
          ? "Note reopened."
          : note
            ? "Note saved."
            : "Note added.",
    );
    onClose();
  };

  const resolve = () =>
    save(
      {
        status: "resolved",
        resolvedAt: Date.now(),
        resolvedBy: user?.email || "",
      },
      `Note resolved: ${short(form.body.trim())}`,
    );
  const reopen = () =>
    save(
      { status: "open", resolvedAt: null, resolvedBy: "" },
      `Note reopened: ${short(form.body.trim())}`,
    );

  const remove = async () => {
    const ok = await showConfirm({
      title: "Delete this note?",
      message: "It will be removed for everyone. Resolving keeps a record.",
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    const done = await setNotes(
      notes.filter((n) => n.id !== note.id),
      {
        action: "delete",
        id: note.id,
        label: `Note deleted: ${short(note.body)}`,
      },
    );
    if (done === false) return;
    toast.success("Note deleted.");
    onClose();
  };

  const linkedHere = new Set(form.links.map((l) => `${l.type}:${l.id}`));
  const resolved = note?.status === "resolved";

  return (
    <Modal title={note ? "Note" : "New note"} onClose={onClose} size="md">
      <div className="space-y-4">
        {resolved && (
          <div className="rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 px-3 py-2 text-sm text-green-800 dark:text-green-300">
            ✓ Resolved
            {note.resolvedBy && ` by ${note.resolvedBy}`}
            {note.resolvedAt &&
              ` on ${new Date(note.resolvedAt).toLocaleDateString("en-GB")}`}
          </div>
        )}

        <FormField label="Note *">
          <textarea
            className="input"
            rows={4}
            autoFocus={!note}
            value={form.body}
            onChange={(e) => set("body", e.target.value)}
            placeholder="e.g. Route 1234 only ran 15 days in October — school closed for flooding"
          />
        </FormField>

        {/* Links */}
        <FormField label="Linked to">
          {form.links.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {form.links.map((l) => (
                <span
                  key={`${l.type}:${l.id}`}
                  className="inline-flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-full pl-2.5 pr-1 py-0.5"
                >
                  {l.label}
                  <button
                    type="button"
                    onClick={() => removeLink(l)}
                    className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-blue-100 dark:hover:bg-blue-800/50"
                    aria-label={`Remove ${l.label}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {form.links.length === 0 && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
              Not linked to anything — it's a note for the whole month. Pick
              below to link it to a route, person, invoice…
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              className="input sm:w-36"
              value={linkType}
              onChange={(e) => setLinkType(e.target.value)}
              aria-label="Link type"
            >
              {Object.entries(LINK_TYPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <select
              className="input flex-1 min-w-0"
              value=""
              onChange={(e) => addLink(e.target.value)}
              aria-label="Add link"
            >
              <option value="">
                {options.length
                  ? `+ Add ${LINK_TYPES[linkType].toLowerCase()}…`
                  : `No ${LINK_TYPES[linkType].toLowerCase()}s for this month`}
              </option>
              {options
                .filter((o) => !linkedHere.has(`${o.type}:${o.id}`))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
            </select>
          </div>
        </FormField>

        {/* Scope */}
        <FormField label="Shows">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {Object.entries(NOTE_SCOPES).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => set("scope", v)}
                className={`px-3 py-2 rounded-lg border text-sm text-left sm:text-center transition-colors ${
                  form.scope === v
                    ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-medium"
                    : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </FormField>

        {form.scope !== "general" && (
          <FormGrid cols={2}>
            <FormField label={form.scope === "pinned" ? "From" : "Month"}>
              <div className="flex gap-2">
                <select
                  className="input flex-1"
                  value={form.month ?? ""}
                  onChange={(e) => set("month", Number(e.target.value))}
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  className="input w-24"
                  value={form.year ?? ""}
                  onChange={(e) => set("year", Number(e.target.value))}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </FormField>
            {form.scope === "pinned" && (
              <FormField label="Until (optional)">
                <div className="flex gap-2">
                  <select
                    className="input flex-1"
                    value={form.endMonth ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        endMonth:
                          e.target.value === "" ? null : Number(e.target.value),
                        endYear:
                          e.target.value === ""
                            ? null
                            : (f.endYear ?? f.year ?? currentYear()),
                      }))
                    }
                  >
                    <option value="">Until resolved</option>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={i}>
                        {m}
                      </option>
                    ))}
                  </select>
                  {form.endMonth != null && (
                    <select
                      className="input w-24"
                      value={form.endYear ?? ""}
                      onChange={(e) => set("endYear", Number(e.target.value))}
                    >
                      {YEARS.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </FormField>
            )}
          </FormGrid>
        )}

        <FormGrid cols={2}>
          <FormField label="Category">
            <select
              className="input"
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
            >
              {Object.entries(NOTE_CATEGORIES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Remind me on (optional)">
            <input
              className="input"
              type="date"
              value={form.remindOn || ""}
              onChange={(e) => set("remindOn", e.target.value)}
            />
          </FormField>
        </FormGrid>

        <label className="flex items-center gap-2.5 cursor-pointer text-sm text-gray-700 dark:text-gray-300">
          <input
            type="checkbox"
            className="w-4 h-4 rounded"
            checked={form.priority === "important"}
            onChange={(e) =>
              set("priority", e.target.checked ? "important" : "normal")
            }
          />
          <span>
            <b className="text-red-600 dark:text-red-400">Important</b> — shown
            in red, and must be ticked as read before the month is closed
          </span>
        </label>
      </div>

      <ModalFooter>
        {note && (
          <button
            type="button"
            className="btn-ghost text-red-600 dark:text-red-400 sm:mr-auto"
            onClick={remove}
            disabled={saving}
          >
            Delete
          </button>
        )}
        {note &&
          (resolved ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={reopen}
              disabled={saving}
            >
              Reopen
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary"
              onClick={resolve}
              disabled={saving}
            >
              ✓ Resolve
            </button>
          ))}
        <button
          type="button"
          className="btn-primary"
          onClick={() => save()}
          disabled={saving}
        >
          {saving ? "Saving…" : note ? "Save" : "Add note"}
        </button>
      </ModalFooter>
    </Modal>
  );
}
