import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import { useFeature } from "../context/LicenceContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import DocumentUploader from "../components/DocumentUploader";
import { uid } from "../lib/utils";
import {
  buildDeadlines,
  deadlineSettings,
  dueText,
  fmtDate,
  isoDate,
  fromIso,
  addMonths,
  repeatMonths,
  DEADLINE_TYPES,
  REPEATS,
  STARTERS,
} from "../lib/deadlines";

// P2-16 — company & tax deadlines from Settings, plus the operator's own
// (licences, insurance, inspections). Everything is kept in settings.deadlines.

const CHIP = {
  overdue: "chip-red",
  soon: "chip-amber",
  upcoming: "chip-gray",
  done: "chip-green",
};

const EMPTY = {
  name: "",
  type: "licence",
  authority: "",
  dueDate: "",
  repeat: "12",
  repeatMonths: "",
  remindDays: 30,
  notes: "",
  documents: [],
};

export default function Deadlines() {
  const {
    settings,
    setSettings,
    vatReturns = [],
    hmrcPayments = [],
    payrollRuns = [],
  } = useApp();
  const showConfirm = useConfirm();
  const showTax = useFeature("accounts");
  const [tab, setTab] = useState("all");
  const [doneFor, setDoneFor] = useState(null); // item being marked done
  const [doneForm, setDoneForm] = useState({});
  const [editing, setEditing] = useState(null); // custom deadline or "new"
  const [form, setForm] = useState(EMPTY);

  const items = useMemo(
    () =>
      buildDeadlines({
        settings,
        vatReturns,
        hmrcPayments,
        payrollRuns,
        showTax,
      }),
    [settings, vatReturns, hmrcPayments, payrollRuns, showTax],
  );
  const shown = items.filter(
    (x) =>
      tab === "all" ||
      (tab === "tax" && x.group === "tax") ||
      (tab === "own" && x.group === "own"),
  );
  const open = shown.filter((x) => x.status !== "done");
  const done = shown
    .filter((x) => x.status === "done")
    .sort((a, b) => b.due - a.due);
  const overdue = items.filter((x) => x.status === "overdue").length;
  const soon = items.filter((x) => x.status === "soon").length;

  // Group the open ones by month
  const byMonth = [];
  open.forEach((x) => {
    const label = x.due.toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
    });
    const g = byMonth[byMonth.length - 1];
    if (g?.label === label) g.items.push(x);
    else byMonth.push({ label, items: [x] });
  });

  // ── Saving ────────────────────────────────────────────────────────────────
  const dl = deadlineSettings(settings);
  const save = (patch) =>
    setSettings({
      ...settings,
      deadlines: { ...(settings?.deadlines || {}), ...patch },
    });
  const saveCustom = (list) => save({ custom: list });

  // ── Mark done ─────────────────────────────────────────────────────────────
  const openDone = (x) => {
    const months = x.custom ? repeatMonths(x.custom) : 0;
    setDoneFor(x);
    setDoneForm({
      doneAt: isoDate(new Date()),
      note: "",
      nextDue: months ? isoDate(addMonths(x.due, months)) : "",
    });
  };

  const confirmDone = async () => {
    const x = doneFor;
    let ok;
    if (x.custom) {
      const c = x.custom;
      const months = repeatMonths(c);
      if (months && !doneForm.nextDue) {
        toast.error("Please choose the next due date.");
        return;
      }
      const updated = months
        ? {
            ...c,
            history: [
              ...(c.history || []),
              {
                dueDate: c.dueDate,
                doneAt: doneForm.doneAt,
                note: doneForm.note,
              },
            ],
            dueDate: doneForm.nextDue,
          }
        : { ...c, doneAt: doneForm.doneAt, doneNote: doneForm.note };
      ok = await saveCustom(
        dl.custom.map((d) => (d.id === c.id ? updated : d)),
      );
    } else {
      ok = await save({
        done: {
          ...dl.done,
          [x.key]: { doneAt: doneForm.doneAt, note: doneForm.note },
        },
      });
    }
    if (!ok) return; // save failed — keep the box open
    toast.success(
      x.custom && repeatMonths(x.custom)
        ? `${x.title} renewed — next due ${fmtDate(fromIso(doneForm.nextDue))}.`
        : `${x.title} marked done.`,
    );
    setDoneFor(null);
  };

  const undoDone = async (x) => {
    if (x.done?.auto) return;
    const yes = await showConfirm({
      title: "Mark as not done?",
      message: x.title,
      type: "warning",
      confirmLabel: "Not done",
    });
    if (!yes) return;
    if (x.custom) {
      const { doneAt: _a, doneNote: _n, ...rest } = x.custom;
      await saveCustom(dl.custom.map((d) => (d.id === rest.id ? rest : d)));
    } else {
      const { [x.key]: _gone, ...restDone } = dl.done;
      await save({ done: restDone });
    }
  };

  // ── Add / edit your own ───────────────────────────────────────────────────
  const openNew = () => {
    setForm(EMPTY);
    setEditing("new");
  };
  const openEdit = (c) => {
    setForm({ ...EMPTY, ...c });
    setEditing(c);
  };
  const ff = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));
  const pickStarter = (s) =>
    setForm((p) => ({
      ...p,
      name: s.name,
      type: s.type,
      repeat: s.repeat,
      remindDays: 30,
    }));

  const saveOwn = async () => {
    if (!form.name.trim() || !form.dueDate) {
      toast.error("Please fill in the name and the due date.");
      return;
    }
    if (form.repeat === "custom" && !(Number(form.repeatMonths) > 0)) {
      toast.error("Please say how many months between renewals.");
      return;
    }
    const record = {
      ...form,
      name: form.name.trim(),
      remindDays: Number(form.remindDays) || 30,
      id: editing === "new" ? uid() : editing.id,
      createdAt: editing === "new" ? Date.now() : editing.createdAt,
    };
    const ok = await saveCustom(
      editing === "new"
        ? [...dl.custom, record]
        : dl.custom.map((d) => (d.id === record.id ? record : d)),
    );
    if (!ok) return; // save failed — keep the form open
    toast.success(editing === "new" ? "Deadline added." : "Deadline updated.");
    setEditing(null);
  };

  const deleteOwn = async () => {
    const yes = await showConfirm({
      title: `Delete "${editing.name}"?`,
      message: "The deadline and its renewal history will be removed.",
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const ok = await saveCustom(dl.custom.filter((d) => d.id !== editing.id));
    if (!ok) return;
    toast.success("Deadline deleted.");
    setEditing(null);
  };

  const undoRenewal = async () => {
    const hist = [...(editing.history || [])];
    const last = hist.pop();
    if (!last) return;
    const updated = { ...editing, history: hist, dueDate: last.dueDate };
    const ok = await saveCustom(
      dl.custom.map((d) => (d.id === editing.id ? updated : d)),
    );
    if (!ok) return;
    toast.success(
      `Last renewal undone — due ${fmtDate(fromIso(last.dueDate))} again.`,
    );
    setEditing(null);
  };

  // ── Row ───────────────────────────────────────────────────────────────────
  const Row = ({ x }) => (
    <div className="flex items-start gap-3 py-3 border-b border-gray-100 dark:border-gray-700 last:border-0">
      <div className="w-12 shrink-0 text-center">
        <div className="text-lg font-semibold leading-none text-gray-900 dark:text-gray-100">
          {x.due.getDate()}
        </div>
        <div className="text-[11px] uppercase text-gray-500 dark:text-gray-400">
          {x.due.toLocaleDateString("en-GB", { month: "short" })}
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {x.title}
        </div>
        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
          {[x.sub, x.rule].filter(Boolean).join(" · ")}
        </div>
        {(x.note || x.done?.note) && (
          <div className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
            {x.note || x.done.note}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <span className={CHIP[x.status]}>
            {x.status === "done" && x.done?.doneAt
              ? `Done ${fmtDate(fromIso(x.done.doneAt))}`
              : dueText(x)}
          </span>
          {x.status !== "done" && (
            <button
              className="btn-secondary text-xs py-1"
              onClick={() => openDone(x)}
            >
              {x.custom && repeatMonths(x.custom) ? "Renewed" : "Mark done"}
            </button>
          )}
          {x.status === "done" && !x.done?.auto && (
            <button className="btn-ghost text-xs" onClick={() => undoDone(x)}>
              Undo
            </button>
          )}
          {x.custom && (
            <button
              className="btn-ghost text-xs"
              onClick={() => openEdit(x.custom)}
            >
              Edit
            </button>
          )}
          {x.link && (
            <Link to={x.link} className="btn-ghost text-xs">
              Open VAT ›
            </Link>
          )}
        </div>
      </div>
    </div>
  );

  const authorities = settings?.licensingAuthorities || [];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Deadlines"
        subtitle={
          showTax
            ? "Company, tax, licences and insurance"
            : "Licences, insurance and renewals"
        }
        actions={
          <button className="btn-primary" onClick={openNew}>
            + Add your own
          </button>
        }
      />
      <div className="page-body space-y-4">
        {(overdue > 0 || soon > 0) && (
          <div className={overdue ? "alert-danger" : "alert-warn"}>
            <p className="text-sm">
              {overdue > 0 && (
                <b>
                  {overdue} overdue
                  {soon > 0 ? " · " : ""}
                </b>
              )}
              {soon > 0 && <span>{soon} due soon</span>}
            </p>
          </div>
        )}

        {showTax && (
          <div className="flex gap-1 overflow-x-auto">
            {[
              ["all", "All"],
              ["tax", "Company & tax"],
              ["own", "Licences, insurance & vehicles"],
            ].map(([k, label]) => (
              <button
                key={k}
                className={
                  tab === k ? "btn-primary text-xs" : "btn-ghost text-xs"
                }
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {byMonth.length === 0 && (
          <div className="card p-6 text-center text-sm text-gray-500 dark:text-gray-400">
            Nothing coming up.{" "}
            {tab !== "tax" && (
              <button
                className="text-blue-600 dark:text-blue-400"
                onClick={openNew}
              >
                Add a licence, insurance or renewal date
              </button>
            )}
          </div>
        )}

        {byMonth.map((g) => (
          <div key={g.label} className="card px-4 py-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 pt-3">
              {g.label}
            </div>
            {g.items.map((x) => (
              <Row key={x.key} x={x} />
            ))}
          </div>
        ))}

        {done.length > 0 && (
          <details className="card px-4 py-3">
            <summary className="text-sm font-medium cursor-pointer text-gray-700 dark:text-gray-300">
              Done ({done.length})
            </summary>
            <div className="mt-1">
              {done.map((x) => (
                <Row key={x.key} x={x} />
              ))}
            </div>
          </details>
        )}

        {showTax && (
          <div className="text-xs text-gray-500 dark:text-gray-400 space-y-2">
            <p>
              Company and tax dates come from Settings (year end, VAT quarters,
              PAYE, confirmation statement). VAT ticks itself once the return is
              marked paid on the VAT page.
            </p>
            <label className="flex flex-wrap items-center gap-2">
              Show company and tax deadlines from
              <input
                type="date"
                className="input w-auto text-xs py-1"
                value={
                  settings?.deadlines?.trackFrom ||
                  isoDate(
                    new Date(
                      new Date().getFullYear(),
                      new Date().getMonth() - 3,
                      new Date().getDate(),
                    ),
                  )
                }
                onChange={(e) => save({ trackFrom: e.target.value })}
              />
              <span>— earlier ones are treated as dealt with</span>
            </label>
          </div>
        )}
      </div>

      {/* Mark done / renewed */}
      {doneFor && (
        <Modal
          title={
            doneFor.custom && repeatMonths(doneFor.custom)
              ? `Renewed — ${doneFor.title}`
              : `Mark done — ${doneFor.title}`
          }
          onClose={() => setDoneFor(null)}
          size="sm"
        >
          <div className="space-y-4">
            <FormGrid cols={doneForm.nextDue !== "" ? 2 : 1}>
              <FormField label="Done on">
                <input
                  type="date"
                  className="input"
                  value={doneForm.doneAt}
                  onChange={(e) =>
                    setDoneForm((p) => ({ ...p, doneAt: e.target.value }))
                  }
                />
              </FormField>
              {doneForm.nextDue !== "" && (
                <FormField
                  label="Next due date"
                  hint="Check it against the new certificate"
                >
                  <input
                    type="date"
                    className="input"
                    value={doneForm.nextDue}
                    onChange={(e) =>
                      setDoneForm((p) => ({ ...p, nextDue: e.target.value }))
                    }
                  />
                </FormField>
              )}
            </FormGrid>
            <FormField label="Note (optional)">
              <input
                className="input"
                placeholder="e.g. Filed by accountant, ref 123"
                value={doneForm.note}
                onChange={(e) =>
                  setDoneForm((p) => ({ ...p, note: e.target.value }))
                }
              />
            </FormField>
          </div>
          <ModalFooter>
            <button className="btn-secondary" onClick={() => setDoneFor(null)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={confirmDone}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* Add / edit your own */}
      {editing && (
        <Modal
          title={
            editing === "new" ? "Add a deadline" : `Edit — ${editing.name}`
          }
          onClose={() => setEditing(null)}
        >
          <div className="space-y-4">
            {editing === "new" && (
              <div>
                <p className="label mb-1">Quick start</p>
                {["Company", "My taxi"].map((grp) => (
                  <div key={grp} className="flex flex-wrap gap-1.5 mb-1.5">
                    <span className="text-xs text-gray-500 dark:text-gray-400 w-16 pt-1">
                      {grp}
                    </span>
                    {STARTERS.filter((s) => s.group === grp).map((s) => (
                      <button
                        key={s.name}
                        type="button"
                        className={
                          form.name === s.name ? "chip-blue" : "chip-gray"
                        }
                        onClick={() => pickStarter(s)}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
            <FormField label="Name">
              <input
                className="input"
                value={form.name}
                onChange={ff("name")}
                placeholder="e.g. Operator licence — Crawley"
              />
            </FormField>
            <FormGrid cols={2}>
              <FormField label="Type">
                <select
                  className="input"
                  value={form.type}
                  onChange={ff("type")}
                >
                  {Object.entries(DEADLINE_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Authority (optional)">
                <select
                  className="input"
                  value={form.authority}
                  onChange={ff("authority")}
                >
                  <option value="">—</option>
                  {authorities.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Due date">
                <input
                  type="date"
                  className="input"
                  value={form.dueDate}
                  onChange={ff("dueDate")}
                />
              </FormField>
              <FormField label="Remind me (days before)">
                <input
                  type="number"
                  inputMode="numeric"
                  className="input"
                  value={form.remindDays}
                  onChange={ff("remindDays")}
                />
              </FormField>
              <FormField label="Repeats">
                <select
                  className="input"
                  value={form.repeat}
                  onChange={ff("repeat")}
                >
                  {Object.entries(REPEATS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </FormField>
              {form.repeat === "custom" && (
                <FormField label="Months between renewals">
                  <input
                    type="number"
                    inputMode="numeric"
                    className="input"
                    value={form.repeatMonths}
                    onChange={ff("repeatMonths")}
                  />
                </FormField>
              )}
            </FormGrid>
            <FormField label="Notes (optional)">
              <textarea
                className="input"
                rows={2}
                value={form.notes}
                onChange={ff("notes")}
                placeholder="e.g. Licence number, insurer, policy number"
              />
            </FormField>
            <FormField label="Documents (optional)">
              <DocumentUploader
                documents={form.documents || []}
                onChange={(docs) => setForm((p) => ({ ...p, documents: docs }))}
              />
            </FormField>
            {editing !== "new" && (editing.history || []).length > 0 && (
              <div>
                <p className="label mb-1">Past renewals</p>
                <ul className="text-xs text-gray-600 dark:text-gray-300 space-y-0.5">
                  {[...editing.history].reverse().map((h, i) => (
                    <li key={i}>
                      Due {fmtDate(fromIso(h.dueDate))} — renewed{" "}
                      {h.doneAt ? fmtDate(fromIso(h.doneAt)) : ""}
                      {h.note ? ` · ${h.note}` : ""}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="btn-ghost text-xs mt-1"
                  onClick={undoRenewal}
                >
                  Undo last renewal
                </button>
              </div>
            )}
          </div>
          <ModalFooter>
            {editing !== "new" && (
              <button
                className="btn-ghost text-red-600 dark:text-red-400 mr-auto"
                onClick={deleteOwn}
              >
                Delete
              </button>
            )}
            <button className="btn-secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveOwn}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
