import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DEFAULT_SETTINGS, useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import Modal, { ModalFooter } from "../components/Modal";
import PoolFields, { Choices } from "../components/PoolFields";
import SharePoolLink from "../components/SharePoolLink";
import OwnStaff from "../components/OwnStaff";
import { uid } from "../lib/utils";
import { waNumber } from "../lib/shareFile";
import {
  EMPTY_PERSON,
  POOL_ROLES,
  licenceText,
  phoneKey,
  placeText,
} from "../lib/pool";

// People who could work for us but don't yet: added here, or by themselves
// through the public link (those wait as "New" until accepted).

const YEAR = 365 * 24 * 60 * 60 * 1000;
const HOW = { call: "Called", whatsapp: "WhatsApp", note: "Note" };
const STATUSES = [
  { value: "available", label: "Available" },
  { value: "not_now", label: "Not now" },
];

const drives = (p) => p.role !== "pa";
const assists = (p) => p.role !== "driver";
const day = (at) =>
  new Date(at).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(new Date(at).getFullYear() !== new Date().getFullYear() && {
      year: "numeric",
    }),
  });
/** Last time we spoke to them, or when they were added */
const lastTouch = (p) =>
  new Date(p.lastContactAt || p.linkSentAt || p.createdAt || 0).getTime();

/** What they've changed since: [["Vehicle", "Saloon", "WAV"], …] */
const differences = (p) => {
  const n = p.newDetails;
  if (!n) return [];
  const role = (r) => POOL_ROLES.find((x) => x.value === r)?.label || "";
  return [
    ["Name", p.name, n.name],
    ["Mobile", p.phone, n.phone],
    ["Role", role(p.role), role(n.role)],
    ["Area", placeText(p), placeText(n)],
    ["Vehicle", p.vehicleType, n.vehicleType],
    ["Licence", licenceText(p.licence), licenceText(n.licence)],
    ["Notes", p.notes, n.notes],
  ].filter(([, a, b]) => (a || "") !== (b || ""));
};

