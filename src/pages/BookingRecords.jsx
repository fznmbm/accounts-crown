import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import { FormField } from "../components/Modal";
import { downloadFile } from "../lib/shareFile";
import { fmt, periodLabel } from "../lib/utils";
import { isMonthClosed } from "../lib/monthClose";
import { loadSavedBookings, saveBookings } from "../lib/savedBookings";
import {
  bookingCsv,
  bookingRecords,
  councilsOf,
  headingsOf,
  inOrder,
  isCouncil,
  missingFrom,
  ukDay,
  withSaved,
} from "../lib/bookingRecords";

// What a council's licensing officer asks a private hire operator for: every
// journey their licensed drivers did, with who booked it, when and the fare.

const iso = (d) => d.toLocaleDateString("en-CA");
const PAGE = 50;
const countOf = (n, one, many = `${one}s`) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export default function BookingRecords() {
  const {
    attendance = [],
    routes = [],
    pupils = [],
    staff = [],
    staffLicences = [],
    billingRecipients = [],
    monthCloses = [],
    settings = {},
    setSettings,
  } = useApp();
  const { effectiveUserId } = useAuth();
  const showConfirm = useConfirm();
  const navigate = useNavigate();

  // Last month to start with
  const [from, setFrom] = useState(() => {
    const d = new Date();
    return iso(new Date(d.getFullYear(), d.getMonth() - 1, 1));
  });
  const [to, setTo] = useState(() => {
    const d = new Date();
    return iso(new Date(d.getFullYear(), d.getMonth(), 0));
  });
  const [council, setCouncil] = useState("");
  const [driver, setDriver] = useState("");
  const [order, setOrder] = useState("date");
  const [names, setNames] = useState(false);
  const [takenBy, setTakenBy] = useState(settings.bookingsTakenBy || "");
  const [shown, setShown] = useState(PAGE);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  const goodDates = !!from && !!to && from <= to;

  // Copies kept when months were closed
  const [saved, setSaved] = useState([]);
  const [savedState, setSavedState] = useState("loading");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!goodDates || !effectiveUserId) return;
    let current = true;
    setSavedState("loading");
    loadSavedBookings(effectiveUserId, from, to)
      .then((s) => {
        if (!current) return;
        setSaved(s);
        setSavedState("ready");
      })
      .catch((e) => {
        console.error("booking_records:", e);
        if (current) setSavedState("failed");
      });
    return () => {
      current = false;
    };
  }, [effectiveUserId, from, to, goodDates, reload]);

  const data = useMemo(
    () => ({
      attendance,
      routes,
      children: pupils,
      staff,
      staffLicences,
      billingRecipients,
    }),
    [attendance, routes, pupils, staff, staffLicences, billingRecipients],
  );
  const all = useMemo(
    () =>
      goodDates
        ? withSaved(
            bookingRecords({ ...data, from, to }),
            saved.flatMap((m) => m.records),
          )
        : [],
    [data, from, to, goodDates, saved],
  );

  const councils = useMemo(() => councilsOf(staffLicences), [staffLicences]);
  const drivers = useMemo(
    () => [...new Set(all.map((r) => r.driver).filter(Boolean))].sort(),
    [all],
  );
  const forDriver = driver ? all.filter((r) => r.driver === driver) : all;
  const records = inOrder(
    council ? forDriver.filter((r) => isCouncil(r, council)) : forDriver,
    order,
  );
  const headings = headingsOf(records, order);
  // Could belong to this council, but we can't tell whose licence was used
  const unknown = council ? forDriver.filter((r) => !r.council) : [];
  const missing = missingFrom([...records, ...unknown]);

  const change = (set) => (e) => {
    set(e.target.value);
    setShown(PAGE);
  };

  const download = async (kind) => {
    if (savedState !== "ready") {
      toast.error("The saved months haven't loaded yet. Please try again.");
      return;
    }
    if (missing.length) {
      const ok = await showConfirm({
        title: "Some details are missing",
        message: `${unknown.length ? `${countOf(unknown.length, "journey")} left out because we don't know which council's licence was used. ` : ""}Missing details are left blank in the file. Download it anyway?`,
        type: "warning",
        confirmLabel: "Download",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const by = takenBy.trim();
      const name = [
        "Booking records",
        council.replace(/[^\p{L}\p{N} ._-]/gu, "and"),
        driver.replace(/[^\p{L}\p{N} ._-]/gu, ""),
        from,
        "to",
        to,
      ]
        .filter(Boolean)
        .join(" ");
      if (kind === "csv")
        downloadFile(
          new File(
            [bookingCsv(records, { names, takenBy: by })],
            `${name}.csv`,
            {
              type: "text/csv",
            },
          ),
        );
      else {
        const { bookingRecordsFile } = await import("../lib/bookingRecordsPDF");
        downloadFile(
          bookingRecordsFile(records, {
            settings,
            council,
            from,
            to,
            names,
            takenBy: by,
            order,
            fileName: `${name}.pdf`,
          }),
        );
      }
    } catch (e) {
      console.error(e);
      toast.error("The file couldn't be made. Please try again.");
    }
    setBusy(false);
  };

  // Closed months in these dates, and whether we kept a copy
  const closed = [];
  if (goodDates) {
    const d = new Date(`${from.slice(0, 7)}-01T12:00:00`);
    while (iso(d) <= to) {
      const [month, year] = [d.getMonth(), d.getFullYear()];
      const copy = saved.find((m) => m.month === month && m.year === year);
      if (copy || isMonthClosed(monthCloses, month, year))
        closed.push({ month, year, copy });
      d.setMonth(d.getMonth() + 1);
    }
  }
  const keep = async ({ month, year, copy }) => {
    const label = periodLabel(month, year);
    if (copy) {
      const ok = await showConfirm({
        title: `Update ${label}?`,
        message:
          "This replaces the saved copy with today's addresses, times and licences. Do it after correcting a mistake, not when someone has moved home or changed vehicle since.",
        type: "warning",
        confirmLabel: "Update",
      });
      if (!ok) return;
    }
    setBusy(true);
    const ok = await saveBookings(effectiveUserId, month, year, data, {
      replace: !!copy,
    });
    setBusy(false);
    if (!ok) {
      toast.error(`${label} didn't save. Please try again.`);
      return;
    }
    toast.success(`${label} saved.`);
    setReload((n) => n + 1);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Booking records"
        subtitle="Every journey, for a council's licensing officer"
        actions={
          <>
            <button
              type="button"
              className="btn-secondary"
              disabled={!records.length || busy}
              onClick={() => download("csv")}
            >
              Excel (CSV)
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!records.length || busy}
              onClick={() => download("pdf")}
            >
              Download PDF
            </button>
          </>
        }
      />

      <div className="page-body">
        <div className="card p-4 space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="col-span-2 lg:col-span-1">
              <FormField label="Council">
                <select
                  className="input"
                  value={council}
                  onChange={change(setCouncil)}
                >
                  <option value="">All councils</option>
                  {councils.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="col-span-2 lg:col-span-1">
              <FormField label="Driver">
                <select
                  className="input"
                  value={driver}
                  onChange={change(setDriver)}
                >
                  <option value="">All drivers</option>
                  {[...new Set([...drivers, ...(driver ? [driver] : [])])].map(
                    (d) => (
                      <option key={d}>{d}</option>
                    ),
                  )}
                </select>
              </FormField>
            </div>
            <FormField label="From">
              <input
                className="input"
                type="date"
                value={from}
                max={to || undefined}
                onChange={change(setFrom)}
              />
            </FormField>
            <FormField label="To">
              <input
                className="input"
                type="date"
                value={to}
                min={from || undefined}
                onChange={change(setTo)}
              />
            </FormField>
          </div>
          <div className="grid lg:grid-cols-2 gap-3 lg:items-end">
            <FormField
              label="Bookings taken and arranged by"
              hint="Some councils, such as Horsham and Mid Sussex, ask for this. Leave empty to leave it out."
            >
              <input
                className="input"
                value={takenBy}
                onChange={(e) => setTakenBy(e.target.value)}
                onBlur={() => {
                  const by = takenBy.trim();
                  if (by !== (settings.bookingsTakenBy || ""))
                    setSettings({ ...settings, bookingsTakenBy: by });
                }}
                placeholder="Name of the person in your office"
              />
            </FormField>
            <label className="flex items-start gap-2 text-sm cursor-pointer text-gray-900 dark:text-gray-100 lg:pb-6">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={names}
                onChange={(e) => setNames(e.target.checked)}
              />
              <span>
                Include children&apos;s names
                <span className="block text-xs text-gray-500 dark:text-gray-400">
                  Only if the officer asks for passenger names.
                </span>
              </span>
            </label>
          </div>
        </div>

        {savedState === "failed" && (
          <div className="alert-danger flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-red-800 dark:text-red-200">
              The copies saved for closed months didn&apos;t load, so older
              journeys may show today&apos;s details.
            </p>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setReload((n) => n + 1)}
            >
              Try again
            </button>
          </div>
        )}

        {missing.length > 0 && (
          <section className="alert-warn" aria-label="Missing details">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  {countOf(missing.length, "thing")} to fill in
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  {unknown.length > 0
                    ? `${countOf(unknown.length, "journey")} not listed below: we don't know which council's licence was used.`
                    : "They stay blank in the file until you add them."}
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                aria-expanded={showMissing}
                onClick={() => setShowMissing((s) => !s)}
              >
                {showMissing ? "Hide" : "Show"}
              </button>
            </div>
            {showMissing && (
              <ul className="mt-3 divide-y divide-amber-200 dark:divide-amber-800/60">
                {missing.map((m) => (
                  <li
                    key={m.key}
                    className="py-2 flex items-center justify-between gap-3"
                  >
                    <p className="min-w-0 text-sm text-amber-900 dark:text-amber-100">
                      {m.text}
                      <span className="block text-xs text-amber-800 dark:text-amber-300">
                        {countOf(m.count, "journey")}
                      </span>
                    </p>
                    <button
                      type="button"
                      className="btn-secondary flex-shrink-0"
                      onClick={() => navigate(m.to, { state: m.state })}
                    >
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {records.length === 0 ? (
          <EmptyState
            icon="📋"
            title={goodDates ? "No journeys found" : "Check the dates"}
            description={
              goodDates
                ? "Journeys come from Attendance. Try other dates, or another council or driver."
                : "Choose a From date that isn't after the To date."
            }
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="card-section flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-title">
                {countOf(records.length, "journey")}
              </h2>
              <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <span className="whitespace-nowrap">Order by</span>
                <select
                  className="input !w-auto"
                  value={order}
                  onChange={change(setOrder)}
                >
                  <option value="date">Date and time</option>
                  <option value="driver">Driver</option>
                  <option value="route">Route</option>
                </select>
              </label>
            </div>

            {/* Computer: a table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="min-w-full">
                <thead>
                  <tr className="thead-row">
                    <th className="th">Journey</th>
                    <th className="th">Route</th>
                    <th className="th">Collected from</th>
                    <th className="th">Taken to</th>
                    <th className="th">Driver</th>
                    <th className="th">Vehicle</th>
                    <th className="th">Booked</th>
                    <th className="th-r">Fare</th>
                  </tr>
                </thead>
                <tbody>
                  {records.slice(0, shown).map((r) => (
                    <Fragment key={r.key}>
                      {headings[r.key] && (
                        <tr className="thead-row">
                          <th
                            colSpan={8}
                            scope="colgroup"
                            className="px-3 sm:px-4 py-3 text-left section-title"
                          >
                            {headings[r.key]}
                          </th>
                        </tr>
                      )}
                      <tr className="tr align-top">
                        <td className="td whitespace-nowrap">
                          {ukDay(r.date)}
                          <Small>{when(r)}</Small>
                        </td>
                        <td className="td whitespace-nowrap">
                          {r.route}
                          <Small>{r.hirer || <None />}</Small>
                        </td>
                        <td className="td min-w-[12rem]">
                          {r.from || <None />}
                          {names && r.passengers.length > 0 && (
                            <Small>{r.passengers.join(", ")}</Small>
                          )}
                        </td>
                        <td className="td min-w-[12rem]">{r.to || <None />}</td>
                        <td className="td">
                          {r.driver || <None />}
                          <Small>{r.driverLicence || <None />}</Small>
                        </td>
                        <td className="td whitespace-nowrap">
                          {r.vehicle || <None />}
                          <Small>{r.vehicleLicence || <None />}</Small>
                        </td>
                        <td className="td whitespace-nowrap">
                          {ukDay(r.bookedOn) || <None />}
                          <Small>{r.bookedOn.slice(11, 16)}</Small>
                        </td>
                        <td className="td-r">
                          {r.fare ? fmt(r.fare) : <None />}
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone and tablet: one block a journey */}
            <ul className="lg:hidden divide-y divide-gray-100 dark:divide-gray-700">
              {records.slice(0, shown).map((r) => (
                <li key={r.key} className="p-4 space-y-1 text-sm">
                  {headings[r.key] && (
                    <h3 className="section-title pb-2">{headings[r.key]}</h3>
                  )}
                  <div className="flex justify-between gap-3 font-medium text-gray-900 dark:text-gray-100">
                    <span>
                      {ukDay(r.date)} {when(r)}
                    </span>
                    <span>{r.fare ? fmt(r.fare) : <None />}</span>
                  </div>
                  <p className="text-gray-600 dark:text-gray-300">
                    Route {r.route}, booked {ukDay(r.bookedOn) || <None />}{" "}
                    {r.bookedOn.slice(11, 16)}
                  </p>
                  <p className="text-gray-600 dark:text-gray-300">
                    From: {r.from || <None />}
                  </p>
                  <p className="text-gray-600 dark:text-gray-300">
                    To: {r.to || <None />}
                  </p>
                  {names && r.passengers.length > 0 && (
                    <p className="text-gray-600 dark:text-gray-300">
                      Passengers: {r.passengers.join(", ")}
                    </p>
                  )}
                  <p className="text-gray-600 dark:text-gray-300">
                    {r.driver || <None />}, licence{" "}
                    {r.driverLicence || <None />}
                  </p>
                  <p className="text-gray-600 dark:text-gray-300">
                    Vehicle {r.vehicle || <None />}, licence{" "}
                    {r.vehicleLicence || <None />}
                  </p>
                </li>
              ))}
            </ul>

            {records.length > shown && (
              <div className="p-3 text-center border-t border-gray-100 dark:border-gray-700">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShown((n) => n + PAGE * 2)}
                >
                  Show more ({(records.length - shown).toLocaleString("en-GB")}{" "}
                  left)
                </button>
              </div>
            )}
          </div>
        )}

        {closed.length > 0 && savedState === "ready" && (
          <section className="card p-4" aria-label="Closed months">
            <h2 className="section-title">Closed months</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              A copy is kept when you close a month, so old journeys don&apos;t
              change when an address or vehicle does.
            </p>
            <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-700">
              {closed.map((m) => (
                <li
                  key={`${m.year}-${m.month}`}
                  className="py-2 flex items-center justify-between gap-3 text-sm text-gray-900 dark:text-gray-100"
                >
                  <span>
                    {periodLabel(m.month, m.year)}
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      {m.copy
                        ? `Saved ${ukDay(iso(new Date(m.copy.savedAt)))}`
                        : "No copy saved yet"}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => keep(m)}
                  >
                    {m.copy ? "Update" : "Save copy"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

const when = (r) =>
  [r.time, r.leg ? `${r.leg.toUpperCase()} run` : "Half day"]
    .filter(Boolean)
    .join(", ");

function Small({ children }) {
  return (
    <span className="block text-xs text-gray-500 dark:text-gray-400">
      {children}
    </span>
  );
}

function None() {
  return <span className="text-amber-700 dark:text-amber-400">not set</span>;
}
