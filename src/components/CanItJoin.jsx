import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { DEFAULT_SETTINGS, useApp } from "../context/AppContext";
import Modal, { ModalFooter } from "./Modal";
import { Choices } from "./PoolFields";
import { RunTimesFields } from "./RunTimes";
import { cleanNum } from "../lib/utils";
import { waNumber } from "../lib/shareFile";
import { licenceText, placeText } from "../lib/pool";
import { runTimesProblem, runTimesText } from "../lib/runTimes";
import {
  isOn,
  isRunning,
  journey,
  mapsLink,
  milesBetween,
  milesText,
  whoCanJoin,
} from "../lib/joinRoutes";

// A new route: which of our routes can it join, so one driver (or PA) does
// both? When none fit, who in the staff pool lives closest.

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const todayISO = () => new Date().toLocaleDateString("en-CA");
const LEG = { am: "AM", pm: "PM" };
const CHIP = {
  fits: ["chip-green", "Fits"],
  tight: ["chip-amber", "Tight, check the drive"],
  free: ["chip-green", "Free"],
  no: ["chip-gray", "Can't"],
  unknown: ["chip-amber", "Times missing"],
};
const names = (list) => list.map((r) => cleanNum(r.number)).join(", ");

function Half({ leg, fit }) {
  const [chip, word] = CHIP[fit.status];
  return (
    <div className="text-sm text-gray-600 dark:text-gray-300">
      <p className="flex items-center gap-2">
        <span className="font-semibold text-gray-900 dark:text-gray-100">
          {LEG[leg]}
        </span>
        <span className={chip}>{word}</span>
      </p>
      {fit.status === "free" && <p>Nothing else then.</p>}
      {fit.clash && (
        <p>On Route {cleanNum(fit.clash.number)} at the same time.</p>
      )}
      {fit.next.map((n) => (
        <p key={n.order}>
          {n.order === "before"
            ? `Clears ${cleanNum(n.route.number)} at ${n.at}${n.a ? ` in ${placeText(n.a)}` : ""}.`
            : `Then ${cleanNum(n.route.number)} starts at ${n.at}${n.b ? ` in ${placeText(n.b)}` : ""}.`}{" "}
          {n.drive != null && (
            <>
              {milesText(n.miles)[0].toUpperCase() +
                milesText(n.miles).slice(1)}
              , roughly {n.drive} min drive, with {n.free} min to do it.{" "}
              <a
                className="text-blue-600 dark:text-blue-400 underline whitespace-nowrap"
                href={mapsLink(n.a, n.b)}
                target="_blank"
                rel="noreferrer"
              >
                Check on map
              </a>
            </>
          )}
        </p>
      ))}
      {fit.missing.length > 0 && (
        <p>Enter the run times for {names(fit.missing)} to know.</p>
      )}
    </div>
  );
}

function Contact({ person }) {
  const number = waNumber(person.phone);
  if (!number) return null;
  return (
    <div className="flex gap-2 flex-shrink-0">
      <a
        className="btn-secondary"
        href={`tel:+${number}`}
        aria-label={`Call ${person.name}`}
      >
        📞 Call
      </a>
      <a
        className="btn-secondary"
        href={`https://wa.me/${number}`}
        target="_blank"
        rel="noreferrer"
        aria-label={`WhatsApp ${person.name}`}
      >
        💬 WhatsApp
      </a>
    </div>
  );
}

function Group({ title, children }) {
  return (
    <section className="space-y-2">
      <h3 className="section-title">{title}</h3>
      <ul className="border border-gray-200 dark:border-gray-700 rounded-xl divide-y divide-gray-100 dark:divide-gray-700">
        {children}
      </ul>
    </section>
  );
}

