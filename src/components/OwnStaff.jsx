import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { DEFAULT_SETTINGS, useApp } from "../context/AppContext";
import Modal, { ModalFooter } from "./Modal";
import { Choices } from "./PoolFields";
import { waNumber } from "../lib/shareFile";
import { licenceText } from "../lib/pool";

// Your own staff underneath the staff pool, found with the same filters: who
// has the vehicle, and which routes they're already on.
//
//   role    — "driver" or "pa"
//   vehicle — a vehicle type, or "" for any
//   search  — words to look for

/** Today as 2026-12-26, in local time */
const todayISO = () => new Date().toLocaleDateString("en-CA");
const isActive = (s) => s.status === "active" || !s.status;
const vehicleText = (l) =>
  [
    [l.vehicleMake, l.vehicleModel].filter(Boolean).join(" "),
    l.vehicleRegistration,
    licenceText(l.authority),
  ]
    .filter(Boolean)
    .join(" · ");

/** Routes someone is the regular on: [{ id, text, whole }] */
function routesOf(id, role, routes, today) {
  const [am, pm] =
    role === "pa"
      ? ["primaryPAId", "pmPaId"]
      : ["primaryDriverId", "pmDriverId"];
  return routes
    .filter(
      (r) =>
        r.active && !r.suspended && !(r.lastRunDay && r.lastRunDay < today),
    )
    .flatMap((r) => {
      const onAm = r[am] === id;
      const onPm = r.splitStaff && r[pm] ? r[pm] === id : onAm;
      if (!onAm && !onPm) return [];
      const half = onAm && onPm ? "" : onAm ? " AM only" : " PM only";
      const from =
        r.firstRunDay > today
          ? ` from ${new Date(r.firstRunDay).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
          : "";
      return [{ id: r.id, text: `${r.number}${half}${from}`, whole: !half }];
    });
}

function SetTypes({ people, types, onClose }) {
  const { staffLicences, setStaffLicences } = useApp();
  const [picked, setPicked] = useState({}); // licence id → type
  const [saving, setSaving] = useState(false);
  const count = Object.values(picked).filter(Boolean).length;

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const ok = await setStaffLicences(
      staffLicences.map((l) =>
        picked[l.id] ? { ...l, vehicleType: picked[l.id] } : l,
      ),
    );
    setSaving(false);
    if (!ok) return; // message shown; the form stays open
    toast.success(`${count} vehicle${count === 1 ? "" : "s"} updated.`);
    onClose();
  };

  return (
    <Modal title="Set vehicle types" onClose={onClose} size="lg">
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {people.map(({ person, licence }) => (
          <li key={licence.id} className="py-3 first:pt-0">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {person.name}
            </p>
            <Choices
              label={vehicleText(licence) || "Vehicle"}
              options={types.map((t) => ({ value: t, label: t }))}
              value={picked[licence.id] || ""}
              onChange={(t) =>
                setPicked((p) => ({
                  ...p,
                  [licence.id]: p[licence.id] === t ? "" : t,
                }))
              }
            />
          </li>
        ))}
      </ul>
      <ModalFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={saving || !count}
          onClick={save}
        >
          {saving ? "Saving…" : count ? `Save ${count}` : "Save"}
        </button>
      </ModalFooter>
    </Modal>
  );
}

export default function OwnStaff({ role, vehicle, search }) {
  const { staff = [], staffLicences = [], routes = [], settings } = useApp();
  const [showAll, setShowAll] = useState(false);
  const [setting, setSetting] = useState(null); // vehicles to give a type
  const types = settings?.vehicleTypes || DEFAULT_SETTINGS.vehicleTypes;

  const { mine, matching, noType, noRecord } = useMemo(() => {
    const today = todayISO();
    const other = role === "pa" ? "driver" : "pa";
    const mine = staff
      .filter((s) => isActive(s) && s.type !== other)
      .map((s) => ({
        ...s,
        vehicles:
          role === "pa" ? [] : staffLicences.filter((l) => l.staffId === s.id),
        on: routesOf(s.id, role, routes, today),
      }));
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matching = mine
      .filter((s) => {
        if (vehicle && !s.vehicles.some((l) => l.vehicleType === vehicle))
          return false;
        const text = [
          s.name,
          s.phone,
          s.address,
          ...s.vehicles.flatMap((l) => [l.vehicleType, vehicleText(l)]),
        ]
          .join(" ")
          .toLowerCase();
        return words.every((w) => text.includes(w));
      })
      // Free people first, then those with half a day free
      .sort(
        (a, b) =>
          a.on.filter((r) => r.whole).length -
            b.on.filter((r) => r.whole).length ||
          a.on.length - b.on.length ||
          a.name.localeCompare(b.name),
      );
    return {
      mine,
      matching,
      noType: mine.flatMap((person) =>
        person.vehicles
          .filter((l) => !l.vehicleType)
          .map((licence) => ({ person, licence })),
      ),
      noRecord: role === "pa" ? [] : mine.filter((s) => !s.vehicles.length),
    };
  }, [staff, staffLicences, routes, role, vehicle, search]);

  if (!mine.length) return null;
  const filtering = !!(vehicle || search.trim());
  const open = filtering || showAll;
  const who = role === "pa" ? "PAs" : "drivers";

  return (
    <section aria-label="Your own staff" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">
          Your own {who}
          {vehicle ? ` with ${vehicle}` : ""} (
          {filtering ? matching.length : mine.length})
        </h2>
        {!filtering && (
          <button
            type="button"
            className="btn-ghost"
            aria-expanded={showAll}
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? "Hide" : "Show"}
          </button>
        )}
      </div>

      {(noType.length > 0 || noRecord.length > 0) && (
        <div className="alert-warn !p-3 flex flex-wrap items-center justify-between gap-2 text-sm text-amber-900 dark:text-amber-200">
          <p>
            {noType.length > 0 &&
              `${noType.length} vehicle${noType.length === 1 ? " has" : "s have"} no type yet, so ${noType.length === 1 ? "it doesn't" : "they don't"} show in a vehicle search. `}
            {noRecord.length > 0 && (
              <>
                No vehicle recorded in{" "}
                <Link to="/compliance" className="underline font-medium">
                  Compliance
                </Link>{" "}
                for{" "}
                {noRecord.length > 4
                  ? `${noRecord.length} drivers`
                  : noRecord.map((s) => s.name).join(", ")}
                .
              </>
            )}
          </p>
          {noType.length > 0 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setSetting(noType)}
            >
              Set vehicle types
            </button>
          )}
        </div>
      )}

      {open &&
        (matching.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            None of your own {who} match.
          </p>
        ) : (
          <ul className="card divide-y divide-gray-100 dark:divide-gray-700">
            {matching.map((s) => {
              const number = waNumber(s.phone);
              const shown = vehicle
                ? s.vehicles.filter((l) => l.vehicleType === vehicle)
                : s.vehicles;
              return (
                <li
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {s.name}
                    </p>
                    {shown.map((l) => (
                      <p
                        key={l.id}
                        className="text-sm text-gray-600 dark:text-gray-300"
                      >
                        {[l.vehicleType, vehicleText(l)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ))}
                    <p className="mt-1">
                      {s.on.length ? (
                        <span className="chip-amber">
                          On {s.on.map((r) => r.text).join(", ")}
                        </span>
                      ) : (
                        <span className="chip-green">Not on a route</span>
                      )}
                    </p>
                  </div>
                  {number && (
                    <div className="flex gap-2 flex-shrink-0">
                      <a
                        className="btn-secondary"
                        href={`tel:+${number}`}
                        aria-label={`Call ${s.name}`}
                      >
                        📞 Call
                      </a>
                      <a
                        className="btn-secondary"
                        href={`https://wa.me/${number}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`WhatsApp ${s.name}`}
                      >
                        💬 WhatsApp
                      </a>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ))}

      {setting && (
        <SetTypes
          people={setting}
          types={types}
          onClose={() => setSetting(null)}
        />
      )}
    </section>
  );
}
