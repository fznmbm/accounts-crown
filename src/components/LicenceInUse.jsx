import { useState } from "react";
import { useApp } from "../context/AppContext";
import Modal, { FormField, ModalFooter } from "./Modal";
import { Choices } from "./PoolFields";
import { toast } from "sonner";
import {
  START,
  licenceChanges,
  licenceOn,
  removeChange,
  startUsing,
} from "../lib/licenceInUse";

const day = (d) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const vehicle = (l) => l.vehicleRegistration || l.vehicleLicenceNumber || "";
const labelOf = (l) => [l.authority, vehicle(l)].filter(Boolean).join(" · ");

/** Which of a driver's licences they work under. Shown when there's a choice. */
export default function LicenceInUse({ person, licences }) {
  const { staffLicences, setStaffLicences } = useApp();
  const [form, setForm] = useState(null); // { id, date, before }
  const [saving, setSaving] = useState(false);
  if (licences.length < 2) return null;

  const today = new Date().toLocaleDateString("en-CA");
  const now = licenceOn(licences, today);
  const changes = licenceChanges(licences);
  const find = (id) => licences.find((l) => l.id === id);
  // Days before the first change have no licence unless we ask
  const askBefore = !!form?.date && !licenceOn(licences, form.date);
  const ready = form?.id && form.date && (!askBefore || form.before);

  const save = async (next) => {
    if (saving) return false;
    setSaving(true);
    const changed = new Map(next.map((l) => [l.id, l]));
    const ok = await setStaffLicences(
      staffLicences.map((l) => changed.get(l.id) || l),
    );
    setSaving(false);
    return ok;
  };

  const submit = async () => {
    if (!ready) return;
    let next = startUsing(licences, form.id, form.date);
    if (askBefore && form.before !== "unknown")
      next = startUsing(next, form.before, START);
    if (!(await save(next))) return; // message shown; the form stays open
    toast.success(
      `${person.name}: ${find(form.id).authority} from ${day(form.date)}.`,
    );
    setForm(null);
  };

  return (
    <section
      aria-label="Licence in use"
      className={now ? "card p-4 space-y-3" : "alert-warn !p-4 space-y-3"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {now ? `Using now: ${labelOf(now)}` : "Which licence do they use?"}
          </p>
          <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
            {now
              ? "Their journeys show under this council's licence."
              : `${person.name} has ${licences.length} licences. Choose one so their journeys show under the right council.`}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setForm({ id: "", date: today, before: "" })}
        >
          {now ? "Change" : "Choose licence"}
        </button>
      </div>

      {changes.length > 0 && (
        <ul className="text-sm text-gray-700 dark:text-gray-300 space-y-1">
          {changes[0].date !== START && (
            <li className="text-amber-700 dark:text-amber-400">
              Before {day(changes[0].date)}: not set
            </li>
          )}
          {changes.map((c) => (
            <li key={c.date} className="flex items-center gap-2">
              <span className="min-w-0">
                {c.date === START ? "From the start" : `From ${day(c.date)}`}:{" "}
                {labelOf(find(c.id))}
              </span>
              <button
                type="button"
                className="btn-remove"
                disabled={saving}
                aria-label={`Remove ${find(c.id).authority}, ${c.date === START ? "from the start" : `from ${day(c.date)}`}`}
                onClick={() => save(removeChange(licences, c.date))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <Modal
          title={`Licence ${person.name} uses`}
          onClose={() => setForm(null)}
        >
          <div className="space-y-4">
            <Choices
              label="Licence"
              options={licences.map((l) => ({
                value: l.id,
                label: labelOf(l),
              }))}
              value={form.id}
              onChange={(id) => setForm((p) => ({ ...p, id }))}
            />
            <FormField
              label="Using it from"
              hint="The first day they worked under this licence."
            >
              <input
                className="input"
                type="date"
                value={form.date}
                onChange={(e) => {
                  const date = e.target.value;
                  setForm((p) => ({ ...p, date }));
                }}
              />
            </FormField>
            {askBefore && (
              <Choices
                label="Before that day, they used"
                options={[
                  ...licences.map((l) => ({ value: l.id, label: labelOf(l) })),
                  { value: "unknown", label: "Not sure" },
                ]}
                value={form.before}
                onChange={(before) => setForm((p) => ({ ...p, before }))}
              />
            )}
          </div>
          <ModalFooter>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setForm(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={submit}
              disabled={!ready || saving}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </ModalFooter>
        </Modal>
      )}
    </section>
  );
}