function Filter({ on, count, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex items-center gap-1.5 flex-shrink-0 px-3 py-1.5 min-h-11 sm:min-h-0 rounded-full border text-sm transition ${
        on
          ? "bg-blue-50 border-blue-500 text-blue-700 font-medium dark:bg-blue-900/30 dark:text-blue-300"
          : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
      }`}
    >
      {children}
      <span className={on ? "" : "text-gray-400 dark:text-gray-500"}>
        {count}
      </span>
    </button>
  );
}

export default function StaffPool() {
  const { staffPool = [], setStaffPool, staff = [], settings } = useApp();
  const showConfirm = useConfirm();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("driver");
  const [vehicle, setVehicle] = useState("");
  const [notNow, setNotNow] = useState(false);
  const [form, setForm] = useState(null); // person being added or edited
  const [errors, setErrors] = useState({});
  const [talk, setTalk] = useState(null); // { id, how, text, status }
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);

  const vehicleTypes = settings?.vehicleTypes || DEFAULT_SETTINGS.vehicleTypes;
  const councils =
    settings?.licensingAuthorities || DEFAULT_SETTINGS.licensingAuthorities;

  // ── Who to show ───────────────────────────────────────────────────────────
  const { newOnes, list, counts } = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const digits = search.replace(/\D/g, "");
    const matches = (p) => {
      const text = [
        p.name,
        p.postcode,
        p.area,
        p.town,
        p.vehicleType,
        licenceText(p.licence),
        p.notes,
        ...p.contacts.map((c) => c.text),
      ]
        .join(" ")
        .toLowerCase();
      return (
        words.every((w) => text.includes(w)) ||
        (digits.length >= 4 && p.phone.replace(/\D/g, "").includes(digits))
      );
    };
    const all = staffPool.filter((p) => p.status !== "joined" && matches(p));
    const here = all.filter(
      (p) => p.status === (notNow ? "not_now" : "available"),
    );
    const inRole = here.filter(role === "pa" ? assists : drives);
    const byVehicle = {};
    inRole.forEach((p) => {
      if (p.vehicleType)
        byVehicle[p.vehicleType] = (byVehicle[p.vehicleType] || 0) + 1;
    });
    return {
      newOnes: all
        .filter((p) => p.status === "new")
        .sort((a, b) => lastTouch(b) - lastTouch(a)),
      list: inRole
        .filter((p) => role === "pa" || !vehicle || p.vehicleType === vehicle)
        .sort(
          (a, b) =>
            !!b.newDetails - !!a.newDetails || a.name.localeCompare(b.name),
        ),
      counts: {
        drivers: here.filter(drives).length,
        pas: here.filter(assists).length,
        notNow: all.filter((p) => p.status === "not_now").length,
        byVehicle,
      },
    };
  }, [staffPool, search, role, vehicle, notNow]);

  const typesShown = [
    ...new Set([...vehicleTypes, ...Object.keys(counts.byVehicle)]),
  ];
  const active = staffPool.filter((p) => p.status !== "joined").length;

  // ── Saving ────────────────────────────────────────────────────────────────
  // The audit log gets no names: when someone asks us to delete their details,
  // nothing about them should be left behind
  const change = (id, changes, label) =>
    setStaffPool(
      staffPool.map((p) => (p.id === id ? { ...p, ...changes } : p)),
      { action: "update", id, label: `Staff pool: ${label}` },
    );

  const openForm = (person) => {
    setErrors({});
    setForm(person ? { ...person } : { ...EMPTY_PERSON, role });
  };

  // A message goes as soon as that box is changed
  const editForm = (changes) => {
    setForm((p) => p && { ...p, ...changes });
    setErrors((e) =>
      Object.fromEntries(Object.entries(e).filter(([k]) => !(k in changes))),
    );
  };

  const save = async () => {
    if (saving) return;
    const key = phoneKey(form.phone);
    const wrong = {};
    if (form.name.trim().length < 2) wrong.name = "Enter their name";
    if (key.length < 10) wrong.phone = "Enter their full mobile number";
    const already = staffPool.find(
      (p) => p.id !== form.id && phoneKey(p.phone) === key,
    );
    if (!wrong.phone && already)
      wrong.phone = `${already.name} is already in the pool with this number`;
    setErrors(wrong);
    if (Object.keys(wrong).length) return;

    const onStaff = staff.find((s) => phoneKey(s.phone) === key);
    if (!form.id && onStaff) {
      const yes = await showConfirm({
        title: `${onStaff.name} is already on your staff`,
        message: "They have this mobile number. Add them to the pool as well?",
        type: "warning",
        confirmLabel: "Add anyway",
      });
      if (!yes) return;
    }

    const person = {
      ...form,
      name: form.name.trim(),
      phone: form.phone.trim(),
      area: form.area.trim(),
      town: form.town.trim(),
      notes: form.notes.trim(),
      ...(form.role === "pa" && { vehicleType: "", licence: "" }),
    };
    setSaving(true);
    const ok = form.id
      ? await change(form.id, person, "details updated")
      : await (() => {
          const id = uid();
          return setStaffPool(
            [
              ...staffPool,
              {
                ...person,
                id,
                status: "available",
                source: "office",
                contacts: [],
                createdAt: Date.now(),
              },
            ],
            {
              action: "create",
              id,
              label: "Staff pool: person added",
            },
          );
        })();
    setSaving(false);
    if (!ok) return; // message shown; the form stays open
    toast.success(
      form.id ? `${person.name} updated.` : `${person.name} added to the pool.`,
    );
    setForm(null);
  };

  const remove = async (p) => {
    const yes = await showConfirm({
      title: `Delete ${p.name} from the pool?`,
      message: "Their details and contact notes will be permanently deleted.",
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const ok = await setStaffPool(
      staffPool.filter((x) => x.id !== p.id),
      { action: "delete", id: p.id, label: "Staff pool: person deleted" },
    );
    if (!ok) return;
    setForm(null);
    toast.success(`${p.name} deleted.`);
  };

  const accept = async (p) => {
    if (await change(p.id, { status: "available" }, "person accepted"))
      toast.success(`${p.name} is now in the pool.`);
  };

  const settleNew = async (p, use) => {
    const changes = use
      ? { ...p.newDetails, newDetails: null }
      : { newDetails: null };
    const label = use ? "details updated from the link" : "new details ignored";
    if (await change(p.id, changes, label))
      toast.success(use ? `${changes.name} updated.` : "New details ignored.");
  };

  // Calling or messaging opens the note box too, ready for what they say
  const contact = (p, how) =>
    setTalk({
      id: p.id,
      how,
      text: "",
      status: p.status === "not_now" ? "not_now" : "available",
    });

  const saveTalk = async () => {
    if (saving) return;
    const text = talk.text.trim();
    if (talk.how === "note" && !text) {
      toast.error("Write the note first.");
      return;
    }
    const p = staffPool.find((x) => x.id === talk.id);
    if (!p) return setTalk(null);
    const at = new Date().toISOString();
    setSaving(true);
    const ok = await change(
      p.id,
      {
        status: talk.status,
        lastContactAt: at,
        contacts: [...p.contacts, { id: uid(), at, how: talk.how, text }],
      },
      "contact noted",
    );
    setSaving(false);
    if (!ok) return;
    toast.success("Saved.");
    setTalk(null);
  };

  const keep = async (p) => {
    const ok = await change(
      p.id,
      { lastContactAt: new Date().toISOString() },
      "details kept for another year",
    );
    if (ok) toast.success(`${p.name} kept.`);
  };

  // ── One person ────────────────────────────────────────────────────────────
  const card = (p) => {
    const isNew = p.status === "new";
    const last = p.contacts[p.contacts.length - 1];
    const changed = differences(p);
    const old = !isNew && Date.now() - lastTouch(p) > YEAR;
    const facts = [
      p.role === "pa"
        ? "Passenger assistant"
        : p.vehicleType || "No vehicle yet",
      drives(p) && licenceText(p.licence),
    ].filter(Boolean);
    return (
      <li key={p.id} className="card p-4 flex flex-col gap-3">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {p.name}
              {isNew && <span className="chip-blue ml-2">New</span>}
              {p.role === "driver_pa" && (
                <span className="chip-gray ml-2">Driver and PA</span>
              )}
            </p>
            <button
              type="button"
              className="btn-ghost -mt-1 -mr-2 flex-shrink-0"
              aria-label={`Edit ${p.name}`}
              onClick={() => openForm(p)}
            >
              Edit
            </button>
          </div>
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {facts.join(" · ")}
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            📍 {placeText(p) || "Area not known"}
          </p>
          {p.notes && (
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1.5 whitespace-pre-line break-words">
              {p.notes}
            </p>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1.5 break-words">
            {last
              ? `${HOW[last.how]} ${day(last.at)}${last.text ? `: "${last.text}"` : ""}`
              : isNew
                ? `Sent ${day(p.linkSentAt || p.createdAt)}`
                : "Not contacted yet"}
          </p>
        </div>

        {p.newDetails && (
          <div className="alert-info !p-3 text-sm">
            <p className="font-medium text-blue-900 dark:text-blue-200">
              They sent the form again on {day(p.linkSentAt)}
            </p>
            {changed.length === 0 ? (
              <p className="text-gray-700 dark:text-gray-300">
                Nothing has changed.
              </p>
            ) : (
              <dl className="mt-1 text-gray-700 dark:text-gray-300">
                {changed.map(([what, was, now]) => (
                  <div key={what} className="break-words">
                    <dt className="inline font-medium">{what}: </dt>
                    <dd className="inline">
                      {was || "empty"} → {now || "empty"}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex flex-wrap gap-2 mt-2">
              {changed.length > 0 && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => settleNew(p, true)}
                >
                  Use new details
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => settleNew(p, false)}
              >
                {changed.length ? "Ignore" : "OK"}
              </button>
            </div>
          </div>
        )}

        {old && (
          <div className="alert-warn !p-3 text-sm text-amber-900 dark:text-amber-200">
            <p>No contact for over a year. Do you still need their details?</p>
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => keep(p)}
              >
                Keep
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => remove(p)}
              >
                Delete
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 mt-auto">
          {isNew && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => accept(p)}
            >
              Accept
            </button>
          )}
          <a
            className="btn-secondary"
            href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}
            aria-label={`Call ${p.name}`}
            onClick={() => contact(p, "call")}
          >
            📞 Call
          </a>
          {waNumber(p.phone) && (
            <a
              className="btn-secondary"
              href={`https://wa.me/${waNumber(p.phone)}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`WhatsApp ${p.name}`}
              onClick={() => contact(p, "whatsapp")}
            >
              💬 WhatsApp
            </a>
          )}
          {isNew ? (
            <button
              type="button"
              className="btn-delete"
              onClick={() => remove(p)}
            >
              Delete
            </button>
          ) : (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => contact(p, "note")}
            >
              + Note
            </button>
          )}
        </div>
      </li>
    );
  };

  const grid = "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4";
  const talkTo = talk && staffPool.find((p) => p.id === talk.id);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Staff pool"
        subtitle={
          active
            ? `${active} ${active === 1 ? "person" : "people"} who could work for you`
            : "People who could work for you"
        }
        actions={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setSharing(true)}
            >
              🔗 Share link
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => openForm()}
            >
              + Add to pool
            </button>
          </>
        }
      />

      {(active > 0 || staff.length > 0) && (
        <div className="toolbar !gap-2">
          <input
            type="search"
            className="input sm:!w-64"
            aria-label="Search the staff pool"
            placeholder="Name, area, licence, phone…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Filter
              on={role === "driver"}
              count={counts.drivers}
              onClick={() => setRole("driver")}
            >
              Drivers
            </Filter>
            <Filter
              on={role === "pa"}
              count={counts.pas}
              onClick={() => setRole("pa")}
            >
              PAs
            </Filter>
            {(counts.notNow > 0 || notNow) && (
              <Filter
                on={notNow}
                count={counts.notNow}
                onClick={() => setNotNow(!notNow)}
              >
                Not now
              </Filter>
            )}
          </div>
          {role === "driver" && (
            <div
              role="group"
              aria-label="Vehicle"
              className="w-full flex flex-wrap gap-2"
            >
              {typesShown.map((t) => (
                <Filter
                  key={t}
                  on={vehicle === t}
                  count={counts.byVehicle[t] || 0}
                  onClick={() => setVehicle(vehicle === t ? "" : t)}
                >
                  {t}
                </Filter>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="page-body">
        {active === 0 ? (
          <EmptyState
            icon="👋"
            title="Nobody in the pool yet"
            description="Add anyone who asks you for work, or share the link so they add themselves."
            action={
              <button
                type="button"
                className="btn-primary"
                onClick={() => openForm()}
              >
                Add the first person
              </button>
            }
          />
        ) : (
          <>
            {newOnes.length > 0 && (
              <section aria-label="New people" className="space-y-2">
                <h2 className="section-title">
                  New, waiting for you ({newOnes.length})
                </h2>
                <ul className={grid}>{newOnes.map(card)}</ul>
              </section>
            )}
            <section aria-label="In the pool" className="space-y-2">
              {newOnes.length > 0 && (
                <h2 className="section-title">In the pool ({list.length})</h2>
              )}
              {list.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
                    Nobody matches.
                  </p>
                  {(search || vehicle || notNow) && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setSearch("");
                        setVehicle("");
                        setNotNow(false);
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              ) : (
                <ul className={grid}>{list.map(card)}</ul>
              )}
            </section>
          </>
        )}
        <OwnStaff
          role={role}
          vehicle={role === "pa" ? "" : vehicle}
          search={search}
        />
      </div>

      {sharing && (
        <SharePoolLink
          company={settings?.companyName}
          off={!!settings?.poolLinkOff}
          onClose={() => setSharing(false)}
        />
      )}

      {form && (
        <Modal
          title={form.id ? `Edit ${form.name || "person"}` : "Add to pool"}
          onClose={() => setForm(null)}
        >
          <PoolFields
            form={form}
            onChange={editForm}
            errors={errors}
            vehicleTypes={vehicleTypes}
            councils={councils}
          />
          <ModalFooter>
            {form.id && (
              <button
                type="button"
                className="btn-danger sm:mr-auto"
                onClick={() => remove(form)}
              >
                Delete
              </button>
            )}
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
              disabled={saving}
              onClick={save}
            >
              {saving ? "Saving…" : form.id ? "Save" : "Add to pool"}
            </button>
          </ModalFooter>
        </Modal>
      )}

      {talkTo && (
        <Modal
          title={
            talk.how === "note"
              ? `Note about ${talkTo.name}`
              : `${talk.how === "call" ? "Calling" : "Messaging"} ${talkTo.name}`
          }
          onClose={() => setTalk(null)}
        >
          <div className="space-y-4">
            {talk.how === "call" && (
              <p className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                {talkTo.phone}
              </p>
            )}
            <div className="space-y-1">
              <label className="label" htmlFor="pool-talk">
                {talk.how === "note" ? "Note" : "What did they say? (optional)"}
              </label>
              <textarea
                id="pool-talk"
                className="input"
                rows={3}
                maxLength={500}
                placeholder="e.g. free from January, mornings only"
                value={talk.text}
                onChange={(e) =>
                  setTalk((t) => ({ ...t, text: e.target.value }))
                }
              />
            </div>
            <Choices
              label="Are they available?"
              options={STATUSES}
              value={talk.status}
              onChange={(status) => setTalk((t) => ({ ...t, status }))}
            />
            {talkTo.contacts.length > 0 && (
              <div>
                <p className="label mb-1">Before</p>
                <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
                  {[...talkTo.contacts].reverse().map((c) => (
                    <li key={c.id} className="break-words">
                      <span className="text-gray-400 dark:text-gray-500">
                        {day(c.at)}, {HOW[c.how].toLowerCase()}
                      </span>{" "}
                      {c.text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <ModalFooter>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setTalk(null)}
            >
              {talk.how === "note" ? "Cancel" : "Don't save"}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={saving}
              onClick={saveTalk}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
