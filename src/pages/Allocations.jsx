import { useState, useMemo } from "react";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import Badge from "../components/Badge";
import EmptyState from "../components/EmptyState";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import NoteCount from "../components/NoteCount";
import NotesInline from "../components/NotesInline";
import { useNoteContext } from "../context/NotesContext";
import {
  uid,
  fmt,
  MONTHS,
  MONTHS_SHORT,
  YEARS,
  currentMonth,
  currentYear,
  cleanNum,
  getAllocTotalCost,
  isPaCover,
  pickStaff,
  staffLabel,
  routeRunsOn,
} from "../lib/utils";
import {
  calcAllocation,
  routeMonthRecords,
  allocationDrift,
  updateAllocation,
  allocationPayDrift,
  applyRouteRates,
  withRatesKept,
} from "../lib/allocationCalc";
import { invoiceRouteDays } from "../lib/invoiceLines";
import { coveredMonth, coveredDays } from "../lib/invoiceCheck";

const sumDays = (list) =>
  (list || []).reduce((s, c) => s + (Number(c.days) || 0), 0);
const lineAmount = (days, rate) =>
  Math.round((Number(days) || 0) * (Number(rate) || 0) * 100) / 100;

// const cleanNum = (n) =>
//   String(n || "")
//     .replace(/^route\s+/i, "")
//     .trim();

const EMPTY = {
  routeId: "",
  month: currentMonth(),
  year: currentYear(),
  totalDays: "",
  regularStaffId: "",
  regularDays: "",
  regularRate: "",
  coverEntries: [],
  paCoverEntries: [],
  absenceReason: "",
  notes: "",
  paStaffId: "",
  paStaffName: "",
  paDays: "",
  paRate: "",
  regularAmount: 0,
  additiveEntries: [],
  hasRateSplit: false,
};

// Label for a cover line: a PM regular (route with different PM staff), or
// a cover — "£" when its price was recorded on the day in attendance
const coverTag = (c) =>
  `${c.kind === "pm_regular" ? "PM regular" : "cover"}${c.priced ? " £" : ""}`;

