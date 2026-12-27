import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import Modal, { ModalFooter } from "./Modal";
import { cleanNum } from "../lib/utils";
import { findPostcode, placeText, tidyPostcode } from "../lib/pool";
import {
  runTimesDone,
  runTimesFromChildren,
  runTimesProblem,
  runTimesText,
  tidyRunTimes,
} from "../lib/runTimes";
import { clashText, clashesOf } from "../lib/joinRoutes";

const sortNum = (a, b) =>
  cleanNum(a.number).localeCompare(cleanNum(b.number), "en", {
    numeric: true,
  });

function Postcode({ label, hint, value, onChange }) {
  const id = useId();
  const [text, setText] = useState(value?.postcode || "");
  const [state, setState] = useState(""); // "" | looking | none | down
  const asked = useRef("");

  const look = async (postcode) => {
    asked.current = postcode;
    setState("looking");
    try {
      const found = await findPostcode(postcode);
      if (asked.current !== postcode) return; // they've typed on since
      setState(found ? "" : "none");
      onChange(found);
    } catch {
      if (asked.current !== postcode) return;
      setState("down");
      onChange({ postcode }); // kept, and looked up next time
    }
  };

  // Came from a child's address, or the lookup was down last time
  useEffect(() => {
    if (value?.postcode && value.lat == null) look(value.postcode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const type = (t) => {
    setText(t);
    const postcode = tidyPostcode(t);
    if (postcode && postcode === value?.postcode && value.lat != null) return;
    asked.current = "";
    setState("");
    if (value) onChange(null);
    if (postcode) look(postcode);
  };

  return (
    <div className="space-y-1">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        value={text}
        maxLength={8}
        autoComplete="off"
        autoCapitalize="characters"
        placeholder="e.g. RH11 0NN"
        onChange={(e) => type(e.target.value)}
      />
      <p
        aria-live="polite"
        className={`text-xs ${
          state === "none"
            ? "text-red-600 dark:text-red-400"
            : state === "down"
              ? "text-amber-600 dark:text-amber-400"
              : "text-gray-500 dark:text-gray-400"
        }`}
      >
        {state === "looking"
          ? "Finding it…"
          : state === "none"
            ? "We can't find that postcode."
            : state === "down"
              ? "The lookup isn't working. Open this again later to finish it."
              : value?.lat != null
                ? `📍 ${placeText(value)}`
                : hint}
      </p>
    </div>
  );
}

/** The boxes for one route: here, and in the route form */
export function RunTimesFields({ value, onChange }) {
  const v = value || {};
  // Two postcode lookups can finish together, so always add to the latest
  const latest = useRef(v);
  latest.current = v;
  const set = (changes) => {
    latest.current = { ...latest.current, ...changes };
    onChange(latest.current);
  };
  const time = (key, label) => (
    <label className="space-y-1 block min-w-0">
      <span className="label">{label}</span>
      <input
        type="time"
        className="input"
        value={v[key] || ""}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </label>
  );
  const problem = runTimesProblem(v);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {time("amStart", "AM first pick-up")}
        {time("amEnd", "AM at school")}
        {time("pmStart", "PM leave school")}
        {time("pmEnd", "PM last drop-off")}
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {problem}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Postcode
          label="First pick-up postcode"
          hint="Also where the afternoon run finishes"
          value={v.from}
          onChange={(from) => set({ from })}
        />
        <Postcode
          label="School postcode"
          hint="The last school, if there's more than one"
          value={v.school}
          onChange={(school) => set({ school })}
        />
      </div>
    </div>
  );
}

/** Every route's run times on one screen */
export default function RunTimes({ onClose }) {
  const { routes, setRoutes, staff = [], pupils = [] } = useApp();
  const [drafts, setDrafts] = useState({}); // route id → run times changed here
  const [fromChildren, setFromChildren] = useState([]); // filled in for them
  const [saving, setSaving] = useState(false);

  // Missing ones first, in the order they were in when this opened
  const [order] = useState(() => {
    const today = new Date().toLocaleDateString("en-CA");
    return routes
      .filter((r) => r.active && !(r.lastRunDay && r.lastRunDay < today))
      .sort(
        (a, b) =>
          !!runTimesDone(a.runTimes) - !!runTimesDone(b.runTimes) ||
          sortNum(a, b),
      )
      .map((r) => r.id);
  });
  const list = useMemo(
    () => order.map((id) => routes.find((r) => r.id === id)).filter(Boolean),
    [order, routes],
  );
  const [open, setOpen] = useState(null);

  const timesOf = (r) => (r.id in drafts ? drafts[r.id] : r.runTimes);
  const done = list.filter((r) => runTimesDone(tidyRunTimes(timesOf(r))));
  const changed = list.filter(
    (r) =>
      r.id in drafts &&
      JSON.stringify(tidyRunTimes(drafts[r.id])) !==
        JSON.stringify(tidyRunTimes(r.runTimes)),
  );

  // Two routes one person can't do both of: a real clash, or a wrong time
  const clashes = useMemo(() => {
    const today = new Date().toLocaleDateString("en-CA");
    const now = routes.map((r) =>
      r.id in drafts ? { ...r, runTimes: tidyRunTimes(drafts[r.id]) } : r,
    );
    return Object.fromEntries(now.map((r) => [r.id, clashesOf(r, now, today)]));
  }, [routes, drafts]);

  const toggle = (r) => {
    if (open === r.id) return setOpen(null);
    if (!timesOf(r)) {
      const start = runTimesFromChildren(
        pupils.filter((c) => c.routeId === r.id),
      );
      if (start) {
        setDrafts((d) => ({ ...d, [r.id]: start }));
        setFromChildren((l) => [...l, r.id]);
      }
    }
    setOpen(r.id);
  };

  const save = async () => {
    if (saving) return;
    const wrong = changed.find((r) => runTimesProblem(drafts[r.id]));
    if (wrong) {
      setOpen(wrong.id);
      toast.error(
        `Route ${cleanNum(wrong.number)}: ${runTimesProblem(drafts[wrong.id])}`,
      );
      return;
    }
    const ids = new Set(changed.map((r) => r.id));
    setSaving(true);
    const ok = await setRoutes(
      routes.map((r) =>
        ids.has(r.id) ? { ...r, runTimes: tidyRunTimes(drafts[r.id]) } : r,
      ),
    );
    setSaving(false);
    if (!ok) return; // message shown; everything typed stays
    toast.success(
      `Run times saved for ${ids.size} route${ids.size === 1 ? "" : "s"}.`,
    );
    onClose();
  };

  return (
    <Modal title="Run times" onClose={onClose} size="lg">
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
        Used to see which routes one person can do together.{" "}
        <span className="font-medium text-gray-700 dark:text-gray-300">
          {done.length} of {list.length} done.
        </span>
      </p>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700 border-y border-gray-100 dark:border-gray-700">
        {list.map((r) => {
          const times = timesOf(r);
          const text = runTimesText(times);
          const isOpen = open === r.id;
          const isDone = done.includes(r);
          return (
            <li key={r.id}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggle(r)}
                className="w-full min-h-11 py-2.5 flex items-center justify-between gap-3 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                    Route {cleanNum(r.number)}
                  </span>
                  <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                    {text || r.school || r.name}
                  </span>
                </span>
                <span className="flex items-center gap-2 flex-shrink-0">
                  {clashes[r.id]?.length > 0 ? (
                    <span className="chip-red">Clash</span>
                  ) : (
                    <span className={isDone ? "chip-green" : "chip-amber"}>
                      {isDone ? "Done" : text ? "Not finished" : "No times yet"}
                    </span>
                  )}
                  <span aria-hidden="true" className="text-gray-400">
                    {isOpen ? "▴" : "▾"}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="pb-4 space-y-3">
                  {clashes[r.id]?.length > 0 && (
                    <p className="alert-warn !p-3 text-sm text-amber-900 dark:text-amber-200">
                      {clashes[r.id].map((c) => clashText(c, staff)).join(" ")}{" "}
                      Check the times are right.
                    </p>
                  )}
                  {fromChildren.includes(r.id) && (
                    <p className="alert-info !p-3 text-sm text-blue-900 dark:text-blue-200">
                      Started from the children's details on this route. Check
                      it and fill in the rest.
                    </p>
                  )}
                  <RunTimesFields
                    value={times}
                    onChange={(t) => setDrafts((d) => ({ ...d, [r.id]: t }))}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ModalFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={saving || !changed.length}
          onClick={save}
        >
          {saving
            ? "Saving…"
            : changed.length
              ? `Save ${changed.length} route${changed.length === 1 ? "" : "s"}`
              : "Save"}
        </button>
      </ModalFooter>
    </Modal>
  );
}
