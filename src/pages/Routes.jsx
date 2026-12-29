import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import Badge from "../components/Badge";
import EmptyState from "../components/EmptyState";
import RunTimes, { RunTimesFields } from "../components/RunTimes";
import CanItJoin from "../components/CanItJoin";
import { runTimesProblem, runTimesText, tidyRunTimes } from "../lib/runTimes";
import { clashText, clashesOf } from "../lib/joinRoutes";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import {
  uid,
  fmt,
  cleanNum,
  MONTHS_SHORT,
  pickStaff,
  staffLabel,
  routeRunDatesLabel,
} from "../lib/utils";
import { calcAllocation, routeMonthRecords } from "../lib/allocationCalc";
import DocumentUploader from "../components/DocumentUploader";
import NoteCount from "../components/NoteCount";

const EMPTY = {
  number: "",
  name: "",
  poNumber: "",
  school: "",
  primaryDriverId: "",
  primaryPAId: "",
  dailyRate: "",
  driverDailyRate: "",
  paDailyRate: "",
  paPayRate: "",
  active: true,
  suspended: false,
  notes: "",
  rateBands: [],
  documents: [],
  operationalDays: [1, 2, 3, 4, 5],
  clientId: "",

  bookedOn: "",
  firstRunDay: "",
  lastRunDay: "",
  splitFromId: "",
  splitDate: "",
  splitStaff: false,
  pmDriverId: "",
  pmPaId: "",
  amDriverRate: "",
  pmDriverRate: "",
  amPaRate: "",
  pmPaRate: "",
};

// AM + PM pay for routes with different PM staff ("" when neither is set)
const splitTotal = (am, pm) => {
  const n = (v) => (v === "" || v == null ? null : Number(v) || 0);
  if (n(am) == null && n(pm) == null) return "";
  return String(Math.round(((n(am) || 0) + (n(pm) || 0)) * 100) / 100);
};