export default function Allocations() {
  const {
    allocations,
    setAllocations,
    routes,
    staff,
    invoices,
    attendance,
    holidays = [],
    submissions = [],
    payments = [],
  } = useApp();

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [monthF, setMonthF] = useState(() => {
    const s = localStorage.getItem("alloc_month");
    return s !== null ? parseInt(s) : currentMonth();
  });
  const [yearF, setYearF] = useState(() => {
    const s = localStorage.getItem("alloc_year");
    return s !== null ? parseInt(s) : currentYear();
  });
  // + Note / N start in the month you're looking at
  useNoteContext({ month: monthF, year: yearF });

  const showConfirm = useConfirm();

  const drivers = staff.filter(
    (s) => s.type === "driver" || s.type === "driver_pa",
  );

  // Attendance records for a route and month, on its run days only
  const attendanceFor = (routeId, month, year) => {
    const route = routes.find((r) => r.id === routeId);
    const opDays = route?.operationalDays || [1, 2, 3, 4, 5];
    return attendance.filter((a) => {
      if (
        a.routeId !== routeId ||
        a.month !== month ||
        a.year !== year ||
        a.status === "no_run"
      )
        return false;
      const dow = new Date(a.date).getDay();
      return opDays.includes(dow) && routeRunsOn(route, a.date);
    });
  };

  const getAttendanceSplit = (routeId, month, year) => {
    const records = attendanceFor(routeId, month, year);
    const byDriver = {};
    records.forEach((a) => {
      if (a.isSplitRun) {
        const amKey = a.amDriverId || a.amDriverName || null;
        const pmKey = a.pmDriverId || a.pmDriverName || null;
        if (amKey) {
          if (!byDriver[amKey])
            byDriver[amKey] = { name: a.amDriverName || "", days: 0 };
          byDriver[amKey].days += 0.5;
        }
        if (pmKey && pmKey !== amKey) {
          if (!byDriver[pmKey])
            byDriver[pmKey] = { name: a.pmDriverName || "", days: 0 };
          byDriver[pmKey].days += 0.5;
        } else if (amKey && !pmKey) {
          byDriver[amKey].days += 0.5;
        }
        return;
      }
      const key =
        a.driverId ||
        (a.isExternalDriver ? a.externalDriverName : null) ||
        a.driverName ||
        null;
      if (!key) return;
      if (!byDriver[key])
        byDriver[key] = {
          name: a.isExternalDriver ? a.externalDriverName : a.driverName || "",
          days: 0,
        };
      byDriver[key].days += a.daysValue ?? 1;
    });
    return byDriver;
  };

  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const getStaffName = (id) => staff.find((s) => s.id === id)?.name || "—";
  const getRoute = (id) => routes.find((r) => r.id === id);

  // Auto-fill rate when regular staff selected
  const handleRegularStaffChange = (e) => {
    const staffId = e.target.value;
    const route = getRoute(form.routeId);
    setForm((p) => ({
      ...p,
      regularStaffId: staffId,
      regularRate: route?.driverDailyRate || "",
    }));
  };

  // Auto-fill route details when route selected — the same calculation as
  // Attendance → Generate (lib/allocationCalc), so both always agree
  const handleRouteChange = (e) =>
    fillFromRoute(e.target.value, Number(form.month), Number(form.year));

  // Changing the month or year on a new allocation refills it (B-26)
  const handlePeriodChange = (field) => (e) => {
    const value = e.target.value;
    const month = field === "month" ? Number(value) : Number(form.month);
    const year = field === "year" ? Number(value) : Number(form.year);
    setForm((p) => ({ ...p, [field]: value }));
    if (!editing && form.routeId) fillFromRoute(form.routeId, month, year);
  };

  const fillFromRoute = (routeId, month, year) => {
    const route = routes.find((r) => r.id === routeId);

    // One allocation per route per month: open the existing one instead
    const existing = allocations.find(
      (a) =>
        a.routeId === routeId &&
        a.month === month &&
        a.year === year &&
        a.id !== editing?.id,
    );
    if (existing) {
      toast.info(
        `Route ${cleanNum(route?.number)} already has a ${MONTHS[month]} allocation — opening it so you can change it.`,
      );
      openEdit(existing);
      return;
    }

    const inv = invoices.find(
      (x) =>
        !x.isRevised &&
        x.type !== "credit_note" &&
        cleanNum(x.routeNumber) === cleanNum(route?.number) &&
        x.month === month &&
        x.year === year,
    );
    const calc = route
      ? calcAllocation({
          route,
          records: routeMonthRecords(attendance, route, month, year),
          staff,
          month,
          year,
        })
      : null;

    const regularRate = route?.driverDailyRate || 0;
    const paRateDefault = route?.paPayRate ? String(route.paPayRate) : "";
    const primaryPA = staff.find((x) => x.id === route?.primaryPAId);
    // No attendance yet: days from the WSCC invoice, if there is one
    const totalDays = calc?.totalDays || inv?.daysWorked || "";
    const regularStaffId = calc?.regularStaffId || route?.primaryDriverId || "";
    const additiveEntries = (route?.rateBands || [])
      .filter((b) => b.isAdditive)
      .map((b) => ({
        id: uid(),
        bandId: b.id,
        description: b.description,
        staffId: regularStaffId,
        staffName: staff.find((x) => x.id === regularStaffId)?.name || "",
        days: "",
        rate: b.driverRate ? String(b.driverRate) : "",
        amount: 0,
      }));

    setForm((p) => ({
      ...p,
      routeId,
      month,
      year,
      totalDays,
      regularRate,
      regularStaffId: regularStaffId || p.regularStaffId,
      regularDays: calc ? calc.regularDays : "",
      regularAmount: calc ? calc.regularAmount : 0,
      coverEntries: calc ? calc.coverEntries.filter((c) => !isPaCover(c)) : [],
      paStaffId: route?.primaryPAId || "",
      paStaffName: primaryPA?.name || "",
      paRate: paRateDefault,
      paDays: calc
        ? String(calc.paDays || 0)
        : totalDays && route?.primaryPAId
          ? String(totalDays)
          : "",
      paCoverEntries: calc ? calc.coverEntries.filter(isPaCover) : [],
      additiveEntries,
      hasRateSplit: calc?.hasRateSplit || false,
      notes: calc?.hasRateSplit ? calc.notes : p.notes,
    }));
  };

  const openAdd = () => {
    setForm({ ...EMPTY, month: monthF, year: yearF });
    setEditing(null);
    setShowModal(true);
  };

  const openEdit = (a) => {
    const driverCovers = (a.coverEntries || []).filter((c) => !isPaCover(c));
    const coverEntries =
      driverCovers.length > 0
        ? driverCovers
        : a.tempStaffId || a.tempStaffName
          ? [
              {
                id: uid(),
                staffId: a.tempStaffId || "",
                staffName: a.tempStaffName || "",
                days: a.tempDays || 0,
                rate: a.tempRate || 0,
                amount: a.tempAmount || 0,
                isExternal: false,
              },
            ]
          : [];
    setForm({
      routeId: a.routeId,
      month: a.month,
      year: a.year,
      totalDays: a.totalDays,
      regularStaffId: a.regularStaffId,
      regularDays: a.regularDays,
      regularRate: a.regularRate,
      coverEntries,
      paCoverEntries: (a.coverEntries || []).filter(isPaCover),
      absenceReason: a.absenceReason || "",
      notes: a.notes || "",
      paStaffId: a.paStaffId || "",
      paStaffName: a.paStaffName || "",
      paDays: a.paDays || "",
      paRate: a.paRate || "",
      regularAmount: a.regularAmount || 0,
      hasRateSplit: a.hasRateSplit || false,
      additiveEntries: (() => {
        if (a.additiveEntries?.length > 0) return a.additiveEntries;
        const route = routes.find((r) => r.id === a.routeId);
        const additiveBands = (route?.rateBands || []).filter(
          (b) => b.isAdditive,
        );
        return additiveBands.map((b) => ({
          id: uid(),
          bandId: b.id,
          description: b.description,
          staffId: a.regularStaffId || "",
          staffName: staff.find((s) => s.id === a.regularStaffId)?.name || "",
          days: "",
          rate: b.driverRate ? String(b.driverRate) : "",
          amount: 0,
        }));
      })(),
    });
    setEditing(a);
    setShowModal(true);
  };

  const close = () => {
    setShowModal(false);
    setEditing(null);
  };

  const save = async () => {
    // Say what's missing instead of doing nothing
    const missing = [
      !form.routeId && "Route",
      !form.regularStaffId && "Regular driver",
      !(Number(form.totalDays) > 0) && "Total days",
    ].filter(Boolean);
    if (missing.length) {
      toast.error(`Please fill in: ${missing.join(", ")}`);
      return;
    }
    // One allocation per route per month
    const clash = allocations.find(
      (a) =>
        a.routeId === form.routeId &&
        a.month === Number(form.month) &&
        a.year === Number(form.year) &&
        a.id !== editing?.id,
    );
    if (clash) {
      toast.error(
        `Route ${cleanNum(clash.routeNumber)} already has a ${MONTHS[clash.month]} ${clash.year} allocation. Edit that one instead.`,
      );
      return;
    }
    const route = getRoute(form.routeId);
    const regularDays = Number(form.regularDays) || 0;
    const regularRate = Number(form.regularRate) || 0;
    const calculatedAmount = Math.round(regularDays * regularRate * 100) / 100;
    const regularAmount =
      form.hasRateSplit && form.regularAmount
        ? form.regularAmount
        : calculatedAmount;
    const toCover = (c) => ({
      ...c,
      days: Number(c.days) || 0,
      rate: Number(c.rate) || 0,
      amount: lineAmount(c.days, c.rate),
    });
    const driverCoverEntries = (form.coverEntries || []).map(toCover);
    // Cover PAs are stored in the same list, tagged role "pa"
    const paCoverEntries = (form.paCoverEntries || [])
      .map((c) => ({ ...toCover(c), role: "pa" }))
      .filter((c) => c.days > 0 && (c.staffId || c.staffName));
    const coverEntries = [...driverCoverEntries, ...paCoverEntries];
    const first = driverCoverEntries[0]; // legacy single-cover fields
    const tempDays = first ? Number(first.days) || 0 : 0;
    const tempRate = first ? Number(first.rate) || 0 : 0;
    const tempAmount = first ? Number(first.amount) || 0 : 0;

    const paDays = Number(form.paDays) || 0;
    const paRate = Number(form.paRate) || 0;
    const paAmount = Math.round(paDays * paRate * 100) / 100;

    const additiveEntries = (form.additiveEntries || [])
      .map((e) => ({
        ...e,
        days: Number(e.days) || 0,
        rate: Number(e.rate) || 0,
        amount:
          Math.round((Number(e.days) || 0) * (Number(e.rate) || 0) * 100) / 100,
      }))
      .filter((e) => e.days > 0);

    const record = {
      id: editing?.id || uid(),
      routeId: form.routeId,
      routeNumber: route?.number || "",
      routeName: route?.name || "",
      month: Number(form.month),
      year: Number(form.year),
      totalDays: Number(form.totalDays),
      regularStaffId: form.regularStaffId,
      regularDays,
      regularRate,
      regularAmount,
      tempStaffId: first?.staffId || null,
      tempStaffName: first?.staffName || "",
      tempDays,
      tempRate,
      tempAmount,
      coverEntries,
      absenceReason: form.absenceReason || "",
      notes: form.notes || "",
      paStaffId: form.paStaffId || null,
      paStaffName: form.paStaffName || "",
      paDays,
      paRate,
      paAmount,
      additiveEntries,
      hasRateSplit: form.hasRateSplit || false,
      createdAt: editing?.createdAt || Date.now(),
    };

    const ok = await setAllocations(
      editing
        ? allocations.map((a) => (a.id === editing.id ? record : a))
        : [...allocations, record],
    );
    // Not saved (or cancelled at the closed-month question): keep the form
    if (ok === false) return;
    toast.success(editing ? "Allocation updated." : "Allocation created.");
    close();
  };

  const del = async (id) => {
    const alloc = allocations.find((a) => a.id === id);
    if (!alloc) return;
    const label = `Route ${cleanNum(alloc.routeNumber || "")} — ${MONTHS[alloc.month]} ${alloc.year}`;

    // B-22: what already depends on this allocation — what people are owed
    // comes from it, so deleting changes their balance
    const people = [
      alloc.regularStaffId,
      alloc.paStaffId,
      ...(alloc.coverEntries || []).map((c) => c.staffId),
    ].filter(Boolean);
    const name = (sid) => staff.find((x) => x.id === sid)?.name || "Someone";
    const subs = submissions.filter(
      (x) =>
        people.includes(x.staffId) &&
        x.month === alloc.month &&
        x.year === alloc.year &&
        ["submitted", "approved", "office_recorded"].includes(x.status),
    );
    const paid = payments.filter(
      (p) =>
        p.allocationIds?.includes(alloc.id) ||
        (people.includes(p.staffId) &&
          p.month === alloc.month &&
          p.year === alloc.year),
    );
    const dup =
      allocations.filter(
        (a) =>
          a.routeId === alloc.routeId &&
          a.month === alloc.month &&
          a.year === alloc.year,
      ).length > 1;
    const warnings = [
      subs.length &&
        `${subs.map((x) => x.staffName || name(x.staffId)).join(", ")} ${subs.length === 1 ? "has" : "have"} already submitted for this month.`,
      paid.length &&
        `${[...new Set(paid.map((p) => (p.isExternal ? p.externalName : name(p.staffId))))].join(", ")} ${paid.length === 1 ? "has" : "have"} already been paid for this month (${fmt(paid.reduce((t, p) => t + (Number(p.amount) || 0), 0))}).`,
    ].filter(Boolean);

    const confirmed = await showConfirm({
      title: "Delete this allocation?",
      message: warnings.length
        ? `${label}. ${warnings.join(" ")} ${dup ? "The other allocation for this route stays, so check it covers everyone." : "Without an allocation, what they're owed for this route drops to £0 and their submission or payment won't match."} This cannot be undone.`
        : `${label}. This cannot be undone.`,
      type: "danger",
      confirmLabel: warnings.length ? "Delete anyway" : "Delete",
    });
    if (!confirmed) return;
    const ok = await setAllocations(
      allocations.filter((a) => a.id !== id),
      { action: "delete", id, label: `Allocation ${label}` },
    );
    if (ok !== false) toast.success("Allocation deleted.");
  };

  // Filter by month/year
  const filtered = allocations
    .filter((a) => a.month === monthF && a.year === yearF)
    .sort((a, b) => {
      const ai = routes.findIndex((r) => r.id === a.routeId);
      const bi = routes.findIndex((r) => r.id === b.routeId);
      return (ai === -1 ? 9999 : ai) - (bi === -1 ? 9999 : bi);
    });

  // Month totals
  const totalRegular = filtered.reduce((s, a) => s + (a.regularAmount || 0), 0);
  // All cover pay — every cover driver and cover PA (older allocations: the
  // single temp fields)
  const totalCover = filtered.reduce(
    (s, a) =>
      s +
      (a.coverEntries?.length > 0
        ? a.coverEntries.reduce((t, c) => t + (Number(c.amount) || 0), 0)
        : Number(a.tempAmount) || 0),
    0,
  );
  const totalOwed = filtered.reduce((s, a) => s + getAllocTotalCost(a), 0);

  // ── Duplicates and out-of-date allocations ──────────────────────────────
  // A route should have one allocation a month. An allocation is out of date
  // when the attendance register changed after it was made.
  const routeCount = filtered.reduce(
    (m, a) => ({ ...m, [a.routeId]: (m[a.routeId] || 0) + 1 }),
    {},
  );
  const staleById = useMemo(() => {
    const out = {};
    filtered.forEach((a) => {
      const route = routes.find((r) => r.id === a.routeId);
      if (!route) return;
      const calc = calcAllocation({
        route,
        records: routeMonthRecords(attendance, route, a.month, a.year),
        staff,
        month: a.month,
        year: a.year,
      });
      // Nothing recorded in attendance for this route: nothing to compare
      if (!calc) return;
      const drift = allocationDrift(a, calc);
      if (drift.length)
        out[a.id] = { drift, updated: updateAllocation(a, calc) };
      else {
        // Days agree — does the pay match the route's rates?
        const pay = allocationPayDrift(a, calc);
        if (pay.length) out[a.id] = { pay, calc };
      }
    });
    return out;
  }, [allocations, attendance, routes, staff, monthF, yearF]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pay differs from the route's rates: apply them, or keep these
  const applyRates = async (a) => {
    const s = staleById[a.id];
    if (!s?.pay) return;
    const ok = await setAllocations(
      allocations.map((x) => (x.id === a.id ? applyRouteRates(a, s.calc) : x)),
      {
        action: "update",
        label: `Route rates applied — Route ${cleanNum(a.routeNumber)} (${MONTHS[a.month]} ${a.year})`,
      },
    );
    if (ok !== false) toast.success("Route rates applied.");
  };
  const keepRates = async (a) => {
    const s = staleById[a.id];
    if (!s?.pay) return;
    const ok = await setAllocations(
      allocations.map((x) =>
        x.id === a.id ? { ...x, notes: withRatesKept(a, s.calc) } : x,
      ),
      {
        action: "update",
        label: `Rates kept — Route ${cleanNum(a.routeNumber)} (${MONTHS[a.month]} ${a.year})`,
      },
    );
    if (ok !== false)
      toast.success("Kept. It will ask again if the route's rates change.");
  };

  const updateFromAttendance = async (a) => {
    const s = staleById[a.id];
    if (!s?.updated) return;
    const ok = await setAllocations(
      allocations.map((x) => (x.id === a.id ? s.updated : x)),
      {
        action: "update",
        label: `Allocation updated from attendance — Route ${cleanNum(a.routeNumber)} (${MONTHS[a.month]} ${a.year})`,
      },
    );
    if (ok !== false) toast.success("Allocation updated from attendance.");
  };

  // Red / amber labels under the route name
  const rowFlags = (a) => {
    const s = staleById[a.id];
    const dup = routeCount[a.routeId] > 1;
    if (!s && !dup) return null;
    const who = (d) =>
      d.role === "total"
        ? "Days run"
        : `${d.name || staff.find((x) => x.id === d.staffId)?.name || "Driver"}${d.role === "pa" ? " (PA)" : ""}`;
    return (
      <div className="mt-1 space-y-1">
        {dup && (
          <p className="text-xs text-red-600 dark:text-red-400">
            ⛔ Duplicate — this route has {routeCount[a.routeId]} allocations in{" "}
            {MONTHS[a.month]}. Keep one and delete the other.
          </p>
        )}
        {s?.pay && (
          <div className="text-xs text-amber-700 dark:text-amber-300">
            <p>
              ⚠ Pay differs from the route&apos;s rates:{" "}
              {s.pay
                .map(
                  (d) =>
                    `${d.role === "driver" && d.staffId === a.regularStaffId ? `${who(d)} (regular)` : who(d)} ${fmt(d.from)} → ${fmt(d.to)}`,
                )
                .join(" · ")}
            </p>
            {!dup && (
              <div className="mt-0.5 flex flex-wrap gap-x-3">
                <button
                  className="text-blue-600 dark:text-blue-400 underline"
                  onClick={() => applyRates(a)}
                >
                  Apply route rates
                </button>
                <button
                  className="text-gray-500 dark:text-gray-400 underline"
                  onClick={() => keepRates(a)}
                >
                  Keep these
                </button>
              </div>
            )}
          </div>
        )}
        {s?.drift && (
          <div className="text-xs text-amber-700 dark:text-amber-300">
            <p>
              ⚠ Out of date with attendance:{" "}
              {s.drift.map((d) => `${who(d)} ${d.from} → ${d.to}`).join(" · ")}
            </p>
            {!dup && (
              <button
                className="mt-0.5 text-blue-600 dark:text-blue-400 underline"
                onClick={() => updateFromAttendance(a)}
              >
                Update from attendance
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  // Days check — driver and PA days must add up to the days run, and match
  // the WSCC invoice when there is one
  const getDaysWarning = (a) => {
    // This route's days on the month's invoices — including its lines on an
    // invoice shared with another route
    const invDays = invoices
      .filter(
        (x) =>
          !x.isRevised &&
          x.type !== "credit_note" &&
          x.month === a.month &&
          x.year === a.year,
      )
      .flatMap((x) =>
        invoiceRouteDays(x, routes)
          .filter((r) => cleanNum(r.routeNumber) === cleanNum(a.routeNumber))
          .map((r) => ({ inv: x, days: r.days })),
      );
    const driverCovers = (a.coverEntries || []).filter((c) => !isPaCover(c));
    const paCovers = (a.coverEntries || []).filter(isPaCover);
    const coverTotal =
      a.coverEntries?.length > 0
        ? sumDays(driverCovers)
        : Number(a.tempDays) || 0;
    const allocTotal = (Number(a.regularDays) || 0) + coverTotal;
    if (allocTotal !== a.totalDays)
      return `Driver days (${allocTotal}) don't match total (${a.totalDays})`;
    if (a.paStaffId || paCovers.length) {
      const paTotal = (Number(a.paDays) || 0) + sumDays(paCovers);
      if (paTotal !== a.totalDays)
        return `PA days (${paTotal}) don't match total (${a.totalDays})`;
    }
    if (invDays.length) {
      const invoiced = invDays.reduce((s, d) => s + d.days, 0);
      // Next month's days the invoice also covers (a route ending then)
      const cover = invDays.map((d) => coveredMonth(d.inv)).find(Boolean);
      const route = routes.find(
        (r) => cleanNum(r.number) === cleanNum(a.routeNumber),
      );
      const next =
        cover && route
          ? coveredDays({ route, attendance, holidays, ...cover })
          : 0;
      if (invoiced > 0 && Math.abs(invoiced - (a.totalDays + next)) > 0.001)
        return `Invoice has ${invoiced} days but allocation has ${a.totalDays}${next ? ` (+${next} next month)` : ""}`;
    }
    return null;
  };

  // ── B-29: attendance decides who worked and how many days ───────────────
  // When the route has an attendance register for the month, people and days
  // are locked here and changed on Attendance (where the dates are). Rates,
  // extras and notes stay editable. No register → everything editable.
  const formRoute = showModal
    ? routes.find((r) => r.id === form.routeId)
    : null;
  const formCalc = formRoute
    ? calcAllocation({
        route: formRoute,
        records: routeMonthRecords(
          attendance,
          formRoute,
          Number(form.month),
          Number(form.year),
        ),
        staff,
        month: Number(form.month),
        year: Number(form.year),
      })
    : null;
  const daysLocked = !!formCalc;
  const formDrift =
    editing && formCalc ? allocationDrift(editing, formCalc) : [];
  const openAttendance = () => {
    localStorage.setItem("att_month", String(form.month));
    localStorage.setItem("att_year", String(form.year));
    window.location.assign("/attendance");
  };
  // Out-of-date allocation being edited: take attendance's people and days,
  // keep the rates, extras and notes already in the form
  const refreshFromAttendance = () =>
    openEdit(
      updateAllocation(
        {
          ...editing,
          regularRate: Number(form.regularRate) || 0,
          paRate: Number(form.paRate) || 0,
          coverEntries: [
            ...(form.coverEntries || []),
            ...(form.paCoverEntries || []),
          ],
          additiveEntries: form.additiveEntries,
          absenceReason: form.absenceReason,
          notes: form.notes,
        },
        formCalc,
      ),
    );

  // ── Cover list (drivers or PAs) — same form for both ─────────────────────
  // kind "driver" edits form.coverEntries, kind "pa" edits form.paCoverEntries
  const renderCoverList = (kind) => {
    const key = kind === "pa" ? "paCoverEntries" : "coverEntries";
    const word = kind === "pa" ? "PA" : "driver";
    const list = form[key] || [];
    const options =
      kind === "pa"
        ? staff.filter((s) => s.type === "pa" || s.type === "driver_pa")
        : staff;
    const regularRate =
      kind === "pa" ? Number(form.paRate) : Number(form.regularRate);
    const update = (i, patch) =>
      setForm((p) => ({
        ...p,
        [key]: (p[key] || []).map((x, j) => (j === i ? { ...x, ...patch } : x)),
      }));
    const money = (d, r) =>
      Math.round((Number(d) || 0) * (Number(r) || 0) * 100) / 100;

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="label">
            Cover {word}s{" "}
            <span className="text-gray-400 dark:text-gray-500 normal-case font-normal">
              {kind === "pa" ? "(when the regular PA is off)" : "(optional)"}
            </span>
          </p>
          {!daysLocked && (
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() =>
                setForm((p) => ({
                  ...p,
                  [key]: [
                    ...(p[key] || []),
                    {
                      id: uid(),
                      staffId: "",
                      staffName: "",
                      days: "",
                      rate: (kind === "pa" ? p.paRate : p.regularRate) || "",
                      amount: 0,
                      isExternal: false,
                      ...(kind === "pa" ? { role: "pa" } : {}),
                    },
                  ],
                }))
              }
            >
              + Add cover {word}
            </button>
          )}
        </div>
        {list.length === 0 && (
          <p className="text-xs text-gray-400 dark:text-gray-500">
            {daysLocked
              ? `No cover ${word}s in the attendance register.`
              : `No cover ${word}s — tap "+ Add cover ${word}" to add one.`}
          </p>
        )}
        {list.some(
          (c) => Number(c.rate) > 0 && Number(c.rate) === regularRate,
        ) && (
          <div className="alert-warn text-xs text-amber-700 dark:text-amber-400">
            ⚠ Cover rate matches the regular {word}'s rate — adjust if this{" "}
            {word} is paid differently.
          </div>
        )}
        {list.map((c, i) => (
          <div
            key={c.id}
            className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg space-y-2"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">
                Cover {word} {i + 1}
              </p>
              {!daysLocked && (
                <button
                  type="button"
                  className="btn-ghost text-xs text-red-500 hover:text-red-700"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      [key]: (p[key] || []).filter((_, j) => j !== i),
                    }))
                  }
                >
                  Remove
                </button>
              )}
            </div>
            <FormField label="Staff member">
              {daysLocked ? (
                <p className="text-sm text-gray-900 dark:text-gray-100 py-1.5">
                  {c.staffName ||
                    staff.find((x) => x.id === c.staffId)?.name ||
                    "—"}
                  {c.isExternal && (
                    <span className="text-xs text-gray-500"> (external)</span>
                  )}
                </p>
              ) : c.isExternal ? (
                <input
                  className="input text-sm"
                  value={c.staffName}
                  onChange={(e) => update(i, { staffName: e.target.value })}
                  placeholder={`External ${word} name…`}
                />
              ) : (
                <select
                  className="input text-sm"
                  value={c.staffId}
                  onChange={(e) => {
                    const s = staff.find((x) => x.id === e.target.value);
                    update(i, {
                      staffId: e.target.value,
                      staffName: s?.name || "",
                    });
                  }}
                >
                  <option value="">Select staff…</option>
                  {pickStaff(options, c.staffId).map((s) => (
                    <option key={s.id} value={s.id}>
                      {staffLabel(s)}
                    </option>
                  ))}
                </select>
              )}
              {!daysLocked && (
                <label className="flex items-center gap-2 mt-1 py-1 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={c.isExternal || false}
                    onChange={(e) =>
                      update(i, {
                        isExternal: e.target.checked,
                        staffId: "",
                        staffName: "",
                      })
                    }
                    className="w-4 h-4 rounded"
                  />
                  External / temp (not in staff list)
                </label>
              )}
            </FormField>
            <FormGrid cols={2}>
              <FormField label="Days covered">
                <input
                  className="input text-sm"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  value={c.days}
                  disabled={daysLocked}
                  onChange={(e) =>
                    update(i, {
                      days: e.target.value,
                      amount: money(e.target.value, c.rate),
                    })
                  }
                  placeholder="0"
                />
              </FormField>
              <FormField
                label="Rate (£/day)"
                hint={`Adjust if different from the regular ${word}`}
              >
                <input
                  className="input text-sm"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={c.rate}
                  onChange={(e) =>
                    update(i, {
                      rate: e.target.value,
                      amount: money(c.days, e.target.value),
                    })
                  }
                  placeholder="0.00"
                />
              </FormField>
            </FormGrid>
            {c.days && c.rate && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Owed:{" "}
                <span className="font-semibold text-gray-900 dark:text-gray-100">
                  {fmt(money(c.days, c.rate))}
                </span>
              </p>
            )}
          </div>
        ))}
        {list.length > 0 && (
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Total cover {word} owed:{" "}
            <span className="font-semibold text-gray-900 dark:text-gray-100">
              {fmt(list.reduce((s, c) => s + money(c.days, c.rate), 0))}
            </span>
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Allocations"
        subtitle="Monthly route coverage — who worked what and what they're owed"
        actions={
          <button className="btn-primary" onClick={openAdd}>
            + Add allocation
          </button>
        }
      />

      {/* Filters */}
      <div className="toolbar">
        <select
          className="input w-36"
          value={monthF}
          onChange={(e) => {
            const v = Number(e.target.value);
            setMonthF(v);
            localStorage.setItem("alloc_month", v);
          }}
        >
          {MONTHS.map((m, i) => (
            <option key={i} value={i}>
              {m}
            </option>
          ))}
        </select>
        <select
          className="input w-24"
          value={yearF}
          onChange={(e) => {
            const v = Number(e.target.value);
            setYearF(v);
            localStorage.setItem("alloc_year", v);
          }}
        >
          {YEARS.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        {filtered.length > 0 && (
          <div className="w-full sm:w-auto sm:ml-auto flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <span className="text-gray-500 dark:text-gray-400">
              Regular staff:{" "}
              <span className="font-semibold text-gray-900 dark:text-gray-100">
                {fmt(totalRegular)}
              </span>
            </span>
            <span className="text-gray-500 dark:text-gray-400">
              Cover staff:{" "}
              <span className="font-semibold text-gray-900 dark:text-gray-100">
                {fmt(totalCover)}
              </span>
            </span>
            <span className="text-gray-500 dark:text-gray-400">
              Total owed:{" "}
              <span className="font-semibold text-green-700 dark:text-green-400">
                {fmt(totalOwed)}
              </span>
            </span>
          </div>
        )}
      </div>

      <div className="page-body !space-y-0">
        {filtered.length === 0 ? (
          <EmptyState
            icon="📋"
            title={`No allocations for ${MONTHS[monthF]} ${yearF}`}
            description="Add an allocation for each route to track who worked what days and what they're owed."
            action={
              <button className="btn-primary" onClick={openAdd}>
                Add first allocation
              </button>
            }
          />
        ) : (
          <>
            {/* Phones: one card per route */}
            <div className="md:hidden space-y-2">
              {filtered.map((a) => {
                const warning = getDaysWarning(a);
                const driverCovers =
                  a.coverEntries?.length > 0
                    ? a.coverEntries.filter((c) => !isPaCover(c))
                    : a.tempDays > 0
                      ? [
                          {
                            staffId: a.tempStaffId,
                            staffName: a.tempStaffName,
                            days: a.tempDays,
                            rate: a.tempRate,
                            amount: a.tempAmount,
                          },
                        ]
                      : [];
                const paCovers = (a.coverEntries || []).filter(isPaCover);
                const extras = (a.additiveEntries || []).filter(
                  (x) => Number(x.amount) > 0,
                );
                const line = (key, who, detail, amount) => (
                  <div key={key} className="flex justify-between gap-3">
                    <span className="min-w-0 text-gray-600 dark:text-gray-400">
                      <span className="text-gray-900 dark:text-gray-100 font-medium">
                        {who}
                      </span>{" "}
                      · {detail}
                    </span>
                    <span className="flex-shrink-0 text-gray-900 dark:text-gray-100">
                      {fmt(amount)}
                    </span>
                  </div>
                );
                const route = routes.find((r) => r.id === a.routeId);
                return (
                  <div key={a.id} className="card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-gray-100">
                          Route {a.routeNumber.replace(/^route\s+/i, "")}
                          <NoteCount
                            type="route"
                            item={route}
                            month={a.month}
                            year={a.year}
                          />
                        </p>
                        <p className="muted">
                          {a.routeName} · {a.totalDays} days
                        </p>
                        <NotesInline
                          type="route"
                          item={route}
                          month={a.month}
                          year={a.year}
                          compact
                        />
                        {rowFlags(a)}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-base font-semibold text-green-700 dark:text-green-400">
                          {fmt(getAllocTotalCost(a))}
                        </p>
                        <p className="muted">total owed</p>
                      </div>
                    </div>
                    {warning && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                        ⚠ {warning}
                      </p>
                    )}
                    <div className="mt-3 space-y-1 text-xs">
                      {line(
                        "reg",
                        getStaffName(a.regularStaffId),
                        `${a.regularDays}d × ${fmt(a.regularRate)}`,
                        a.regularAmount,
                      )}
                      {driverCovers.map((c, i) =>
                        line(
                          `c${i}`,
                          c.staffName || getStaffName(c.staffId),
                          `${coverTag(c)} ${c.days}d × ${fmt(c.rate)}`,
                          c.amount,
                        ),
                      )}
                      {Number(a.paAmount) > 0 &&
                        line(
                          "pa",
                          a.paStaffName || getStaffName(a.paStaffId),
                          `PA ${a.paDays}d × ${fmt(a.paRate)}`,
                          a.paAmount,
                        )}
                      {paCovers.map((c, i) =>
                        line(
                          `p${i}`,
                          c.staffName || getStaffName(c.staffId),
                          `${coverTag(c)} PA ${c.days}d × ${fmt(c.rate)}`,
                          c.amount,
                        ),
                      )}
                      {extras.map((x, i) =>
                        line(
                          `x${i}`,
                          x.staffName || getStaffName(x.staffId),
                          x.description || "extra",
                          x.amount,
                        ),
                      )}
                    </div>
                    {a.absenceReason && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                        📋 {a.absenceReason}
                      </p>
                    )}
                    <div className="flex gap-1 mt-2 -ml-2">
                      <button className="btn-ghost" onClick={() => openEdit(a)}>
                        Edit
                      </button>
                      <button
                        className="btn-ghost text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                        onClick={() => del(a.id)}
                      >
                        Del
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="card p-4 flex items-center justify-between text-sm font-semibold text-gray-900 dark:text-gray-100">
                <span>Total owed ({filtered.length} routes)</span>
                <span className="text-green-700 dark:text-green-400">
                  {fmt(totalOwed)}
                </span>
              </div>
            </div>

            {/* Tablets and desktop: table */}
            <div className="hidden md:block card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead>
                    <tr className="thead-row">
                      <th className="th">Route</th>
                      <th className="th">Regular staff</th>
                      <th className="th-r">Days</th>
                      <th className="th-r">Rate</th>
                      <th className="th-r">Owed</th>
                      <th className="th" colSpan={3}>
                        Cover drivers
                      </th>
                      <th className="th-r">Extras</th>
                      <th className="th-r">PA owed</th>
                      <th className="th-r">Total owed</th>
                      <th className="th"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {filtered.map((a) => {
                      const warning = getDaysWarning(a);
                      const route = routes.find((r) => r.id === a.routeId);
                      return (
                        <tr key={a.id} className="tr">
                          <td className="td">
                            <p className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-gray-100">
                              Route {a.routeNumber.replace(/^route\s+/i, "")}
                              <NoteCount
                                type="route"
                                item={route}
                                month={a.month}
                                year={a.year}
                              />
                            </p>
                            <p className="muted">{a.routeName}</p>
                            <NotesInline
                              type="route"
                              item={route}
                              month={a.month}
                              year={a.year}
                              compact
                            />
                            {warning && (
                              <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                                ⚠ {warning}
                              </p>
                            )}
                            {rowFlags(a)}
                          </td>
                          <td className="td">
                            <p className="text-sm text-gray-900 dark:text-gray-100">
                              {getStaffName(a.regularStaffId)}
                            </p>
                            {/* The route's days, not this driver's — say whose */}
                            <p className="muted">
                              {a.regularDays === a.totalDays
                                ? `All ${a.totalDays} days`
                                : !a.regularDays && a.totalDays > 0
                                  ? `Away all month — covers did the route's ${a.totalDays} days`
                                  : `${a.regularDays} of the route's ${a.totalDays} days`}
                            </p>
                            {a.absenceReason && (
                              <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                                📋 {a.absenceReason}
                              </p>
                            )}
                          </td>
                          <td className="td-r text-gray-700 dark:text-gray-300">
                            {a.regularDays}
                          </td>
                          <td className="td-r text-gray-500 dark:text-gray-400">
                            {fmt(a.regularRate)}
                            {Math.abs(
                              a.regularDays * a.regularRate - a.regularAmount,
                            ) > 0.01 && (
                              <span className="text-[10px] text-blue-500 dark:text-blue-400 ml-1">
                                split
                              </span>
                            )}
                          </td>
                          <td className="td-r font-medium text-gray-900 dark:text-gray-100">
                            {fmt(a.regularAmount)}
                          </td>
                          <td className="td" colSpan={3}>
                            {(() => {
                              const entries =
                                a.coverEntries?.length > 0
                                  ? a.coverEntries.filter((c) => !isPaCover(c))
                                  : a.tempDays > 0
                                    ? [
                                        {
                                          staffId: a.tempStaffId,
                                          staffName: a.tempStaffName,
                                          days: a.tempDays,
                                          rate: a.tempRate,
                                          amount: a.tempAmount,
                                        },
                                      ]
                                    : [];
                              if (entries.length === 0)
                                return <span className="muted">—</span>;
                              return (
                                <div className="space-y-1">
                                  {entries.map((c, i) => (
                                    <div
                                      key={i}
                                      className="flex items-center gap-2 text-xs"
                                    >
                                      <span className="text-gray-700 dark:text-gray-300 font-medium min-w-0 truncate">
                                        {c.staffName || getStaffName(c.staffId)}
                                      </span>
                                      <span className="text-gray-400 dark:text-gray-500 flex-shrink-0">
                                        {c.kind || c.priced
                                          ? `${coverTag(c)} · `
                                          : ""}
                                        {c.days}d × {fmt(c.rate)}
                                      </span>
                                      <span className="text-gray-700 dark:text-gray-300 font-medium flex-shrink-0">
                                        {fmt(c.amount)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="td-r text-gray-700 dark:text-gray-300">
                            {(() => {
                              const entries = (a.additiveEntries || []).filter(
                                (e) => Number(e.amount) > 0,
                              );
                              const total = entries.reduce(
                                (s, e) => s + (Number(e.amount) || 0),
                                0,
                              );
                              return total > 0 ? (
                                <div>
                                  <div className="font-medium">
                                    {fmt(total)}
                                  </div>
                                  {entries.map((e, i) => (
                                    <div
                                      key={i}
                                      className="text-[10px] text-gray-400 dark:text-gray-500 truncate max-w-[80px]"
                                    >
                                      {e.description}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="muted">—</span>
                              );
                            })()}
                          </td>
                          <td className="td-r text-gray-700 dark:text-gray-300">
                            {(() => {
                              const paCovers = (a.coverEntries || []).filter(
                                isPaCover,
                              );
                              const total =
                                (Number(a.paAmount) || 0) +
                                paCovers.reduce(
                                  (s, c) => s + (Number(c.amount) || 0),
                                  0,
                                );
                              if (total <= 0)
                                return <span className="muted">—</span>;
                              return (
                                <div>
                                  <div className="font-medium">
                                    {fmt(total)}
                                  </div>
                                  {paCovers.map((c, i) => (
                                    <div
                                      key={i}
                                      className="text-[10px] text-gray-400 dark:text-gray-500 whitespace-nowrap"
                                    >
                                      {coverTag(c)}:{" "}
                                      {c.staffName || getStaffName(c.staffId)}{" "}
                                      {c.days}d
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="td-r font-semibold text-green-700 dark:text-green-400">
                            {fmt(getAllocTotalCost(a))}
                          </td>
                          <td className="td">
                            <div className="flex gap-1">
                              <button
                                className="btn-ghost"
                                onClick={() => openEdit(a)}
                              >
                                Edit
                              </button>
                              <button
                                className="btn-ghost text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                                onClick={() => del(a.id)}
                              >
                                Del
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="tfoot-row">
                      <td
                        className="td font-bold text-gray-900 dark:text-gray-100"
                        colSpan={4}
                      >
                        Total
                      </td>
                      <td className="td-r font-semibold">
                        {fmt(totalRegular)}
                      </td>
                      <td colSpan={3} />
                      <td />
                      <td />
                      <td className="td-r font-bold text-green-700 dark:text-green-400">
                        {fmt(totalOwed)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {showModal && (
        <Modal
          title={editing ? "Edit allocation" : "Add allocation"}
          onClose={close}
          size="lg"
        >
          <div className="space-y-4">
            <FormGrid cols={3}>
              <FormField label="Route *">
                <select
                  className="input"
                  value={form.routeId}
                  onChange={handleRouteChange}
                >
                  <option value="">Select route…</option>
                  {routes
                    .filter((r) => r.active)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        Route {r.number.replace(/^route\s+/i, "")} — {r.name}
                      </option>
                    ))}
                </select>
              </FormField>
              <FormField label="Month">
                <select
                  className="input"
                  value={form.month}
                  onChange={handlePeriodChange("month")}
                  disabled={!!editing && daysLocked}
                >
                  {MONTHS.map((m, i) => (
                    <option key={i} value={i}>
                      {m}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Year">
                <select
                  className="input"
                  value={form.year}
                  onChange={handlePeriodChange("year")}
                  disabled={!!editing && daysLocked}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </FormField>
            </FormGrid>

            {daysLocked && (
              <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-3 text-sm space-y-1.5">
                <p className="text-blue-900 dark:text-blue-200">
                  👥 Who worked and how many days come from the{" "}
                  <b>Attendance register</b>, where each day is recorded. Rates,
                  extras and notes can be changed here.
                </p>
                <button
                  type="button"
                  className="text-blue-700 dark:text-blue-300 underline text-xs"
                  onClick={openAttendance}
                >
                  Change who drove on Attendance →
                </button>
                {formDrift.length > 0 && (
                  <div className="pt-1.5 border-t border-blue-200 dark:border-blue-800">
                    <p className="text-amber-800 dark:text-amber-300 text-xs">
                      ⚠ Attendance has changed since this allocation was made:{" "}
                      {formDrift
                        .map(
                          (d) =>
                            `${d.role === "total" ? "Days run" : d.name || staff.find((x) => x.id === d.staffId)?.name || "Driver"} ${d.from} → ${d.to}`,
                        )
                        .join(" · ")}
                    </p>
                    <button
                      type="button"
                      className="btn-secondary text-xs mt-1"
                      onClick={refreshFromAttendance}
                    >
                      Use attendance figures
                    </button>
                  </div>
                )}
              </div>
            )}

            <FormField
              label="Total days invoiced"
              hint="Must match the invoice for this route"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <input
                  className="input w-32"
                  type="number"
                  min="0"
                  value={form.totalDays}
                  onChange={f("totalDays")}
                  disabled={daysLocked}
                  placeholder="22"
                />
                {form.routeId &&
                  (() => {
                    const split = getAttendanceSplit(
                      form.routeId,
                      Number(form.month),
                      Number(form.year),
                    );
                    const total = Object.values(split).reduce(
                      (s, v) => s + v.days,
                      0,
                    );
                    return total > 0 ? (
                      <span className="text-xs text-blue-600 dark:text-blue-400">
                        📋 {total} days in attendance register
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        No attendance records for this period
                      </span>
                    );
                  })()}
              </div>
            </FormField>

            {/* Regular staff */}
            <div className="pt-3 border-t border-gray-100 dark:border-gray-700">
              <p className="label mb-3">Regular staff</p>
              <FormGrid cols={3}>
                <FormField label="Staff member *">
                  <select
                    className="input"
                    value={form.regularStaffId}
                    onChange={handleRegularStaffChange}
                    disabled={daysLocked}
                  >
                    <option value="">Select…</option>
                    {pickStaff(drivers, form.regularStaffId).map((s) => (
                      <option key={s.id} value={s.id}>
                        {staffLabel(s)}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Days worked">
                  <input
                    className="input"
                    type="number"
                    min="0"
                    value={form.regularDays}
                    onChange={f("regularDays")}
                    disabled={daysLocked}
                    placeholder="0"
                  />
                </FormField>
                <FormField label="Rate (£/day)">
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    value={form.regularRate}
                    onChange={f("regularRate")}
                    placeholder="90.00"
                  />
                </FormField>
              </FormGrid>
              {form.regularDays && form.regularRate && (
                <div className="mt-2 space-y-2">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Regular owed:{" "}
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {fmt(
                        form.regularAmount &&
                          Math.abs(
                            form.regularAmount -
                              Number(form.regularDays) *
                                Number(form.regularRate),
                          ) > 0.01
                          ? form.regularAmount
                          : Number(form.regularDays) * Number(form.regularRate),
                      )}
                    </span>
                    {form.regularAmount &&
                      Math.abs(
                        form.regularAmount -
                          Number(form.regularDays) * Number(form.regularRate),
                      ) > 0.01 && (
                        <span className="text-xs text-blue-500 dark:text-blue-400 ml-2">
                          † rate split applied
                        </span>
                      )}
                  </p>
                  {form.hasRateSplit && (
                    <div className="p-3 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-lg space-y-2">
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                        ⚠ Day-specific rate split — enter correct total owed
                      </p>
                      <p className="text-xs text-amber-600 dark:text-amber-500">
                        e.g. 12d × £90 + 8d × £100 = £1,880.00
                      </p>
                      <div className="flex items-center gap-3">
                        <label className="text-xs text-gray-600 dark:text-gray-400 flex-shrink-0">
                          Actual owed (£)
                        </label>
                        <input
                          className="input w-36"
                          type="number"
                          step="0.01"
                          value={
                            form.regularAmount &&
                            Math.abs(
                              form.regularAmount -
                                Number(form.regularDays) *
                                  Number(form.regularRate),
                            ) > 0.01
                              ? form.regularAmount
                              : ""
                          }
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              regularAmount: parseFloat(e.target.value) || 0,
                            }))
                          }
                          placeholder={fmt(
                            Number(form.regularDays) * Number(form.regularRate),
                          ).replace("£", "")}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
              {Number(form.regularDays) < Number(form.totalDays) &&
                Number(form.totalDays) > 0 && (
                  <FormField
                    label="Reason for absence / reduced days"
                    hint="e.g. Holiday week 2, sickness 3 days"
                  >
                    <input
                      className="input"
                      value={form.absenceReason}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          absenceReason: e.target.value,
                        }))
                      }
                      placeholder="e.g. Annual leave 22–26 Apr, covered by temp"
                    />
                  </FormField>
                )}
            </div>

            {/* Cover drivers — multiple */}
            <div className="pt-3 border-t border-gray-100 dark:border-gray-700">
              {renderCoverList("driver")}
            </div>

            {/* Additive band pay */}
            {(form.additiveEntries || []).length > 0 && (
              <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
                <div>
                  <p className="label">Additive band pay</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                    Extra pay for additional service runs — enter days manually
                  </p>
                </div>
                {(form.additiveEntries || []).map((e, i) => (
                  <div
                    key={e.id || i}
                    className="p-3 bg-blue-50 dark:bg-blue-900/10 rounded-lg border border-blue-100 dark:border-blue-800 space-y-2"
                  >
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                      + {e.description}
                    </p>
                    <FormGrid cols={3}>
                      <FormField label="Driver">
                        <select
                          className="input text-sm"
                          value={e.staffId}
                          onChange={(ev) => {
                            const s = staff.find(
                              (x) => x.id === ev.target.value,
                            );
                            setForm((p) => ({
                              ...p,
                              additiveEntries: p.additiveEntries.map((x, j) =>
                                j === i
                                  ? {
                                      ...x,
                                      staffId: ev.target.value,
                                      staffName: s?.name || "",
                                    }
                                  : x,
                              ),
                            }));
                          }}
                        >
                          <option value="">Select driver…</option>
                          {pickStaff(drivers, e.staffId).map((s) => (
                            <option key={s.id} value={s.id}>
                              {staffLabel(s)}
                            </option>
                          ))}
                        </select>
                      </FormField>
                      <FormField label="Days">
                        <input
                          className="input text-sm"
                          type="number"
                          min="0"
                          step="0.5"
                          value={e.days}
                          onChange={(ev) => {
                            const days = ev.target.value;
                            const amount =
                              Math.round(
                                (Number(days) || 0) *
                                  (Number(e.rate) || 0) *
                                  100,
                              ) / 100;
                            setForm((p) => ({
                              ...p,
                              additiveEntries: p.additiveEntries.map((x, j) =>
                                j === i ? { ...x, days, amount } : x,
                              ),
                            }));
                          }}
                          placeholder="0"
                        />
                      </FormField>
                      <FormField
                        label="Rate (£/day)"
                        hint="What you pay the driver"
                      >
                        <input
                          className="input text-sm"
                          type="number"
                          step="0.01"
                          value={e.rate}
                          onChange={(ev) => {
                            const rate = ev.target.value;
                            const amount =
                              Math.round(
                                (Number(e.days) || 0) *
                                  (Number(rate) || 0) *
                                  100,
                              ) / 100;
                            setForm((p) => ({
                              ...p,
                              additiveEntries: p.additiveEntries.map((x, j) =>
                                j === i ? { ...x, rate, amount } : x,
                              ),
                            }));
                          }}
                          placeholder="0.00"
                        />
                      </FormField>
                    </FormGrid>
                    {e.days && e.rate && (
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Extra pay:{" "}
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                          {fmt(Number(e.days) * Number(e.rate))}
                        </span>
                      </p>
                    )}
                  </div>
                ))}
                {(form.additiveEntries || []).some(
                  (e) => Number(e.days) > 0,
                ) && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Total additive pay:{" "}
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {fmt(
                        (form.additiveEntries || []).reduce(
                          (s, e) =>
                            s + (Number(e.days) || 0) * (Number(e.rate) || 0),
                          0,
                        ),
                      )}
                    </span>
                  </p>
                )}
              </div>
            )}

            {/* PA section */}
            {(() => {
              const route = getRoute(form.routeId);
              if (!route?.primaryPAId && !form.paStaffId) return null;
              const pas = staff.filter(
                (s) => s.type === "pa" || s.type === "driver_pa",
              );
              return (
                <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
                  <p className="label">PA (Personal Assistant)</p>
                  <FormGrid cols={3}>
                    <FormField label="PA staff member">
                      <select
                        className="input"
                        value={form.paStaffId}
                        disabled={daysLocked}
                        onChange={(e) => {
                          const s = staff.find((x) => x.id === e.target.value);
                          setForm((p) => ({
                            ...p,
                            paStaffId: e.target.value,
                            paStaffName: s?.name || "",
                          }));
                        }}
                      >
                        <option value="">No PA</option>
                        {pickStaff(pas, form.paStaffId).map((s) => (
                          <option key={s.id} value={s.id}>
                            {staffLabel(s)}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Days worked">
                      <input
                        className="input"
                        type="number"
                        min="0"
                        step="0.5"
                        value={form.paDays}
                        disabled={daysLocked}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, paDays: e.target.value }))
                        }
                        placeholder="0"
                      />
                    </FormField>
                    <FormField label="Rate (£/day)" hint="What you pay the PA">
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        value={form.paRate}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, paRate: e.target.value }))
                        }
                        placeholder="0.00"
                      />
                    </FormField>
                  </FormGrid>
                  {form.paDays && form.paRate && (
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      PA owed:{" "}
                      <span className="font-semibold text-gray-900 dark:text-gray-100">
                        {fmt(Number(form.paDays) * Number(form.paRate))}
                      </span>
                    </p>
                  )}
                  {renderCoverList("pa")}
                </div>
              );
            })()}

            {/* Days validation — drivers and PA checked separately */}
            {form.totalDays &&
              Number(form.regularDays) > 0 &&
              (() => {
                const total = Number(form.totalDays);
                const driverSplit =
                  Number(form.regularDays) + sumDays(form.coverEntries);
                // A route with a PA needs a PA every day it runs
                const hasPA = !!(
                  form.paStaffId ||
                  (form.paCoverEntries || []).length ||
                  getRoute(form.routeId)?.primaryPAId
                );
                const paSplit =
                  (Number(form.paDays) || 0) + sumDays(form.paCoverEntries);
                const problems = [];
                if (driverSplit !== total)
                  problems.push(
                    `Driver days (${driverSplit}) don't match total (${total}). Regular + cover drivers should equal the total days invoiced.`,
                  );
                if (hasPA && paSplit !== total)
                  problems.push(
                    `PA days (${paSplit}) don't match total (${total}). This route needs a PA every day — add a cover PA or adjust the days.`,
                  );
                if (problems.length)
                  return (
                    <div className="alert-warn text-sm text-amber-700 dark:text-amber-400 space-y-1">
                      {problems.map((t, i) => (
                        <p key={i}>⚠ {t}</p>
                      ))}
                    </div>
                  );
                return (
                  <div className="alert-success text-sm text-green-700 dark:text-green-400">
                    ✓ Days add up correctly — drivers {driverSplit} of {total}
                    {hasPA ? `, PA ${paSplit} of ${total}` : ""}
                  </div>
                );
              })()}

            <FormField label="Notes">
              <textarea
                className="input"
                rows={2}
                value={form.notes}
                onChange={f("notes")}
                placeholder="e.g. Driver was on holiday week 2"
              />
            </FormField>
          </div>

          <ModalFooter>
            <button className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button className="btn-primary" onClick={save}>
              Save allocation
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
