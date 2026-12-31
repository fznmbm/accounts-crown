import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { cleanNum, uid } from "../lib/utils";
import {
  addHoliday,
  coversRoute,
  runningOn,
  weekdaysBetween,
} from "../lib/holidays";
import Modal, { FormField, FormGrid, ModalFooter } from "./Modal";
import { Choices } from "./PoolFields";

export const HOLIDAY_TYPES = [
  { value: "school_holiday", label: "School holiday" },
  { value: "inset_day", label: "INSET day" },
  { value: "bank_holiday", label: "Bank holiday" },
];

const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "14 Dec", or "14 to 18 Dec" */
export const daysText = (from, to = from) => {
  const f = (d, opts) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", opts);
  const full = { day: "numeric", month: "short" };
  if (from === to) return f(from, { weekday: "short", ...full });
  return `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : f(from, full)} to ${f(to, full)}`;
};
const listText = (dates) =>
  dates.length > 3
    ? `${daysText(dates[0], dates[dates.length - 1])}`
    : dates.map((d) => daysText(d)).join(", ");

/**
 * Add a holiday, or change one. `period` is the line being changed (see
 * holidayPeriods); `start` is { from, routeIds } for a new one.
 */
export default function HolidayForm({ period, start = {}, onClose, onSaved }) {
  const { holidays, setHolidays, routes } = useApp();
  const [form, setForm] = useState({
    from: period?.from || start.from || "",
    to: period?.to || start.from || "",
    type: period?.type || "school_holiday",
    label: period?.label || "",
    all: period ? !!period.allRoutes : !start.routeIds,
    routeIds: period?.routeIds || start.routeIds || [],
  });
  const [saving, setSaving] = useState(false);
  const set = (more) => setForm((p) => ({ ...p, ...more }));

  // Changing one: take it out, then add it again with the new details
  const rest = useMemo(() => {
    const ids = new Set((period?.items || []).map((h) => h.id));
    return holidays.filter((h) => !ids.has(h.id));
  }, [holidays, period]);

  const badDates = form.from && form.to && form.to < form.from;
  // The days in the line being changed can skip days that are off anyway
  const dates = useMemo(
    () =>
      form.from && form.to && !badDates
        ? weekdaysBetween(form.from, form.to).slice(0, 400)
        : [],
    [form.from, form.to, badDates],
  );
  const typeLabel = HOLIDAY_TYPES.find((t) => t.value === form.type).label;
  const label = form.label.trim() || typeLabel;

  // Routes that run at some point in these dates, and any already chosen
  const choices = routes
    .filter(
      (r) =>
        form.routeIds.includes(r.id) ||
        (dates.length ? dates.some((d) => runningOn([r], d).length) : r.active),
    )
    .sort((a, b) =>
      cleanNum(a.number).localeCompare(cleanNum(b.number), undefined, {
        numeric: true,
      }),
    );
  const notMarked = choices.filter((r) =>
    dates.some(
      (d) =>
        runningOn([r], d).length &&
        !rest.some((h) => h.date === d && coversRoute(h, r.id)),
    ),
  );
  const schools = [...new Set(choices.map((r) => r.school).filter(Boolean))]
    .sort()
    .map((s) => ({
      name: s,
      ids: choices.filter((r) => r.school === s).map((r) => r.id),
    }));

  const ready = dates.length > 0 && (form.all || form.routeIds.length > 0);
  const result = useMemo(
    () =>
      ready
        ? addHoliday(rest, routes, {
            dates,
            label,
            type: form.type,
            allRoutes: form.all,
            routeIds: form.routeIds,
          })
        : null,
    [ready, rest, routes, dates, label, form.type, form.all, form.routeIds],
  );
  const by = (r) =>
    (result?.days || []).filter((d) => d.result === r).map((d) => d.date);
  const added = by("added");
  const joined = by("joined");
  const skipped = by("skipped");
  const partly = (result?.days || []).filter(
    (d) => d.result !== "skipped" && d.already.length,
  );

  const pick = (ids) => {
    const all = ids.every((id) => form.routeIds.includes(id));
    set({
      routeIds: all
        ? form.routeIds.filter((id) => !ids.includes(id))
        : [...new Set([...form.routeIds, ...ids])],
    });
  };

  const save = async () => {
    if (saving) return;
    if (!form.from) return toast.error("Choose the first day off.");
    if (badDates || !form.to)
      return toast.error("The last day off is before the first day.");
    if (!dates.length)
      return toast.error("There are no weekdays in these dates.");
    if (!form.all && !form.routeIds.length)
      return toast.error("Choose at least one route.");
    if (!added.length && !joined.length)
      return toast.error("These routes are already off on all these days.");
    // Changed days keep their record, so nothing is deleted and made again
    const old = new Map((period?.items || []).map((h) => [h.date, h]));
    const kept = new Set(rest.map((h) => h.id));
    const list = result.list.map((h) => {
      const was = !kept.has(h.id) && old.get(h.date);
      return was
        ? { ...h, id: was.id, createdAt: was.createdAt }
        : kept.has(h.id)
          ? h
          : { ...h, id: uid() };
    });
    setSaving(true);
    const ok = await setHolidays(list);
    setSaving(false);
    if (!ok) return; // message shown; the form stays open
    onSaved(holidays, list);
    toast.success(
      period
        ? "Holiday changed."
        : `${count(added.length + joined.length, "day")} added.`,
    );
    onClose();
  };

  return (
    <Modal title={period ? "Change holiday" : "Add holiday"} onClose={onClose}>
      <div className="space-y-4">
        <FormGrid cols={2}>
          <FormField label="First day off">
            <input
              className="input"
              type="date"
              value={form.from}
              onChange={(e) => {
                const from = e.target.value;
                // One day, until a later last day is chosen
                set({
                  from,
                  to:
                    !form.to || form.to < from || form.to === form.from
                      ? from
                      : form.to,
                });
              }}
            />
          </FormField>
          <FormField label="Last day off">
            <input
              className="input"
              type="date"
              value={form.to}
              min={form.from || undefined}
              onChange={(e) => set({ to: e.target.value })}
            />
          </FormField>
        </FormGrid>

        <Choices
          label="Type"
          options={HOLIDAY_TYPES}
          value={form.type}
          onChange={(type) => set({ type })}
        />

        <FormField label="Name (optional)">
          <input
            className="input"
            value={form.label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder={
              form.type === "inset_day"
                ? "e.g. INSET, Farney Close"
                : "e.g. Christmas holidays"
            }
          />
        </FormField>

        <Choices
          label="Who is off?"
          options={[
            { value: true, label: "All routes" },
            { value: false, label: "Some routes" },
          ]}
          value={form.all}
          onChange={(all) => set({ all })}
        />

        {!form.all && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {notMarked.length > 0 && notMarked.length < choices.length && (
                <Chip
                  on={notMarked.every((r) => form.routeIds.includes(r.id))}
                  onClick={() => pick(notMarked.map((r) => r.id))}
                >
                  All not marked yet ({notMarked.length})
                </Chip>
              )}
              {schools
                .filter((s) => s.ids.length > 1)
                .map((s) => (
                  <Chip
                    key={s.name}
                    on={s.ids.every((id) => form.routeIds.includes(id))}
                    onClick={() => pick(s.ids)}
                  >
                    {s.name} ({s.ids.length})
                  </Chip>
                ))}
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600 divide-y divide-gray-100 dark:divide-gray-700">
              {choices.map((r) => (
                <label
                  key={r.id}
                  className="flex items-center gap-3 px-3 py-2.5 sm:py-2 cursor-pointer text-sm hover:bg-gray-50 dark:hover:bg-gray-700/50"
                >
                  <input
                    type="checkbox"
                    className="w-4 h-4 flex-shrink-0"
                    checked={form.routeIds.includes(r.id)}
                    onChange={() => pick([r.id])}
                  />
                  <span className="min-w-0 text-gray-900 dark:text-gray-100">
                    {cleanNum(r.number)}
                    <span className="text-gray-500 dark:text-gray-400">
                      {" "}
                      {r.name || r.school}
                    </span>
                  </span>
                </label>
              ))}
              {choices.length === 0 && (
                <p className="p-3 text-sm text-gray-500 dark:text-gray-400">
                  No routes run on these dates.
                </p>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {count(form.routeIds.length, "route")} chosen
            </p>
          </div>
        )}

        <div aria-live="polite">
          {ready && (
            <div className="alert-info !p-3 text-sm space-y-1">
              <p className="font-semibold">What will be saved</p>
              {added.length > 0 && (
                <p>
                  {count(added.length, "day")} off for{" "}
                  {form.all
                    ? "all routes"
                    : count(form.routeIds.length, "route")}
                  : {listText(added)}.
                </p>
              )}
              {joined.length > 0 && (
                <p>
                  {count(joined.length, "day")} become one holiday for all
                  routes, because every route is now off: {listText(joined)}.
                </p>
              )}
              {partly.length > 0 && (
                <p>
                  Some of these routes are already off on{" "}
                  {count(partly.length, "day")}. They aren&apos;t added twice.
                </p>
              )}
              {skipped.length > 0 && (
                <p>
                  {count(skipped.length, "day")} already off, so left as{" "}
                  {skipped.length === 1 ? "it is" : "they are"}:{" "}
                  {skipped.length > 3
                    ? listText(skipped)
                    : skipped
                        .map((d) => {
                          const h = rest.find(
                            (x) =>
                              x.date === d &&
                              (x.allRoutes ||
                                form.routeIds.some((id) => coversRoute(x, id))),
                          );
                          return `${daysText(d)}${h ? ` (${h.label})` : ""}`;
                        })
                        .join(", ")}
                  .
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      <ModalFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={save}
          disabled={saving}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </ModalFooter>
    </Modal>
  );
}

function Chip({ on, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={(e) => {
        e.currentTarget.dispatchEvent(new Event("input", { bubbles: true }));
        onClick();
      }}
      className={`px-3 py-2 sm:py-1 rounded-full border text-xs font-medium transition ${
        on
          ? "bg-blue-600 border-blue-600 text-white"
          : "border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
      }`}
    >
      {children}
    </button>
  );
}