export default function Routes() {
  const {
    routes,
    setRoutes,
    staff,
    poHistory,
    setPoHistory,
    billingRecipients,
    staffLicences,
    staffTraining,
    invoiceHolds,
    allocations = [],
    setAllocations,
    attendance = [],
    setAttendance,
    monthCloses = [],
    invoices = [],
    pupils = [],
  } = useApp();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [search, setSearch] = useState("");
  const [showTimes, setShowTimes] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  // Opens on Active; remembers the last choice on this device
  const [filter, setFilter] = useState(
    () => localStorage.getItem("routes_filter") || "active",
  );
  const [showPOModal, setShowPOModal] = useState(false);
  const [poRoute, setPoRoute] = useState(null);
  const [poForm, setPoForm] = useState({
    poNumber: "",
    startDate: "",
    endDate: "",
    notes: "",
  });

  const navigate = useNavigate();

  const showConfirm = useConfirm();

  const drivers = staff.filter(
    (s) => s.type === "driver" || s.type === "driver_pa",
  );
  const pas = staff.filter((s) => s.type === "pa" || s.type === "driver_pa");

  const openAdd = () => {
    const defaultR =
      billingRecipients.find((r) => r.isDefault && r.active) ||
      billingRecipients.find((r) => r.active) ||
      null;
    setForm({ ...EMPTY, clientId: defaultR?.id || "" });
    setEditing(null);
    setShowModal(true);
  };
  const openEdit = (r) => {
    setForm({
      ...r,
      dailyRate: r.dailyRate || "",
      driverDailyRate: r.driverDailyRate || "",
      paDailyRate: r.paDailyRate || "",
      paPayRate: r.paPayRate || "",
      rateBands: r.rateBands || [],
      suspended: r.suspended || false,
      documents: r.documents || [],
      operationalDays: r.operationalDays || [1, 2, 3, 4, 5],
      splitStaff: r.splitStaff || false,
      pmDriverId: r.pmDriverId || "",
      pmPaId: r.pmPaId || "",
      amDriverRate: r.amDriverRate ?? "",
      pmDriverRate: r.pmDriverRate ?? "",
      amPaRate: r.amPaRate ?? "",
      pmPaRate: r.pmPaRate ?? "",
    });
    setEditing(r);
    setShowModal(true);
  };
  const close = () => {
    setShowModal(false);
    setEditing(null);
    setSplitOf(null);
  };

  // ── Split a route ─────────────────────────────────────────────────────────
  // The council splits one route into two from a date (e.g. two schools on
  // one run become two runs). The original keeps its number and history; the
  // new route is added with the split date as its first run day. The form is
  // the Add route form, filled in from the original.
  const [splitOf, setSplitOf] = useState(null);
  const [splitForm, setSplitForm] = useState({});
  const openSplit = (r) => {
    const keep = (v) => (v == null || v === 0 ? "" : v);
    setForm({
      ...EMPTY,
      school: r.school || "",
      poNumber: r.poNumber || "",
      clientId: r.clientId || "",
      primaryDriverId: r.primaryDriverId || "",
      primaryPAId: r.primaryPAId || "",
      dailyRate: keep(r.dailyRate),
      driverDailyRate: keep(r.driverDailyRate),
      paDailyRate: keep(r.paDailyRate),
      paPayRate: keep(r.paPayRate),
      operationalDays: r.operationalDays || [1, 2, 3, 4, 5],
      splitStaff: r.splitStaff || false,
      pmDriverId: r.pmDriverId || "",
      pmPaId: r.pmPaId || "",
      amDriverRate: r.amDriverRate ?? "",
      pmDriverRate: r.pmDriverRate ?? "",
      amPaRate: r.amPaRate ?? "",
      pmPaRate: r.pmPaRate ?? "",
      lastRunDay: r.lastRunDay || "",
    });
    setSplitForm({
      date: "",
      dailyRate: keep(r.dailyRate),
      driverDailyRate: keep(r.driverDailyRate),
      paDailyRate: keep(r.paDailyRate),
      paPayRate: keep(r.paPayRate),
      lastRunDay: r.lastRunDay || "",
    });
    setEditing(null);
    setSplitOf(r);
    setShowModal(true);
  };
  const sf = (k) => (e) => {
    const v = e.target.value;
    setSplitForm((p) => ({ ...p, [k]: v }));
    // The split date is the new route's first run day
    if (k === "date") setForm((p) => ({ ...p, firstRunDay: v }));
  };
  const shortDay = (k) =>
    new Date(`${k}T12:00:00`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  // The original route after a split: a rate band from the split date when
  // its rates change, and its last run day when it stops
  const splitUpdate = (orig, sp) => {
    const n = (v) => (v === "" || v == null ? 0 : Number(v) || 0);
    const changed =
      n(sp.dailyRate) !== n(orig.dailyRate) ||
      n(sp.driverDailyRate) !== n(orig.driverDailyRate) ||
      (orig.primaryPAId &&
        (n(sp.paDailyRate) !== n(orig.paDailyRate) ||
          n(sp.paPayRate) !== n(orig.paPayRate)));
    // No band if it stops before the split date anyway
    const runsAfter = !sp.lastRunDay || sp.lastRunDay >= sp.date;
    const band =
      changed && runsAfter
        ? {
            id: Date.now(),
            description: `From ${shortDay(sp.date)} (split)`,
            isAdditive: false,
            effectiveFrom: sp.date,
            dayOfWeek: [],
            wsccRate: n(sp.dailyRate),
            driverRate: n(sp.driverDailyRate),
            ...(orig.primaryPAId
              ? { wsccPaRate: n(sp.paDailyRate), paRate: n(sp.paPayRate) }
              : {}),
          }
        : null;
    return {
      ...orig,
      rateBands: [...(orig.rateBands || []), ...(band ? [band] : [])],
      lastRunDay: sp.lastRunDay || orig.lastRunDay || "",
    };
  };
  // Days already marked on the original after it stopped belong to the new
  // route (the run carried on under the new number) — offer to move them
  const offerMoveDays = async (orig, added) => {
    if (!orig.lastRunDay) return;
    const recs = attendance.filter(
      (a) =>
        a.routeId === orig.id &&
        a.date > orig.lastRunDay &&
        a.date >= added.firstRunDay,
    );
    if (!recs.length) return;
    const first = recs.map((a) => a.date).sort()[0];
    const ok = await showConfirm({
      title: `Move ${recs.length} day${recs.length !== 1 ? "s" : ""} to Route ${added.number}?`,
      message: `Route ${cleanNum(orig.number)} has ${recs.length} day${recs.length !== 1 ? "s" : ""} marked after its last run day (from ${shortDay(first)}). If that work was Route ${added.number}'s, move ${recs.length !== 1 ? "them" : "it"} there — drivers, PAs and prices stay as they are. Allocations for those months will need updating.`,
      type: "info",
      confirmLabel: "Move them",
      cancelLabel: "Leave them",
    });
    if (!ok) return;
    const ids = new Set(recs.map((a) => a.id));
    const saved = await setAttendance(
      attendance.map((a) =>
        ids.has(a.id)
          ? { ...a, routeId: added.id, routeNumber: added.number }
          : a,
      ),
    );
    if (saved)
      toast.success(
        `${recs.length} day${recs.length !== 1 ? "s" : ""} moved to Route ${added.number}.`,
      );
  };
  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  // After a new PO or rate: if this route has months on hold, offer to go
  // and invoice them (Invoices → Not invoiced, just this route). Holds are
  // only released when each invoice is actually generated.
  // ── B-24: a new driver or PA rate → offer to update allocations ─────────
  // Allocations keep the rate they were made with. When the route's rate
  // changes, open (not closed) months still on the old rate are offered the
  // new one. Rates you'd already changed by hand aren't touched.
  const offerRateUpdate = async (before, route) => {
    const oldD = Number(before.driverDailyRate) || 0;
    const newD = Number(route.driverDailyRate) || 0;
    const oldP = Number(before.paPayRate) || 0;
    const newP = Number(route.paPayRate) || 0;
    const dChanged = oldD !== newD;
    const pChanged = oldP !== newP && !!route.primaryPAId;
    if (!dChanged && !pChanged) return;
    const closed = (a) =>
      monthCloses.some(
        (c) =>
          c.status === "closed" && c.month === a.month && c.year === a.year,
      );
    const onOld = (a) =>
      (dChanged &&
        (Number(a.regularRate) === oldD ||
          (a.coverEntries || []).some(
            (c) => c.role !== "pa" && Number(c.rate) === oldD,
          ))) ||
      (pChanged &&
        (Number(a.paRate) === oldP ||
          (a.coverEntries || []).some(
            (c) => c.role === "pa" && Number(c.rate) === oldP,
          )));
    const mine = allocations.filter((a) => a.routeId === route.id && onOld(a));
    const open = mine.filter((a) => !closed(a));
    if (!open.length) return;
    const months = open
      .map((a) => `${MONTHS_SHORT[a.month]} ${a.year}`)
      .join(", ");
    const changes = [
      dChanged && `driver ${fmt(oldD)} → ${fmt(newD)}`,
      pChanged && `PA ${fmt(oldP)} → ${fmt(newP)}`,
    ]
      .filter(Boolean)
      .join(", ");
    const yes = await showConfirm({
      title: `Update ${open.length} allocation${open.length !== 1 ? "s" : ""} to the new rate?`,
      message: `Route ${cleanNum(route.number)}: ${changes}. ${months} still use${open.length === 1 ? "s" : ""} the old rate.${mine.length > open.length ? " Closed months are left as they are." : ""} Rates you changed by hand on an allocation aren't touched.`,
      type: "info",
      confirmLabel: "Update allocations",
    });
    if (!yes) return;
    const r2 = (n) => Math.round(n * 100) / 100;
    const ids = new Set(open.map((a) => a.id));
    const next = allocations.map((a) => {
      if (!ids.has(a.id)) return a;
      const u = { ...a };
      if (dChanged && Number(a.regularRate) === oldD) {
        u.regularRate = newD;
        // Rate bands: work the regular pay out again from attendance
        const calc = a.hasRateSplit
          ? calcAllocation({
              route,
              records: routeMonthRecords(attendance, route, a.month, a.year),
              month: a.month,
              year: a.year,
            })
          : null;
        u.regularAmount =
          calc && calc.regularStaffId === a.regularStaffId
            ? calc.regularAmount
            : r2((Number(a.regularDays) || 0) * newD);
      }
      if (pChanged && Number(a.paRate) === oldP) {
        u.paRate = newP;
        u.paAmount = r2((Number(a.paDays) || 0) * newP);
      }
      u.coverEntries = (a.coverEntries || []).map((c) => {
        const isPa = c.role === "pa";
        const from = isPa ? oldP : oldD;
        const to = isPa ? newP : newD;
        if (!(isPa ? pChanged : dChanged) || Number(c.rate) !== from) return c;
        return { ...c, rate: to, amount: r2((Number(c.days) || 0) * to) };
      });
      const first = u.coverEntries.find((c) => c.role !== "pa");
      u.tempRate = first?.rate || 0;
      u.tempAmount = first?.amount || 0;
      return u;
    });
    const ok = await setAllocations(next, {
      action: "update",
      label: `Allocations moved to new rate — Route ${cleanNum(route.number)} (${months}): ${changes}`,
    });
    if (ok !== false) toast.success("Allocations updated to the new rate.");
  };

  const offerHeldMonths = async (route, what) => {
    const held = invoiceHolds
      .filter((h) => h.routeId === route.id && h.status === "on_hold")
      .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));
    if (held.length === 0) return;
    const list = held
      .map((h) => `${MONTHS_SHORT[h.month]} ${h.year}`)
      .join(", ");
    const n = held.length;
    const ok = await showConfirm({
      title: `Route ${cleanNum(route.number)} has ${n} month${n === 1 ? "" : "s"} on hold`,
      message: `✓ The ${what} is saved. ${list} ${n === 1 ? "is" : "are"} waiting to be invoiced — invoice ${n === 1 ? "it" : "them"} now, or later from Invoices → Not invoiced.`,
      type: "info",
      confirmLabel: "Invoice now",
      cancelLabel: "Later",
    });
    if (ok) navigate("/invoices", { state: { holdRouteId: route.id } });
  };

  const save = async () => {
    const missing = [
      !form.number && "Route number",
      !form.name && "Route name",
    ].filter(Boolean);
    if (missing.length) {
      toast.error(`Please fill in: ${missing.join(", ")}`);
      return;
    }
    const duplicate = routes.find(
      (r) => r.number === form.number && r.id !== editing?.id,
    );
    if (duplicate) {
      toast.error(
        `Route number ${form.number} already exists (${duplicate.name}). Please use a different number.`,
      );
      return;
    }
    if (splitOf) {
      const d = splitForm.date;
      if (!d) {
        toast.error("Enter the split date — the new route's first run day.");
        return;
      }
      if (splitOf.firstRunDay && d <= splitOf.firstRunDay) {
        toast.error(
          `The split date must be after Route ${cleanNum(splitOf.number)}'s first run day.`,
        );
        return;
      }
      if (
        splitForm.lastRunDay &&
        splitOf.firstRunDay &&
        splitForm.lastRunDay < splitOf.firstRunDay
      ) {
        toast.error(
          `Route ${cleanNum(splitOf.number)}'s last run day is before its first run day.`,
        );
        return;
      }
    }
    // A band that replaces the rates needs a start date or weekdays —
    // without either it's never used (pay or invoices)
    const vague = (form.rateBands || []).find(
      (b) => !b.isAdditive && !b.effectiveFrom && !b.dayOfWeek?.length,
    );
    if (vague) {
      toast.error(
        `Band "${vague.description || "untitled"}" needs an "Effective from" date or the days it applies on. For new rates every day, change the route's rates instead.`,
      );
      return;
    }
    if (
      form.firstRunDay &&
      form.lastRunDay &&
      form.lastRunDay < form.firstRunDay
    ) {
      toast.error("The last run day is before the first run day.");
      return;
    }
    if (
      form.bookedOn &&
      form.firstRunDay &&
      form.bookedOn.slice(0, 10) > form.firstRunDay
    ) {
      toast.error("The booked date is after the first run day.");
      return;
    }
    if (!form.primaryDriverId) {
      const ok = await showConfirm({
        title: "No primary driver assigned",
        message:
          "Fill month and auto-generate allocations won't work correctly for this route. Save anyway?",
        type: "warning",
        confirmLabel: "Save anyway",
      });
      if (!ok) return;
    }
    if (
      form.active &&
      !form.suspended &&
      (!form.dailyRate || parseFloat(form.dailyRate) === 0)
    ) {
      const ok = await showConfirm({
        title: "Contract rate is £0",
        message:
          "Invoices will generate as £0 for this active route. Save anyway?",
        type: "warning",
        confirmLabel: "Save anyway",
      });
      if (!ok) return;
    }
    if (runTimesProblem(form.runTimes)) {
      toast.error(runTimesProblem(form.runTimes));
      return;
    }
    // Someone on two routes they can't both do. Only what's new, so a clash
    // you've already accepted isn't asked about on every save
    const today = new Date().toLocaleDateString("en-CA");
    const known = new Set(
      (editing ? clashesOf(editing, routes, today) : []).map((c) => c.key),
    );
    const clashes = clashesOf(
      {
        ...form,
        id: editing?.id || "",
        active: form.active === true || form.active === "true",
        suspended: form.suspended === true || form.suspended === "true",
      },
      routes,
      today,
    ).filter((c) => !known.has(c.key));
    if (clashes.length) {
      const ok = await showConfirm({
        title: "These routes clash",
        message: `${clashes.map((c) => clashText(c, staff)).join(" ")} Save anyway?`,
        type: "warning",
        confirmLabel: "Save anyway",
      });
      if (!ok) return;
    }
    const record = {
      id: editing?.id || uid(),
      ...form,
      runTimes: tidyRunTimes(form.runTimes),
      number: cleanNum(form.number),
      name: (form.name || "").trim(), // no stray spaces before/after
      dailyRate: parseFloat(form.dailyRate) || 0,
      // Different PM staff: the day pay rates are AM + PM
      driverDailyRate:
        parseFloat(
          (form.splitStaff &&
            splitTotal(form.amDriverRate, form.pmDriverRate)) ||
            form.driverDailyRate,
        ) || 0,
      paDailyRate: form.primaryPAId ? parseFloat(form.paDailyRate) || 0 : 0,
      paPayRate: form.primaryPAId
        ? parseFloat(
            (form.splitStaff && splitTotal(form.amPaRate, form.pmPaRate)) ||
              form.paPayRate,
          ) || 0
        : 0,
      suspended: form.suspended === true || form.suspended === "true",
      rateBands: form.rateBands || [],
      documents: form.documents || [],
      operationalDays: form.operationalDays || [1, 2, 3, 4, 5],
      active: form.active === true || form.active === "true",
      createdAt: editing?.createdAt || Date.now(),
      // When editing, the PO only changes through PO history — keep what's
      // on the route now (it may have just changed via "Change PO")
      poNumber: editing
        ? routes.find((r) => r.id === editing.id)?.poNumber || ""
        : (form.poNumber || "").trim(),
    };
    if (splitOf) {
      record.splitFromId = splitOf.id;
      record.splitDate = splitForm.date;
      record.firstRunDay = splitForm.date;
    }
    // The original route on a split: its new rates from the split date (a
    // rate band) and its last run day, if it stops
    const splitOriginal = splitOf ? splitUpdate(splitOf, splitForm) : null;
    const saved = await setRoutes(
      editing
        ? routes.map((r) => (r.id === editing.id ? record : r))
        : [
            ...routes.map((r) =>
              splitOriginal && r.id === splitOriginal.id ? splitOriginal : r,
            ),
            record,
          ],
    );
    if (!saved) return; // save failed — keep the form open (P0-11f)
    // A PO typed when adding a route starts its PO history
    if (!editing && record.poNumber) {
      setPoHistory([
        ...poHistory,
        {
          id: uid(),
          routeId: record.id,
          routeNumber: record.number,
          poNumber: record.poNumber,
          startDate: new Date().toISOString().split("T")[0],
          endDate: null,
          notes: "Added with the route",
          createdAt: Date.now(),
        },
      ]);
    }
    toast.success(
      splitOf
        ? `Route ${record.number} added, split from Route ${cleanNum(splitOf.number)} on ${shortDay(splitForm.date)}.`
        : editing
          ? "Route updated."
          : "Route saved.",
    );
    close();
    if (splitOriginal) await offerMoveDays(splitOriginal, record);
    if (editing) await offerRateUpdate(editing, record);
    // A new rate may mean held months can now be invoiced (a new PO is
    // offered from PO history)
    if (
      editing &&
      (record.dailyRate !== (Number(editing.dailyRate) || 0) ||
        record.paDailyRate !== (Number(editing.paDailyRate) || 0))
    ) {
      offerHeldMonths(record, "new rate");
    }
  };

  const del = async (id) => {
    const route = routes.find((r) => r.id === id);
    if (!route) return;
    const name = `Route ${cleanNum(route.number || "")}`;

    // B-20: a route with history can't be deleted — its attendance,
    // allocations and invoices would point at nothing. Make it inactive.
    const count = (n, word) => (n ? `${n} ${word}${n !== 1 ? "s" : ""}` : "");
    const history = [
      count(
        attendance.filter((a) => a.routeId === id).length,
        "attendance day",
      ),
      count(allocations.filter((a) => a.routeId === id).length, "allocation"),
      count(
        invoices.filter(
          (i) => cleanNum(i.routeNumber) === cleanNum(route.number),
        ).length,
        "invoice",
      ),
    ].filter(Boolean);
    if (history.length) {
      const yes = await showConfirm({
        title: `${name} has history — make it inactive instead?`,
        message: `It has ${history.join(", ")}. Deleting would leave those pointing at a route that no longer exists. Making it inactive hides it from new months, the register and Fill month, and keeps everything that's already recorded.${route.active ? "" : " It's already inactive."}`,
        type: "warning",
        confirmLabel: route.active ? "Make inactive" : "OK",
      });
      if (yes && route.active) {
        setRoutes(
          routes.map((r) => (r.id === id ? { ...r, active: false } : r)),
          { action: "update", id, label: `${name} made inactive` },
        );
        toast.success(`${name} is now inactive.`);
      }
      return;
    }

    const onRoute = pupils.filter(
      (p) => p.routeId === id && p.status === "active",
    );
    const confirmed = await showConfirm({
      title: `Delete ${name}?`,
      message: `${route.name || ""} will be permanently removed.${onRoute.length ? ` ${onRoute.length} child${onRoute.length !== 1 ? "ren are" : " is"} assigned to it and will need a new route.` : ""}`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (confirmed) {
      setRoutes(
        routes.filter((r) => r.id !== id),
        {
          action: "delete",
          id,
          label: name,
        },
      );
      toast.success("Route deleted.");
    }
  };

  const openPOHistory = (r) => {
    setPoRoute(r);
    setPoForm({
      poNumber: "",
      startDate: new Date().toISOString().split("T")[0],
      endDate: "",
      notes: "",
    });
    setShowPOModal(true);
  };

  const saveNewPO = async () => {
    if (!poForm.poNumber || !poRoute) {
      toast.error("Please fill in: PO number");
      return;
    }
    // Close out current PO in history
    const today = new Date().toISOString().split("T")[0];
    const existing = poHistory.filter((p) => p.routeId === poRoute.id);
    const updated = existing.map((p) =>
      p.endDate ? p : { ...p, endDate: today },
    );
    // Add new PO to history
    const newEntry = {
      id: uid(),
      routeId: poRoute.id,
      routeNumber: poRoute.number,
      poNumber: poForm.poNumber,
      startDate: poForm.startDate,
      endDate: poForm.endDate || null,
      notes: poForm.notes,
      createdAt: Date.now(),
    };
    const otherHistory = poHistory.filter((p) => p.routeId !== poRoute.id);
    const saved = await setPoHistory([...otherHistory, ...updated, newEntry]);
    if (!saved) return; // save failed — keep the form open (P0-11f)
    // Update route's current PO number
    setRoutes(
      routes.map((r) =>
        r.id === poRoute.id ? { ...r, poNumber: poForm.poNumber } : r,
      ),
    );
    setShowPOModal(false);
    offerHeldMonths(poRoute, "new PO");
  };

  const filtered = routes.filter((r) => {
    if (filter === "active" && !r.active) return false;
    if (filter === "inactive" && r.active) return false;
    if (
      search &&
      !r.number.includes(search) &&
      !r.name.toLowerCase().includes(search.toLowerCase())
    )
      return false;
    return true;
  });
  //.sort((a, b) => Number(a.number) - Number(b.number));
  // route number sorting can be tricky if they have different formats, so we'll keep the order as-is for now and rely on users to use consistent numbering

  const getName = (id) => staff.find((s) => s.id === id)?.name || "—";

  const getDriverComplianceStatus = (staffId) => {
    if (!staffId) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysUntil = (dateStr) => {
      if (!dateStr) return null;
      const d = new Date(dateStr);
      d.setHours(0, 0, 0, 0);
      return Math.floor((d - today) / 86400000);
    };
    const lics = staffLicences.filter((l) => l.staffId === staffId);
    const trns = staffTraining.filter((t) => t.staffId === staffId);
    const dates = [
      ...lics.flatMap((l) => [
        l.driverLicenceExpiry,
        l.vehicleLicenceExpiry,
        l.insuranceExpiry,
        l.motExpiry,
      ]),
      ...trns.map((t) => t.expiryDate),
    ].filter(Boolean);
    if (dates.length === 0) return null;
    const days = dates.map(daysUntil).filter((d) => d !== null);
    const worst = Math.min(...days);
    if (worst < 0) return "expired";
    if (worst <= 30) return "critical";
    if (worst <= 60) return "warning";
    return "ok";
  };

  // Driver compliance warning chip — shared by the table and phone cards
  const renderComplianceChip = (driverId) => {
    const status = getDriverComplianceStatus(driverId);
    if (!status || status === "ok") return null;
    return (
      <span
        title={
          status === "expired"
            ? "Driver compliance expired"
            : status === "critical"
              ? "Expiring within 30 days"
              : "Expiring within 60 days"
        }
        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0 ${
          status === "expired"
            ? "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400"
            : status === "critical"
              ? "bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400"
              : "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-500"
        }`}
      >
        {status === "expired"
          ? "⚠ Expired"
          : status === "critical"
            ? "⚠ <30d"
            : "⚠ <60d"}
      </span>
    );
  };

  // Edit / PO / Children / Delete — shared by the table and phone cards
  const renderActions = (r) => (
    <>
      <button className="btn-ghost" onClick={() => openEdit(r)}>
        Edit
      </button>
      <button
        className="btn-ghost text-blue-500 dark:text-blue-400"
        onClick={() => openPOHistory(r)}
      >
        PO
      </button>
      <button
        className="btn-ghost text-purple-500 dark:text-purple-400"
        onClick={() => navigate(`/routes/${r.id}/children`)}
      >
        Children
      </button>
      <button
        className="btn-ghost text-teal-600 dark:text-teal-400"
        title="The council split this route into two from a date"
        onClick={() => openSplit(r)}
      >
        Split
      </button>
      <button className="btn-delete" onClick={() => del(r.id)}>
        Delete
      </button>
    </>
  );

  const marginOf = (r) =>
    r.dailyRate && r.driverDailyRate
      ? r.dailyRate +
        (r.paDailyRate || 0) -
        (r.driverDailyRate + (r.paPayRate || 0))
      : null;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Routes"
        subtitle={`${routes.filter((r) => r.active).length} active routes`}
        actions={
          <>
            <button
              className="btn-secondary"
              onClick={() => setShowTimes(true)}
            >
              🕗 Run times
            </button>
            <button className="btn-secondary" onClick={() => setShowJoin(true)}>
              🔗 Can it join?
            </button>
            <button className="btn-primary" onClick={openAdd}>
              + Add route
            </button>
          </>
        }
      />

      <div className="toolbar">
        <input
          className="input flex-1 min-w-0 sm:flex-none sm:w-56"
          placeholder="Search routes…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input w-36"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            localStorage.setItem("routes_filter", e.target.value);
          }}
        >
          <option value="all">All routes</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <div className="page-body !space-y-0">
        {filtered.length === 0 ? (
          <EmptyState
            icon="🛣️"
            title="No routes yet"
            description="Add your school routes to link them with invoices and staff."
            action={
              <button className="btn-primary" onClick={openAdd}>
                Add first route
              </button>
            }
          />
        ) : (
          <>
            {/* Phones: one card per route */}
            <div className="md:hidden space-y-2">
              {filtered.map((r) => {
                const margin = marginOf(r);
                return (
                  <div key={r.id} className="card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-gray-100">
                          Route {cleanNum(r.number)}
                          <NoteCount type="route" item={r} />
                        </p>
                        <p className="muted">
                          {r.name}
                          {r.school ? ` · ${r.school}` : ""}
                        </p>
                      </div>
                      <div className="flex-shrink-0 flex flex-col items-end gap-1">
                        {r.suspended ? (
                          <Badge type="partial" label="Suspended" />
                        ) : (
                          <Badge type={r.active ? "active" : "inactive"} />
                        )}
                        <RunDates route={r} />
                        <SplitNote route={r} routes={routes} />
                      </div>
                    </div>
                    <div className="mt-2 space-y-0.5 text-xs text-gray-600 dark:text-gray-400">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>
                          Driver:{" "}
                          <span className="text-gray-900 dark:text-gray-100">
                            {getName(r.primaryDriverId)}
                          </span>
                        </span>
                        {renderComplianceChip(r.primaryDriverId)}
                      </div>
                      {r.splitStaff && (
                        <p>
                          PM:{" "}
                          <span className="text-gray-900 dark:text-gray-100">
                            {getName(r.pmDriverId || r.primaryDriverId)}
                            {(r.pmPaId || r.primaryPAId) &&
                              ` · PA ${getName(r.pmPaId || r.primaryPAId)}`}
                          </span>
                        </p>
                      )}
                      {r.primaryPAId && (
                        <p>
                          PA:{" "}
                          <span className="text-gray-900 dark:text-gray-100">
                            {getName(r.primaryPAId)}
                          </span>
                        </p>
                      )}
                      {r.poNumber && (
                        <p className="font-mono text-gray-500 dark:text-gray-400">
                          {r.poNumber}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {r.dailyRate ? (
                        <span>Contract {fmt(r.dailyRate)}/day</span>
                      ) : null}
                      {r.driverDailyRate ? (
                        <span>Driver {fmt(r.driverDailyRate)}</span>
                      ) : null}
                      {r.primaryPAId && r.paPayRate ? (
                        <span>PA pay {fmt(r.paPayRate)}</span>
                      ) : null}
                      {margin !== null && (
                        <span className="font-medium text-green-700 dark:text-green-400">
                          Margin {fmt(margin)}/day
                        </span>
                      )}
                      {r.rateBands?.length > 0 && (
                        <span className="chip-blue">
                          {r.rateBands.length} band
                          {r.rateBands.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-2 -ml-2">
                      {renderActions(r)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tablets and desktop: table */}
            <div className="hidden md:block card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead>
                    <tr className="thead-row">
                      <th className="th">Route</th>
                      <th className="th">PO Number</th>
                      <th className="th">School</th>
                      <th className="th">Driver</th>
                      <th className="th">PA</th>
                      <th className="th-r">Contract rate</th>
                      <th className="th-r">Driver rate</th>
                      <th className="th-r">PA rate</th>
                      <th className="th-r">PA pay</th>
                      <th className="th-r">Margin/day</th>
                      <th className="th">Rate bands</th>
                      <th className="th">Status</th>
                      <th className="th"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {filtered.map((r) => (
                      <tr key={r.id} className="tr">
                        <td className="td">
                          <p className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-gray-100">
                            Route {cleanNum(r.number)}
                            <NoteCount type="route" item={r} />
                          </p>
                          <p className="muted">{r.name}</p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <RunDates route={r} />
                            <SplitNote route={r} routes={routes} />
                          </div>
                        </td>
                        <td className="td font-mono text-xs text-gray-500 dark:text-gray-400">
                          {r.poNumber || "—"}
                        </td>
                        <td className="td text-gray-600 dark:text-gray-400">
                          {r.school || "—"}
                        </td>
                        <td className="td text-gray-700 dark:text-gray-300">
                          <div className="flex items-center gap-1.5">
                            <span>{getName(r.primaryDriverId)}</span>
                            {renderComplianceChip(r.primaryDriverId)}
                          </div>
                          {r.splitStaff && (
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              PM: {getName(r.pmDriverId || r.primaryDriverId)}
                            </div>
                          )}
                        </td>
                        <td className="td text-gray-700 dark:text-gray-300">
                          {getName(r.primaryPAId)}
                        </td>
                        <td className="td-r font-medium">
                          {r.dailyRate ? fmt(r.dailyRate) : "—"}
                        </td>
                        <td className="td-r text-gray-500 dark:text-gray-400">
                          {r.driverDailyRate ? fmt(r.driverDailyRate) : "—"}
                        </td>
                        <td className="td-r text-gray-500 dark:text-gray-400">
                          {r.primaryPAId && r.paDailyRate
                            ? fmt(r.paDailyRate)
                            : "—"}
                        </td>
                        <td className="td-r text-gray-500 dark:text-gray-400">
                          {r.primaryPAId && r.paPayRate
                            ? fmt(r.paPayRate)
                            : "—"}
                        </td>
                        <td className="td-r font-medium text-green-700 dark:text-green-400">
                          {r.dailyRate && r.driverDailyRate
                            ? fmt(
                                r.dailyRate +
                                  (r.paDailyRate || 0) -
                                  (r.driverDailyRate + (r.paPayRate || 0)),
                              )
                            : "—"}
                        </td>
                        <td className="td">
                          {r.rateBands?.length > 0 ? (
                            <span className="chip-blue">
                              {r.rateBands.length} band
                              {r.rateBands.length > 1 ? "s" : ""}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400 dark:text-gray-500">
                              standard
                            </span>
                          )}
                        </td>
                        <td className="td">
                          {r.suspended ? (
                            <Badge type="partial" label="Suspended" />
                          ) : (
                            <Badge type={r.active ? "active" : "inactive"} />
                          )}
                        </td>
                        <td className="td">
                          <div className="flex gap-1">{renderActions(r)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {showTimes && <RunTimes onClose={() => setShowTimes(false)} />}
      {showJoin && <CanItJoin onClose={() => setShowJoin(false)} />}

      {showModal && (
        <Modal
          title={
            splitOf
              ? `Split Route ${cleanNum(splitOf.number)} — new route`
              : editing
                ? "Edit route"
                : "Add route"
          }
          onClose={close}
          size="lg"
        >
          <div className="space-y-4">
            {splitOf && (
              <div className="rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-900/20 p-3 sm:p-4 space-y-3">
                <p className="text-sm text-teal-900 dark:text-teal-200">
                  Route {cleanNum(splitOf.number)} keeps its number and history.
                  The new route below starts on the split date — it&apos;s
                  filled in from Route {cleanNum(splitOf.number)}, so change
                  what&apos;s different (number, name, school, PO, rates,
                  staff).
                </p>
                <FormGrid cols={2}>
                  <FormField
                    label="Split date *"
                    hint="The new route's first run day"
                  >
                    <input
                      className="input"
                      type="date"
                      value={splitForm.date}
                      onChange={sf("date")}
                    />
                  </FormField>
                  <FormField
                    label={`Route ${cleanNum(splitOf.number)}'s last run day`}
                    hint="Only if it stops. Leave empty if it carries on."
                  >
                    <input
                      className="input"
                      type="date"
                      value={splitForm.lastRunDay}
                      onChange={sf("lastRunDay")}
                    />
                  </FormField>
                </FormGrid>
                <div>
                  <p className="label mb-1">
                    Route {cleanNum(splitOf.number)}&apos;s rates from the split
                    date
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 items-end gap-2">
                    {[
                      ["dailyRate", "Contract (£)"],
                      ["driverDailyRate", "Driver pay (£)"],
                      ...(splitOf.primaryPAId
                        ? [
                            ["paDailyRate", "PA contract (£)"],
                            ["paPayRate", "PA pay (£)"],
                          ]
                        : []),
                    ].map(([k, l]) => (
                      <div key={k}>
                        <label className="label mb-1">{l}</label>
                        <input
                          className="input text-sm"
                          type="number"
                          step="0.01"
                          value={splitForm[k]}
                          onChange={sf(k)}
                        />
                      </div>
                    ))}
                  </div>
                  <p className="muted text-xs mt-1">
                    Leave as they are if they don&apos;t change. A change is
                    added to Route {cleanNum(splitOf.number)} as a rate band
                    from the split date.
                  </p>
                </div>
              </div>
            )}
            <FormGrid cols={2}>
              <FormField label="Route number *">
                <input
                  className="input"
                  value={form.number}
                  onChange={f("number")}
                  placeholder="50540"
                />
              </FormField>
              <FormField label="Route name *">
                <input
                  className="input"
                  value={form.name}
                  onChange={f("name")}
                  placeholder="Philpots taxi"
                />
              </FormField>
            </FormGrid>
            {billingRecipients.filter((r) => r.active).length > 0 && (
              <FormField
                label="Client"
                hint="Which billing recipient this route is invoiced to"
              >
                <select
                  className="input"
                  value={form.clientId || ""}
                  onChange={f("clientId")}
                >
                  <option value="">No client assigned</option>
                  {billingRecipients
                    .filter((r) => r.active)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.shortName ? `${r.shortName} — ${r.name}` : r.name}
                        {r.isDefault ? " (default)" : ""}
                      </option>
                    ))}
                </select>
              </FormField>
            )}
            <FormGrid cols={2}>
              <FormField
                label="Booked on"
                hint="The day the council gave you this route, e.g. the date on their email. For licensing records."
              >
                <input
                  className="input"
                  type="date"
                  value={(form.bookedOn || "").slice(0, 10)}
                  max={form.firstRunDay || undefined}
                  onChange={(e) => {
                    const day = e.target.value;
                    setForm((p) => ({
                      ...p,
                      bookedOn: day && day + (p.bookedOn || "").slice(10),
                    }));
                  }}
                />
              </FormField>
              <FormField
                label="Time booked"
                hint="The time on the email. Leave empty if you don't know it."
              >
                <input
                  className="input"
                  type="time"
                  value={(form.bookedOn || "").slice(11, 16)}
                  disabled={!form.bookedOn}
                  onChange={(e) => {
                    const time = e.target.value;
                    setForm((p) => ({
                      ...p,
                      bookedOn:
                        p.bookedOn.slice(0, 10) + (time ? `T${time}` : ""),
                    }));
                  }}
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="PO number">
                {editing ? (
                  // One way to change a PO: PO history (keeps the log right)
                  <div className="flex items-center gap-2">
                    <span className="input font-mono flex-1 min-w-0 truncate bg-gray-50 dark:bg-gray-900/40 text-gray-700 dark:text-gray-300">
                      {routes.find((r) => r.id === editing.id)?.poNumber ||
                        "No PO"}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary text-xs whitespace-nowrap flex-shrink-0"
                      onClick={() =>
                        openPOHistory(
                          routes.find((r) => r.id === editing.id) || editing,
                        )
                      }
                    >
                      Change PO →
                    </button>
                  </div>
                ) : (
                  <input
                    className="input font-mono"
                    value={form.poNumber}
                    onChange={f("poNumber")}
                    placeholder="WSP000000786"
                  />
                )}
              </FormField>
              <FormField label="School name">
                <input
                  className="input"
                  value={form.school}
                  onChange={f("school")}
                  placeholder="Philpots Manor School"
                />
              </FormField>

              <FormField
                label="First run day"
                hint={
                  splitOf
                    ? "The split date above."
                    : "Attendance can't be marked before this. Leave empty if it ran all month."
                }
              >
                <input
                  className="input"
                  type="date"
                  value={form.firstRunDay || ""}
                  onChange={f("firstRunDay")}
                  disabled={!!splitOf}
                />
              </FormField>
              <FormField
                label="Last run day"
                hint="Only if the route has ended or is ending. Leave empty otherwise."
              >
                <input
                  className="input"
                  type="date"
                  value={form.lastRunDay || ""}
                  min={form.firstRunDay || undefined}
                  onChange={f("lastRunDay")}
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Primary driver">
                <select
                  className="input"
                  value={form.primaryDriverId}
                  onChange={f("primaryDriverId")}
                >
                  <option value="">None</option>
                  {pickStaff(drivers, form.primaryDriverId).map((s) => (
                    <option key={s.id} value={s.id}>
                      {staffLabel(s)}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Primary PA">
                <select
                  className="input"
                  value={form.primaryPAId}
                  onChange={f("primaryPAId")}
                >
                  <option value="">None</option>
                  {pickStaff(pas, form.primaryPAId).map((s) => (
                    <option key={s.id} value={s.id}>
                      {staffLabel(s)}
                    </option>
                  ))}
                </select>
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField
                label="Contract driver rate (£)"
                hint="What the client pays you for the driver"
              >
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  value={form.dailyRate}
                  onChange={f("dailyRate")}
                  placeholder="116.88"
                />
              </FormField>
              <FormField
                label="Driver pay rate (£)"
                hint={
                  form.splitStaff
                    ? "AM + PM pay (set below)"
                    : "What you pay the driver"
                }
              >
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  value={
                    form.splitStaff
                      ? splitTotal(form.amDriverRate, form.pmDriverRate) ||
                        form.driverDailyRate
                      : form.driverDailyRate
                  }
                  onChange={f("driverDailyRate")}
                  readOnly={!!form.splitStaff}
                  placeholder="90.00"
                />
              </FormField>
            </FormGrid>
            {form.primaryPAId && (
              <FormGrid cols={2}>
                <FormField
                  label="Contract PA rate (£)"
                  hint="What the client pays you for the PA"
                >
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    value={form.paDailyRate}
                    onChange={f("paDailyRate")}
                    placeholder="45.00"
                  />
                </FormField>
                <FormField
                  label="PA pay rate (£)"
                  hint={
                    form.splitStaff
                      ? "AM + PM PA pay (set below)"
                      : "What you pay the PA"
                  }
                >
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    value={
                      form.splitStaff
                        ? splitTotal(form.amPaRate, form.pmPaRate) ||
                          form.paPayRate
                        : form.paPayRate
                    }
                    onChange={f("paPayRate")}
                    readOnly={!!form.splitStaff}
                    placeholder="35.00"
                  />
                </FormField>
              </FormGrid>
            )}

            {/* Different regular staff for the PM half */}
            <div className="space-y-3">
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={!!form.splitStaff}
                  onChange={(e) => {
                    const on = e.target.checked;
                    // Ticking fills AM/PM pay with half the day rate, so the
                    // day rate and AM + PM always agree
                    const half = (v) =>
                      Number(v) > 0
                        ? String(Math.round(Number(v) * 50) / 100)
                        : "";
                    const fill = (cur, day) =>
                      cur === "" || cur == null ? half(day) : cur;
                    setForm((p) => ({
                      ...p,
                      splitStaff: on,
                      ...(on
                        ? {
                            amDriverRate: fill(
                              p.amDriverRate,
                              p.driverDailyRate,
                            ),
                            pmDriverRate: fill(
                              p.pmDriverRate,
                              p.driverDailyRate,
                            ),
                            amPaRate: fill(p.amPaRate, p.paPayRate),
                            pmPaRate: fill(p.pmPaRate, p.paPayRate),
                          }
                        : {
                            driverDailyRate:
                              splitTotal(p.amDriverRate, p.pmDriverRate) ||
                              p.driverDailyRate,
                            paPayRate:
                              splitTotal(p.amPaRate, p.pmPaRate) || p.paPayRate,
                          }),
                    }));
                  }}
                />
                <span>
                  Different staff for PM
                  <span className="block text-xs text-gray-500 dark:text-gray-400">
                    AM and PM done by different regular staff, each paid for
                    their half. The primary driver and PA above do the AM.
                  </span>
                </span>
              </label>
              {form.splitStaff &&
                (() => {
                  const money = (k) => (
                    <input
                      className="input"
                      type="number"
                      step="0.01"
                      min="0"
                      value={form[k]}
                      onChange={f(k)}
                    />
                  );
                  const amPA = !!form.primaryPAId;
                  const pmPA = !!(form.pmPaId || form.primaryPAId);
                  return (
                    <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-3">
                      <FormGrid cols={3}>
                        <FormField label="AM driver pay (£ a run)">
                          {money("amDriverRate")}
                        </FormField>
                        <FormField label="PM driver">
                          <select
                            className="input"
                            value={form.pmDriverId}
                            onChange={f("pmDriverId")}
                          >
                            <option value="">Same as AM</option>
                            {pickStaff(drivers, form.pmDriverId).map((s) => (
                              <option key={s.id} value={s.id}>
                                {staffLabel(s)}
                              </option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label="PM driver pay (£ a run)">
                          {money("pmDriverRate")}
                        </FormField>
                      </FormGrid>
                      <FormGrid cols={3}>
                        {amPA ? (
                          <FormField label="AM PA pay (£ a run)">
                            {money("amPaRate")}
                          </FormField>
                        ) : (
                          <div className="hidden sm:block" />
                        )}
                        <FormField label="PM PA">
                          <select
                            className="input"
                            value={form.pmPaId}
                            onChange={f("pmPaId")}
                          >
                            <option value="">Same as AM</option>
                            {pickStaff(pas, form.pmPaId).map((s) => (
                              <option key={s.id} value={s.id}>
                                {staffLabel(s)}
                              </option>
                            ))}
                          </select>
                        </FormField>
                        {pmPA && (
                          <FormField label="PM PA pay (£ a run)">
                            {money("pmPaRate")}
                          </FormField>
                        )}
                      </FormGrid>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Driver and PA pay rates above are worked out as AM + PM.
                        Fill month puts AM and PM staff in automatically. Rate
                        bands don&apos;t apply to these routes — change the
                        AM/PM pay from the month it starts.
                      </p>
                    </div>
                  );
                })()}
            </div>
            <FormGrid cols={2}>
              <FormField label="Status">
                <select
                  className="input"
                  value={
                    form.suspended
                      ? "suspended"
                      : form.active
                        ? "active"
                        : "inactive"
                  }
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      active: e.target.value === "active",
                      suspended: e.target.value === "suspended",
                    }))
                  }
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended (temporary)</option>
                  <option value="inactive">Inactive</option>
                </select>
              </FormField>
              {form.suspended && (
                <p className="text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                  ⚠ Suspended routes are excluded from invoice generation
                  automatically.
                </p>
              )}
            </FormGrid>

            {/* Rate bands */}
            <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
              <div className="flex items-center justify-between">
                <p className="label">
                  Rate bands{" "}
                  <span className="text-gray-400 dark:text-gray-500 normal-case font-normal">
                    (optional — for routes with multiple prices)
                  </span>
                </p>
                <button
                  type="button"
                  className="btn-ghost text-xs"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      rateBands: [
                        ...(p.rateBands || []),
                        {
                          id: Date.now(),
                          description: "",
                          wsccRate: "",
                          wsccPaRate: "",
                          driverRate: "",
                          paRate: "",
                        },
                      ],
                    }))
                  }
                >
                  + Add band
                </button>
              </div>

              {(form.rateBands || []).length === 0 && (
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  No bands — uses the standard contract / driver rates above.
                  Add bands if this route has different prices on different
                  days.
                </p>
              )}

              {(form.rateBands || []).map((band, i) => (
                <div
                  key={band.id}
                  className="flex items-start gap-2 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg"
                >
                  <div
                    className={`flex-1 grid grid-cols-2 items-end gap-2 ${
                      !band.isAdditive && (form.primaryPAId || form.pmPaId)
                        ? "sm:grid-cols-5"
                        : "sm:grid-cols-3"
                    }`}
                  >
                    <div className="col-span-full space-y-2">
                      <input
                        className="input text-sm"
                        placeholder="Description e.g. Extra PM pickup Wednesday"
                        value={band.description}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            rateBands: p.rateBands.map((b, j) =>
                              j === i
                                ? { ...b, description: e.target.value }
                                : b,
                            ),
                          }))
                        }
                      />
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={band.isAdditive || false}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              rateBands: p.rateBands.map((b, j) =>
                                j === i
                                  ? {
                                      ...b,
                                      isAdditive: e.target.checked,
                                      effectiveFrom: e.target.checked
                                        ? null
                                        : b.effectiveFrom,
                                    }
                                  : b,
                              ),
                            }))
                          }
                          className="w-4 h-4 rounded"
                        />
                        <span className="text-xs text-gray-600 dark:text-gray-400">
                          Additive — this is an{" "}
                          <strong>extra charge on top of</strong> the standard
                          rate
                        </span>
                        {band.isAdditive && (
                          <span className="chip-green text-xs whitespace-nowrap shrink-0">
                            + Add-on
                          </span>
                        )}
                      </label>
                      {!band.isAdditive && (
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">
                            Effective from
                          </span>
                          <input
                            className="input text-sm w-40"
                            type="date"
                            value={band.effectiveFrom || ""}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                rateBands: p.rateBands.map((b, j) =>
                                  j === i
                                    ? {
                                        ...b,
                                        effectiveFrom: e.target.value || null,
                                        dayOfWeek: e.target.value
                                          ? []
                                          : b.dayOfWeek,
                                      }
                                    : b,
                                ),
                              }))
                            }
                          />
                          <span className="text-xs text-gray-400 dark:text-gray-500">
                            {band.effectiveFrom
                              ? "Rate applies from this date onwards"
                              : "Or leave blank and pick the days below"}
                          </span>
                        </div>
                      )}
                      {!band.isAdditive && !band.effectiveFrom && (
                        <div className="space-y-1.5">
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            Applies on days{" "}
                            <span className="text-gray-400 dark:text-gray-500 font-normal">
                              (the days this rate is used, every month)
                            </span>
                          </p>
                          <div className="flex gap-1.5 flex-wrap">
                            {/* Only the days the route runs */}
                            {[1, 2, 3, 4, 5, 6, 0]
                              .filter((v) =>
                                (
                                  form.operationalDays || [1, 2, 3, 4, 5]
                                ).includes(v),
                              )
                              .map((v) => ({ label: DAY_SHORT[v], value: v }))
                              .map((d) => {
                                const active = (band.dayOfWeek || []).includes(
                                  d.value,
                                );
                                return (
                                  <button
                                    key={d.value}
                                    type="button"
                                    onClick={() =>
                                      setForm((p) => ({
                                        ...p,
                                        rateBands: p.rateBands.map((b, j) =>
                                          j === i
                                            ? {
                                                ...b,
                                                dayOfWeek: active
                                                  ? (b.dayOfWeek || []).filter(
                                                      (x) => x !== d.value,
                                                    )
                                                  : [
                                                      ...(b.dayOfWeek || []),
                                                      d.value,
                                                    ].sort(),
                                              }
                                            : b,
                                        ),
                                      }))
                                    }
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                      active
                                        ? "bg-blue-600 text-white"
                                        : "bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-600"
                                    }`}
                                  >
                                    {d.label}
                                  </button>
                                );
                              })}
                          </div>
                          {(band.dayOfWeek || []).length > 0 && (
                            <p className="text-xs text-blue-600 dark:text-blue-400">
                              ✓ System will auto-calculate pay split for{" "}
                              {(band.dayOfWeek || [])
                                .map((d) => DAY_SHORT[d])
                                .join(" & ")}{" "}
                              days
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="label mb-1">Contract (£)</label>
                      <input
                        className="input text-sm"
                        type="number"
                        step="0.01"
                        placeholder="116.88"
                        value={band.wsccRate}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            rateBands: p.rateBands.map((b, j) =>
                              j === i ? { ...b, wsccRate: e.target.value } : b,
                            ),
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="label mb-1">Driver pay (£)</label>
                      <input
                        className="input text-sm"
                        type="number"
                        step="0.01"
                        placeholder="90.00"
                        value={band.driverRate}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            rateBands: p.rateBands.map((b, j) =>
                              j === i
                                ? { ...b, driverRate: e.target.value }
                                : b,
                            ),
                          }))
                        }
                      />
                    </div>
                    {!band.isAdditive && (form.primaryPAId || form.pmPaId) && (
                      <div>
                        <label className="label mb-1">PA contract (£)</label>
                        <input
                          className="input text-sm"
                          type="number"
                          step="0.01"
                          placeholder={
                            form.paDailyRate
                              ? `Same (${form.paDailyRate})`
                              : "Same"
                          }
                          value={band.wsccPaRate ?? ""}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              rateBands: p.rateBands.map((b, j) =>
                                j === i
                                  ? { ...b, wsccPaRate: e.target.value }
                                  : b,
                              ),
                            }))
                          }
                        />
                      </div>
                    )}
                    {!band.isAdditive && (form.primaryPAId || form.pmPaId) && (
                      <div>
                        <label className="label mb-1">PA pay (£)</label>
                        <input
                          className="input text-sm"
                          type="number"
                          step="0.01"
                          placeholder={
                            form.paPayRate ? `Same (${form.paPayRate})` : "Same"
                          }
                          value={band.paRate ?? ""}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              rateBands: p.rateBands.map((b, j) =>
                                j === i ? { ...b, paRate: e.target.value } : b,
                              ),
                            }))
                          }
                        />
                      </div>
                    )}
                    <div className="flex items-end pb-0.5">
                      <div className="w-full bg-green-50 dark:bg-green-900/20 rounded-lg px-3 py-2 text-center">
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Margin
                        </p>
                        {(() => {
                          const m = bandMargin(band, form);
                          return (
                            <p
                              className={`text-sm font-semibold ${m != null && m < 0 ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}
                            >
                              {m == null ? "—" : fmt(m)}
                            </p>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-remove"
                    aria-label="Remove"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        rateBands: p.rateBands.filter((_, j) => j !== i),
                      }))
                    }
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <details className="pt-3 border-t border-gray-100 dark:border-gray-700">
              <summary className="label cursor-pointer min-h-11 sm:min-h-0 flex items-center gap-2">
                🕗 Run times
                <span className="normal-case font-normal tracking-normal">
                  {runTimesText(form.runTimes) || "not entered yet"}
                </span>
                <span aria-hidden="true" className="ml-auto text-gray-400">
                  ▾
                </span>
              </summary>
              <div className="pt-3">
                <RunTimesFields
                  value={form.runTimes}
                  onChange={(runTimes) => setForm((p) => ({ ...p, runTimes }))}
                />
              </div>
            </details>

            <div className="pt-2 border-t border-gray-100 dark:border-gray-700">
              <p className="label mb-3">📎 Route documents</p>
              <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
                Schedule, risk assessment, contract, etc.
              </p>
              <DocumentUploader
                documents={form.documents || []}
                onChange={(docs) => setForm((p) => ({ ...p, documents: docs }))}
              />
            </div>

            <FormField
              label="Operational days"
              hint="Which days this route runs — used in attendance register"
            >
              <div className="flex gap-2 flex-wrap mt-1">
                {[
                  { label: "Sun", value: 0 },
                  { label: "Mon", value: 1 },
                  { label: "Tue", value: 2 },
                  { label: "Wed", value: 3 },
                  { label: "Thu", value: 4 },
                  { label: "Fri", value: 5 },
                  { label: "Sat", value: 6 },
                ].map((d) => {
                  const active = (
                    form.operationalDays || [1, 2, 3, 4, 5]
                  ).includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          operationalDays: active
                            ? (p.operationalDays || [1, 2, 3, 4, 5]).filter(
                                (x) => x !== d.value,
                              )
                            : [
                                ...(p.operationalDays || [1, 2, 3, 4, 5]),
                                d.value,
                              ].sort(),
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? d.value === 0 || d.value === 6
                            ? "bg-orange-500 text-white"
                            : "bg-blue-600 text-white"
                          : "bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-600"
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
                {(form.operationalDays || []).length} day
                {(form.operationalDays || []).length !== 1 ? "s" : ""} per week
                {(form.operationalDays || []).some(
                  (d) => d === 0 || d === 6,
                ) && (
                  <span className="ml-2 text-orange-600 dark:text-orange-400">
                    ⚠ Includes weekend days
                  </span>
                )}
              </p>
            </FormField>

            <FormField label="Notes">
              <textarea
                className="input"
                rows={2}
                value={form.notes}
                onChange={f("notes")}
                placeholder="Additional details…"
              />
            </FormField>
          </div>
          <ModalFooter>
            <button className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button className="btn-primary" onClick={save}>
              Save route
            </button>
          </ModalFooter>
        </Modal>
      )}

      {showPOModal && poRoute && (
        <Modal
          title={`PO history — Route ${poRoute.number}`}
          onClose={() => setShowPOModal(false)}
          size="lg"
        >
          <div className="space-y-4">
            {/* History log */}
            {poHistory.filter((p) => p.routeId === poRoute.id).length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-gray-500">
                No PO history recorded yet.
              </p>
            ) : (
              <div className="card overflow-hidden">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="thead-row">
                      <th className="th">PO Number</th>
                      <th className="th">From</th>
                      <th className="th">To</th>
                      <th className="th">Notes</th>
                      <th className="th"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {[...poHistory.filter((p) => p.routeId === poRoute.id)]
                      .sort(
                        (a, b) => new Date(b.startDate) - new Date(a.startDate),
                      )
                      .map((p) => (
                        <tr key={p.id} className="tr">
                          <td className="td font-mono font-semibold">
                            {p.poNumber}
                          </td>
                          <td className="td text-gray-600 dark:text-gray-400">
                            {p.startDate}
                          </td>
                          <td className="td text-gray-600 dark:text-gray-400">
                            {p.endDate ? (
                              p.endDate
                            ) : (
                              <span className="chip-green">Current</span>
                            )}
                          </td>
                          <td className="td text-xs text-gray-500 dark:text-gray-400">
                            {p.notes || "—"}
                          </td>
                          <td className="td">
                            <button
                              className="btn-delete text-xs"
                              onClick={async () => {
                                // Removing the current PO puts the route back
                                // on the one before it (reopened), or none
                                const isCurrent = !p.endDate;
                                const prev = isCurrent
                                  ? poHistory
                                      .filter(
                                        (x) =>
                                          x.routeId === poRoute.id &&
                                          x.id !== p.id,
                                      )
                                      .sort((a, b) =>
                                        (b.startDate || "").localeCompare(
                                          a.startDate || "",
                                        ),
                                      )[0]
                                  : null;
                                const confirmed = await showConfirm({
                                  title: `Remove PO ${p.poNumber}?`,
                                  message: isCurrent
                                    ? prev
                                      ? `This is the current PO. The route goes back to ${prev.poNumber}, which becomes current again.`
                                      : "This is the current PO. The route will have no PO number."
                                    : "This PO record will be permanently removed.",
                                  type: "danger",
                                  confirmLabel: "Remove",
                                });
                                if (!confirmed) return;
                                setPoHistory(
                                  poHistory
                                    .filter((x) => x.id !== p.id)
                                    .map((x) =>
                                      prev && x.id === prev.id
                                        ? { ...x, endDate: null }
                                        : x,
                                    ),
                                );
                                if (isCurrent) {
                                  const poNumber = prev?.poNumber || "";
                                  setRoutes(
                                    routes.map((r) =>
                                      r.id === poRoute.id
                                        ? { ...r, poNumber }
                                        : r,
                                    ),
                                  );
                                  setPoRoute((r) => ({ ...r, poNumber }));
                                }
                              }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Add new PO */}
            <div className="pt-3 border-t border-gray-100 dark:border-gray-700">
              <p className="label mb-3">Add new PO number</p>
              <div className="space-y-3">
                <FormGrid cols={2}>
                  <FormField label="New PO number *">
                    <input
                      className="input font-mono"
                      value={poForm.poNumber}
                      onChange={(e) =>
                        setPoForm((p) => ({ ...p, poNumber: e.target.value }))
                      }
                      placeholder="WSP000001234"
                    />
                  </FormField>
                  <FormField label="Effective from">
                    <input
                      className="input"
                      type="date"
                      value={poForm.startDate}
                      onChange={(e) =>
                        setPoForm((p) => ({ ...p, startDate: e.target.value }))
                      }
                    />
                  </FormField>
                </FormGrid>
                <FormField label="Notes">
                  <input
                    className="input"
                    value={poForm.notes}
                    onChange={(e) =>
                      setPoForm((p) => ({ ...p, notes: e.target.value }))
                    }
                    placeholder="e.g. New academic year 2025/26"
                  />
                </FormField>
                <div className="alert-info text-xs text-blue-700 dark:text-blue-400">
                  Saving will update the route's current PO number and close out
                  the previous one in history.
                </div>
              </div>
            </div>
          </div>
          <ModalFooter>
            <button
              className="btn-secondary"
              onClick={() => setShowPOModal(false)}
            >
              Close
            </button>
            <button
              className="btn-primary"
              onClick={saveNewPO}
              disabled={!poForm.poNumber}
            >
              Save new PO
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}

// "Starts 12 Oct" / "Ends 20 Nov" / "Ended 20 Nov" under the route's status
function RunDates({ route }) {
  const d = routeRunDatesLabel(route);
  if (!d) return null;
  const style = {
    starts:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800",
    ends: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800",
    ended:
      "bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700",
  }[d.kind];
  return (
    <span
      className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] ${style}`}
    >
      {d.label}
    </span>
  );
}

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// A band's margin a day: what the client pays (driver + PA) less what you
// pay (driver + PA). Empty band fields mean "same as the route". An extra
// (additive) band is just its own charge less its own pay.
function bandMargin(band, route) {
  const n = (v) =>
    v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
  if (band.isAdditive)
    return n(band.wsccRate) != null && n(band.driverRate) != null
      ? n(band.wsccRate) - n(band.driverRate)
      : null;
  const contract = n(band.wsccRate);
  if (contract == null) return null;
  const hasPA = !!(route.primaryPAId || route.pmPaId);
  const driverPay = n(band.driverRate) ?? n(route.driverDailyRate) ?? 0;
  const paIn = hasPA ? (n(band.wsccPaRate) ?? n(route.paDailyRate) ?? 0) : 0;
  const paOut = hasPA ? (n(band.paRate) ?? n(route.paPayRate) ?? 0) : 0;
  return contract + paIn - driverPay - paOut;
}

// "Split from 3474 · 5 Nov" on a route made by a split, and "Split into
// 3474A · 5 Nov" on the route it came from
function SplitNote({ route, routes }) {
  const day = (k) =>
    new Date(`${k}T12:00:00`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  const from = route.splitFromId
    ? routes.find((r) => r.id === route.splitFromId)
    : null;
  const into = routes.filter((r) => r.splitFromId === route.id);
  if (!from && !into.length) return null;
  const cls =
    "inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-900/30 dark:text-teal-300 dark:border-teal-800";
  return (
    <>
      {from && (
        <span className={cls}>
          Split from {from.number} · {day(route.splitDate)}
        </span>
      )}
      {into.map((r) => (
        <span key={r.id} className={cls}>
          Split into {r.number} · {day(r.splitDate)}
        </span>
      ))}
    </>
  );
}