export default function CanItJoin({ onClose }) {
  const {
    routes = [],
    staff = [],
    staffLicences = [],
    staffPool = [],
    settings,
  } = useApp();
  const [routeId, setRouteId] = useState("");
  const [times, setTimes] = useState(null);
  const [days, setDays] = useState([1, 2, 3, 4, 5]);
  const [role, setRole] = useState("driver");
  const [vehicle, setVehicle] = useState("");
  const types = settings?.vehicleTypes || DEFAULT_SETTINGS.vehicleTypes;

  const today = todayISO();
  const running = useMemo(
    () =>
      routes
        .filter((r) => isRunning(r, today))
        .sort((a, b) =>
          cleanNum(a.number).localeCompare(cleanNum(b.number), "en", {
            numeric: true,
          }),
        ),
    [routes, today],
  );

  const pick = (id) => {
    const r = running.find((x) => x.id === id);
    setRouteId(id);
    setTimes(r?.runTimes || null);
    setDays(r?.operationalDays || [1, 2, 3, 4, 5]);
  };

  const legs = ["am", "pm"].filter((l) => journey(times, l));
  const problem = runTimesProblem(times);
  // The afternoon finishes at the first pick-up, so both places are needed
  const ready =
    legs.length > 0 &&
    !problem &&
    days.length > 0 &&
    times.from?.lat != null &&
    times.school?.lat != null;

  const found = useMemo(() => {
    if (!ready) return null;
    const others = routes.filter((r) => r.id !== routeId);
    const active = staff.filter((s) => s.status === "active" || !s.status);
    const typesOf = (id) =>
      staffLicences.filter((l) => l.staffId === id).map((l) => l.vehicleType);
    const ask = (who, people) =>
      whoCanJoin({ times, days, role: who, people, routes: others, today });
    const drivers = active.filter((s) => s.type !== "pa");
    const right = drivers.filter(
      (s) => !vehicle || typesOf(s.id).some((t) => t === vehicle),
    );
    const pas = ask(
      "pa",
      active.filter((s) => s.type !== "driver"),
    );
    const main = role === "pa" ? pas : ask("driver", right);
    // A driver's own PA who can come along too
    const crew = (person) => [
      ...new Set(
        pas.both
          .filter(({ person: pa }) =>
            others.some(
              (r) =>
                isRunning(r, today) &&
                legs.every(
                  (l) =>
                    isOn(r, person.id, "driver", l) && isOn(r, pa.id, "pa", l),
                ),
            ),
          )
          .map(({ person: pa }) => pa.name),
      ),
    ];
    const pool = staffPool
      .filter(
        (p) =>
          ["available", "new"].includes(p.status) &&
          (role === "pa" ? p.role !== "driver" : p.role !== "pa") &&
          (role === "pa" || !vehicle || p.vehicleType === vehicle),
      )
      .map((p) => ({ ...p, miles: milesBetween(p, times.from) }))
      .sort((a, b) => (a.miles ?? 999) - (b.miles ?? 999));
    return {
      ...main,
      crew,
      pool,
      // Vehicle type not entered yet, so they'd be missed without a word
      noType:
        role === "driver" && vehicle
          ? drivers.filter((s) => !typesOf(s.id).some(Boolean))
          : [],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    times,
    days,
    role,
    vehicle,
    routes,
    routeId,
    staff,
    staffLicences,
    staffPool,
    today,
  ]);

  const who = role === "pa" ? "PAs" : "drivers";
  const joined = (list) =>
    list.map((r) => (
      <li key={r.person.id} className="p-3 sm:p-4 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {r.person.name}
            </p>
            {role === "driver" && found.crew(r.person).length > 0 && (
              <p className="text-sm text-green-700 dark:text-green-400">
                Their PA can do it too: {found.crew(r.person).join(", ")}
              </p>
            )}
          </div>
          <Contact person={r.person} />
        </div>
        {r.legs.map((l) => (
          <Half key={l} leg={l} fit={r[l]} />
        ))}
      </li>
    ));

  return (
    <Modal title="Can it join a route we have?" onClose={onClose} size="lg">
      <div className="space-y-5">
        <label className="block space-y-1">
          <span className="label">New route</span>
          <select
            className="input"
            value={routeId}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Not added yet: type it in below</option>
            {running.map((r) => (
              <option key={r.id} value={r.id}>
                {cleanNum(r.number)}{" "}
                {r.runTimes ? runTimesText(r.runTimes) : ""}
              </option>
            ))}
          </select>
        </label>

        {/* key: a different route starts the postcode boxes afresh */}
        <RunTimesFields key={routeId} value={times} onChange={setTimes} />

        <div role="group" aria-label="Days it runs" className="space-y-1">
          <p className="label">Days it runs</p>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const n = (i + 1) % 7; // Sunday is 0
              const on = days.includes(n);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setDays(on ? days.filter((x) => x !== n) : [...days, n])
                  }
                  className={`px-3 py-1.5 min-h-11 sm:min-h-0 rounded-lg border text-sm ${
                    on
                      ? "bg-blue-50 border-blue-500 text-blue-700 font-medium dark:bg-blue-900/30 dark:text-blue-300"
                      : "border-gray-200 text-gray-500 dark:border-gray-600 dark:text-gray-400"
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Choices
            label="Looking for"
            options={[
              { value: "driver", label: "Driver" },
              { value: "pa", label: "PA" },
            ]}
            value={role}
            onChange={setRole}
          />
          {role === "driver" && (
            <label className="block space-y-1">
              <span className="label">Vehicle needed</span>
              <select
                className="input"
                value={vehicle}
                onChange={(e) => setVehicle(e.target.value)}
              >
                <option value="">Any</option>
                {types.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        {!found ? (
          <p className="alert-info !p-3 text-sm text-blue-900 dark:text-blue-200">
            Fill in the times and both postcodes to see who can do it.
          </p>
        ) : (
          <div className="space-y-5" aria-live="polite">
            {found.both.length > 0 ? (
              <Group title={`Can join (${found.both.length})`}>
                {joined(found.both)}
              </Group>
            ) : (
              <p className="alert-warn !p-3 text-sm text-amber-900 dark:text-amber-200">
                None of your {who} can do all of it with the route they have.
              </p>
            )}
            {found.half.length > 0 && (
              <Group title={`Only half of it (${found.half.length})`}>
                {joined(found.half)}
              </Group>
            )}
            {found.unknown.length > 0 && (
              <Group title={`Can't tell yet (${found.unknown.length})`}>
                {joined(found.unknown)}
              </Group>
            )}
            {found.free.length > 0 && (
              <Group
                title={`Your ${who} not on a route (${found.free.length})`}
              >
                {found.free.map(({ person }) => (
                  <li
                    key={person.id}
                    className="p-3 sm:px-4 flex flex-wrap items-center justify-between gap-2"
                  >
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {person.name}
                    </p>
                    <Contact person={person} />
                  </li>
                ))}
              </Group>
            )}
            {found.pool.length > 0 && (
              <Group title={`Staff pool, closest first (${found.pool.length})`}>
                {found.pool.slice(0, 5).map((p) => (
                  <li
                    key={p.id}
                    className="p-3 sm:px-4 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {p.name}
                      </p>
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        {[
                          role === "driver" && p.vehicleType,
                          role === "driver" && licenceText(p.licence),
                          placeText(p),
                          p.miles != null &&
                            `${milesText(p.miles)} from the first pick-up`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <Contact person={p} />
                  </li>
                ))}
              </Group>
            )}
            <div className="text-sm text-gray-500 dark:text-gray-400 space-y-1">
              {found.busy > 0 && (
                <p>
                  {found.busy} of your {who} can't do it: they're on another
                  run, or there isn't time to get there.
                </p>
              )}
              {found.noType.length > 0 && (
                <p>
                  Not checked, no vehicle type entered:{" "}
                  {found.noType.map((s) => s.name).join(", ")}.
                </p>
              )}
              <p>
                <Link
                  to="/staff-pool"
                  className="underline text-blue-600 dark:text-blue-400"
                >
                  Open the Staff pool
                </Link>
              </p>
            </div>
          </div>
        )}
      </div>
      <ModalFooter>
        <button type="button" className="btn-primary" onClick={onClose}>
          Close
        </button>
      </ModalFooter>
    </Modal>
  );
}
