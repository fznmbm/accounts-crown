import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import Badge from "../components/Badge";
import EmptyState from "../components/EmptyState";
import DropZone from "../components/DropZone";
import { parseInvoicePDF } from "../lib/pdfParser";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import {
  uid,
  fmt,
  MONTHS,
  MONTHS_SHORT,
  YEARS,
  currentMonth,
  currentYear,
  cleanNum,
  invoiceKey,
  liveInvoiceFor,
  isBeforeBooks,
  clientLabelOf,
  routeRunsOn,
} from "../lib/utils";
// invoiceGenerator (HTML popup) removed — ZIP generation uses invoicePDFBlob exclusively
//import { generateInvoicePDF } from "../lib/invoiceGenerator";
import {
  generateInvoicePDFBlob,
  buildLines,
  paLines,
} from "../lib/invoicePDFBlob";
import {
  invoicesToRevise,
  withChecked,
  linesChecked,
  withLinesChecked,
  coveredMonth,
  withCovers,
  nextMonthOf,
  coveredDays,
  endsIn,
} from "../lib/invoiceCheck";
import { preInvoiceCheck } from "../lib/preInvoiceCheck";
import { generateCreditNotePDFBlob } from "../lib/invoicePDFBlob";
import {
  lineKind,
  lineRouteNumber,
  otherRoutes,
  invoiceRouteDays,
} from "../lib/invoiceLines";
import JSZip from "jszip";
import InvoiceGrid from "../components/InvoiceGrid";
import NotesBanner from "../components/NotesBanner";
import NoteCount from "../components/NoteCount";
import { makeLink } from "../lib/notes";
import { withWaitingPayments } from "../lib/remittances";

const STATUS_OPTS = ["unpaid", "partial", "paid"];

// "INV-1407", "1407" → same invoice; "5012-R1" and "CN-5012" stay separate (B-30)
const invNum = invoiceKey;
// Money received for an invoice through remittances (each has a date).
// A line naming a replaced invoice counts for its live revision (B-30).
const remittedFor = (remittances, number, invoices) =>
  Math.round(
    (remittances || []).reduce(
      (s, r) =>
        s +
        (r.items || [])
          .filter(
            (it) =>
              invNum(
                liveInvoiceFor(invoices, it.invoiceNumber)?.invoiceNumber ??
                  it.invoiceNumber,
              ) === invNum(number),
          )
          .reduce((t, it) => t + (Number(it.amount) || 0), 0),
      0,
    ) * 100,
  ) / 100;

const EMPTY = {
  invoiceNumber: "",
  routeNumber: "",
  routeName: "",
  poNumber: "",
  invoiceDate: "",
  month: currentMonth(),
  year: currentYear(),
  daysWorked: "",
  unitPrice: "",
  netTotal: "",
  vat: "",
  total: "",
  status: "unpaid",
  paidAmount: "",
  receivedDate: "", // date for money entered by hand (cash-basis VAT)
};

// An invoice whose net isn't simply days × unit price: it has several lines
// (PA, a price change, an extra charge). Its days are entered separately.
const isMultiLine = (inv) => {
  if (inv?.lines?.length > 1) return true;
  const d = parseFloat(inv?.daysWorked);
  const u = parseFloat(inv?.unitPrice);
  const n = parseFloat(inv?.netTotal);
  if (isNaN(d) || isNaN(u) || isNaN(n) || !n) return false;
  return Math.abs(Math.round(d * u * 100) / 100 - n) > 0.01;
};

export default function Invoices() {
  const {
    invoices,
    setInvoices,
    remittances,
    setRemittances,
    routes,
    settings,
    attendance,
    holidays = [],
    staff = [],
    billingRecipients,
    setBillingRecipients,
    invoiceHolds,
    setInvoiceHolds,
  } = useApp();
  // Invoices whose days no longer match attendance (revise, credit or check)
  const toRevise = useMemo(
    () => invoicesToRevise({ invoices, routes, attendance, staff, holidays }),
    [invoices, routes, attendance, staff, holidays],
  );
  const reviseIds = new Set(
    toRevise.flatMap((x) => x.invoices.map((i) => i.id)),
  );
  // Routes sends { holdRouteId } after a new PO: open Not invoiced for that route
  const location = useLocation();
  const navigate = useNavigate();
  const [gridFocusId, setGridFocusId] = useState(
    () => location.state?.holdRouteId || null,
  );
  useEffect(() => {
    // Clear it so a refresh or Back doesn't re-open the same route
    if (location.state?.holdRouteId)
      navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);
  // "list" = invoices, "gaps" = the Not invoiced grid
  const [view, setView] = useState(() =>
    location.state?.holdRouteId
      ? "gaps"
      : localStorage.getItem("inv_view") || "list",
  );
  const switchView = (v) => {
    setView(v);
    localStorage.setItem("inv_view", v);
  };
  const [search, setSearch] = useState("");
  const [statusF, setStatusF] = useState("all");
  const [monthF, setMonthF] = useState("all");
  const [yearF, setYearF] = useState(() => {
    const s = localStorage.getItem("invoices_year");
    return s !== null ? s : String(currentYear());
  });
  const [showModal, setShowModal] = useState(false);
  const [formErrors, setFormErrors] = useState({});
  const [editing, setEditing] = useState(null);
  const [showRevise, setShowRevise] = useState(false);
  const [revising, setRevising] = useState(null);
  const [reviseNote, setReviseNote] = useState("");
  const [reviseKeepNumber, setReviseKeepNumber] = useState(true);
  // The revision only exists in the form until it's saved — Cancel leaves
  // everything as it was (B-32)
  const [revisionOf, setRevisionOf] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [parsing, setParsing] = useState(false);
  const [parseErr, setParseErr] = useState("");
  const [preview, setPreview] = useState(null);
  const [showGen, setShowGen] = useState(false);
  // Set when the generator is opened from the Not invoiced grid: only that
  // route is shown and generated. null = the normal all-routes generator.
  const [genFocusId, setGenFocusId] = useState(null);
  // Single-route mode only: the rates to invoice at, { day, pa } as typed
  const [genRate, setGenRate] = useState(null);
  const [genMonth, setGenMonth] = useState(currentMonth());
  const [genYear, setGenYear] = useState(currentYear());
  const [genDate, setGenDate] = useState(
    new Date().toISOString().split("T")[0],
  );
  const [genStartNum, setGenStartNum] = useState("");
  const [genDays, setGenDays] = useState({});
  const [genBandDays, setGenBandDays] = useState({});
  const [showCreditNote, setShowCreditNote] = useState(false);
  const [creditSource, setCreditSource] = useState(null);
  const [creditForm, setCreditForm] = useState({
    creditNumber: "",
    amount: "",
    reason: "",
    invoiceDate: new Date().toISOString().split("T")[0],
  });
  const [showCreditNotes, setShowCreditNotes] = useState(false);
  const [genNotes, setGenNotes] = useState({});
  // Routes whose next-month days (up to their last run day) are being added
  // to this month's invoice: { routeId: days added }
  const [genCover, setGenCover] = useState({});
  const [genRecipientId, setGenRecipientId] = useState("");
  const [generating, setGenerating] = useState(false);

  const showConfirm = useConfirm();

  // One numbering sequence for the whole company: every invoice number must
  // be unique, whoever it's billed to and however it got here (generated,
  // imported from PDF or added by hand). Next = highest number used + 1.
  // The recipient's "starting invoice number" in Settings is a floor, for
  // starting a new range.
  const nextInvoiceNum = (recipientId) => {
    const recipient = billingRecipients.find((r) => r.id === recipientId);
    const floor = Number(recipient?.lastInvoiceNumber) || 0;
    const used = invoices
      .map((x) => parseInt(x.invoiceNumber))
      .filter((n) => Number.isFinite(n));
    const max = Math.max(floor, 0, ...used);
    return max > 0 ? String(max + 1) : "";
  };

  // Days before a route's first run day or after its last don't count
  const inRun = (a) =>
    routeRunsOn(
      routes.find((r) => r.id === a.routeId),
      a.date,
    );
  const getAttendanceDays = (routeId, month, year) =>
    attendance
      .filter(
        (a) =>
          a.routeId === routeId &&
          a.month === month &&
          a.year === year &&
          inRun(a),
      )
      .reduce((s, a) => s + (a.daysValue ?? 1), 0);

  const getAttendanceDaysBefore = (routeId, month, year, cutoffDate) =>
    attendance
      .filter(
        (a) =>
          a.routeId === routeId &&
          a.month === month &&
          a.year === year &&
          a.date < cutoffDate &&
          inRun(a),
      )
      .reduce((s, a) => s + (a.daysValue ?? 1), 0);

  const getAttendanceDaysFrom = (routeId, month, year, cutoffDate) =>
    attendance
      .filter(
        (a) =>
          a.routeId === routeId &&
          a.month === month &&
          a.year === year &&
          a.date >= cutoffDate &&
          inRun(a),
      )
      .reduce((s, a) => s + (a.daysValue ?? 1), 0);

  const buildPreFill = (month, year, onlyRouteId = null) => {
    const days = {};
    const bandDays = {};
    routes
      .filter((r) =>
        onlyRouteId ? r.id === onlyRouteId : r.active && !r.suspended,
      )
      .forEach((r) => {
        const datedBand = (r.rateBands || []).find(
          (b) => !b.isAdditive && b.effectiveFrom,
        );
        const hasUndatedReplacement = (r.rateBands || []).some(
          (b) => !b.isAdditive && !b.effectiveFrom,
        );
        if (datedBand) {
          const before = getAttendanceDaysBefore(
            r.id,
            month,
            year,
            datedBand.effectiveFrom,
          );
          const from = getAttendanceDaysFrom(
            r.id,
            month,
            year,
            datedBand.effectiveFrom,
          );
          if (before > 0) days[r.id] = String(before);
          if (from > 0)
            bandDays[r.id] = {
              ...(bandDays[r.id] || {}),
              [datedBand.id]: String(from),
            };
        } else if (hasUndatedReplacement) {
          const undatedBand = (r.rateBands || []).find(
            (b) => !b.isAdditive && !b.effectiveFrom,
          );
          if (undatedBand?.dayOfWeek?.length > 0) {
            // Auto-split attendance by day of week using band's dayOfWeek
            const attRecords = attendance.filter(
              (a) =>
                a.routeId === r.id &&
                a.month === month &&
                a.year === year &&
                a.status !== "no_run" &&
                routeRunsOn(r, a.date),
            );
            let bandCount = 0;
            let stdCount = 0;
            attRecords.forEach((a) => {
              const dow = new Date(a.date).getDay();
              const d = a.daysValue ?? 1;
              if (undatedBand.dayOfWeek.includes(dow)) {
                bandCount += d;
              } else {
                stdCount += d;
              }
            });
            if (stdCount > 0) days[r.id] = String(stdCount);
            if (bandCount > 0)
              bandDays[r.id] = {
                ...(bandDays[r.id] || {}),
                [undatedBand.id]: String(bandCount),
              };
          }
          // dayOfWeek not set — leave empty for manual entry
        } else {
          const total = getAttendanceDays(r.id, month, year);
          if (total > 0) days[r.id] = String(total);
        }
      });
    return { days, bandDays };
  };

  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));
  //const findRoute = (num) => routes.find((r) => r.number === num);
  const findRoute = (num) =>
    routes.find(
      (r) =>
        r.number === num ||
        r.number === "R" + num ||
        r.number.replace(/^R/i, "") === num.replace(/^R/i, ""),
    );

  const openAdd = () => {
    setForm(EMPTY);
    setEditing(null);
    setShowModal(true);
  };
  const openEdit = (inv) => {
    setForm({
      ...inv,
      daysWorked: inv.daysWorked || "",
      unitPrice: inv.unitPrice || "",
      paidAmount: inv.paidAmount || "",
      receivedDate: "",
    });
    setEditing(inv);
    setShowModal(true);
  };
  const close = () => {
    setShowModal(false);
    setEditing(null);
    setRevisionOf(null);
    setFormErrors({});
  };

  // Money already received → correct it with a credit note or an extra
  // invoice instead; a revision would show £0 received and look unpaid (B-32)
  const hasMoney = (inv) =>
    (Number(inv.paidAmount) || 0) > 0 || inv.status !== "unpaid";

  const openRevise = (inv) => {
    if (hasMoney(inv)) {
      toast.error(
        "Money has been received on this invoice — use a credit note (overcharged) or add an extra invoice (undercharged) instead.",
      );
      return;
    }
    setRevising(inv);
    setReviseNote("");
    setReviseKeepNumber(true);
    setShowRevise(true);
  };

  const openCreditNote = (inv) => {
    setCreditSource(inv || null);
    // Auto-generate credit note number
    let autoNum = "";
    if (inv) {
      const existing = invoices.filter(
        (x) => x.type === "credit_note" && x.originalInvoiceId === inv.id,
      );
      autoNum =
        existing.length === 0
          ? `CN-${inv.invoiceNumber}`
          : `CN-${inv.invoiceNumber}-${existing.length + 1}`;
    } else {
      // Standalone — use next invoice number with CN prefix
      const nums = invoices
        .map((x) => parseInt(x.invoiceNumber))
        .filter(Boolean);
      const next = nums.length ? Math.max(...nums) + 1 : 1;
      autoNum = `CN-${next}`;
    }
    setCreditForm({
      creditNumber: autoNum,
      amount: "",
      reason: "",
      invoiceDate: new Date().toISOString().split("T")[0],
    });
    setShowCreditNote(true);
  };

  const saveCreditNote = async () => {
    if (
      !creditForm.creditNumber?.trim() ||
      !creditForm.amount ||
      !creditForm.reason?.trim()
    )
      return;
    const amount = Math.abs(parseFloat(creditForm.amount)) || 0;
    const vatRate = Number(settings?.vatRate || 20);
    const netTotal = Math.round((amount / (1 + vatRate / 100)) * 100) / 100;
    const vat = Math.round((amount - netTotal) * 100) / 100;
    const record = {
      id: uid(),
      type: "credit_note",
      invoiceNumber: creditForm.creditNumber,
      originalInvoiceId: creditSource?.id || null,
      poNumber: creditSource?.poNumber || "",
      invoiceDate: creditForm.invoiceDate,
      month: creditSource?.month ?? currentMonth(),
      year: creditSource?.year ?? currentYear(),
      routeNumber: creditSource?.routeNumber || "",
      routeName: creditSource?.routeName || "",
      daysWorked: 0,
      unitPrice: 0,
      netTotal: -netTotal,
      vat: -vat,
      total: -amount,
      status: "paid",
      paidAmount: -amount,
      revisionNote: creditForm.reason,
      createdAt: Date.now(),
    };
    const saved = await setInvoices([...invoices, record]);
    if (!saved) return; // save failed — keep the form open (P0-11f)
    setShowCreditNote(false);
    setCreditSource(null);
  };

  const saveRevision = () => {
    if (!revising) return;
    const newNumber = reviseKeepNumber
      ? revising.invoiceNumber
      : `${revising.invoiceNumber}-R1`;
    const existing =
      !reviseKeepNumber && invoices.find((x) => x.invoiceNumber === newNumber);
    if (existing) {
      toast.error(`Revised invoice ${newNumber} already exists.`);
      return;
    }
    // Nothing is saved yet — the copy opens in the form, and the original
    // is only marked as replaced when the form is saved.
    const revised = {
      ...revising,
      id: uid(),
      invoiceNumber: newNumber,
      status: "unpaid",
      paidAmount: 0,
      isRevised: false,
      revisedBy: null,
      revisionNote: reviseNote,
      originalInvoiceId: revising.id,
      createdAt: Date.now(),
    };
    setShowRevise(false);
    setRevising(null);
    openEdit(revised);
    setRevisionOf({ original: revising, note: reviseNote });
  };

  // Days × unit price → net → VAT → total. Any box can still be typed over.
  const r2 = (n) => Math.round(n * 100) / 100;
  const fc = (k) => (e) => {
    const val = e.target.value;
    setForm((p) => {
      const next = { ...p, [k]: val };
      const pn = parseFloat(p.netTotal);
      const pv = parseFloat(p.vat);
      // keep the invoice's own VAT rate; a new one uses Settings
      const rate =
        pn > 0 && !isNaN(pv)
          ? Math.round((pv / pn) * 1000) / 1000
          : Number(settings?.vatRate ?? 20) / 100;
      // Days × price sets the net only on a one-line invoice — a multi-line
      // one (PA, a price change) keeps its net
      if ((k === "daysWorked" || k === "unitPrice") && !isMultiLine(p)) {
        const d = parseFloat(next.daysWorked);
        const u = parseFloat(next.unitPrice);
        if (isNaN(d) || isNaN(u)) return next;
        next.netTotal = String(r2(d * u));
      }
      const n = parseFloat(next.netTotal);
      if (isNaN(n)) return next;
      if (k !== "vat") next.vat = String(r2(n * rate));
      next.total = String(r2(n + (parseFloat(next.vat) || 0)));
      return next;
    });
  };

  const saveManual = async () => {
    const errs = {};
    if (!form.invoiceNumber?.trim()) errs.invoiceNumber = "Required";
    // B-19: an invoice number can only be used once
    const number = form.invoiceNumber?.trim().toLowerCase();
    if (
      number &&
      invoices.some(
        (x) =>
          x.id !== editing?.id &&
          // a revision may keep the number of the invoice it replaces
          x.id !== (revisionOf?.original.id ?? form.originalInvoiceId) &&
          String(x.invoiceNumber || "")
            .trim()
            .toLowerCase() === number,
      )
    )
      errs.invoiceNumber = `Invoice #${form.invoiceNumber.trim()} already exists`;
    if (!form.routeNumber?.trim()) errs.routeNumber = "Required";
    if (!form.total || isNaN(form.total) || Number(form.total) <= 0)
      errs.total = "Enter a valid amount";
    if (!form.month && form.month !== 0) errs.month = "Required";
    if (!form.year) errs.year = "Required";
    if (
      form.status === "partial" &&
      (!form.paidAmount || Number(form.paidAmount) <= 0)
    )
      errs.paidAmount = "Enter amount received";
    // Money received by hand needs the date it arrived, so cash-basis VAT
    // can count it (B-16). Saved as a one-line remittance.
    const undated = undatedFor(form);
    const prevPaid = Number(editing?.paidAmount) || 0;
    if (
      undated > 0.005 &&
      paidFor(form) > prevPaid + 0.005 &&
      !form.receivedDate
    )
      errs.receivedDate = "When was it received?";
    if (Object.keys(errs).length) {
      setFormErrors(errs);
      return;
    }
    setFormErrors({});
    // B-19: a second invoice for the same route and month is usually a
    // mistake (income and VAT counted twice) — ask first
    if (form.type !== "credit_note") {
      const same = invoices.find(
        (x) =>
          x.id !== editing?.id &&
          x.id !== revisionOf?.original.id &&
          !x.isRevised &&
          x.type !== "credit_note" &&
          cleanNum(x.routeNumber) === cleanNum(form.routeNumber) &&
          x.month === parseInt(form.month) &&
          x.year === parseInt(form.year),
      );
      if (same) {
        const yes = await showConfirm({
          title: `Route ${cleanNum(form.routeNumber)} already has a ${MONTHS[parseInt(form.month)]} invoice`,
          message: `Invoice #${same.invoiceNumber} (${fmt(same.total)}) is already recorded for this route and month. Only save this one if it's a separate charge, such as extra runs — to change the amount, edit or revise #${same.invoiceNumber} instead.`,
          type: "warning",
          confirmLabel: "Save anyway",
        });
        if (!yes) return;
      }
    }
    const { receivedDate, ...formFields } = form;
    // "Also covers next month" always means the month after this invoice's
    if (coveredMonth(formFields))
      formFields.notes = withCovers(
        formFields.notes,
        nextMonthOf(form.month, form.year),
      );
    const record = {
      id: editing?.id || uid(),
      ...formFields,
      month: parseInt(form.month),
      year: parseInt(form.year),
      daysWorked: parseFloat(form.daysWorked) || 0,
      unitPrice: parseFloat(form.unitPrice) || 0,
      netTotal: parseFloat(form.netTotal) || 0,
      vat: parseFloat(form.vat) || 0,
      total: parseFloat(form.total) || 0,
      paidAmount:
        form.status === "paid"
          ? parseFloat(form.total)
          : form.status === "partial"
            ? parseFloat(form.paidAmount) || 0
            : 0,
      createdAt: editing?.createdAt || Date.now(),
    };
    const original = revisionOf?.original;
    // A new invoice with nothing marked received: payments already received
    // for it on a remittance count straight away
    let waitingNote = "";
    if (!editing && !original && !(record.paidAmount > 0)) {
      const w = withWaitingPayments([record], invoices, remittances);
      Object.assign(record, w.invoices[0]);
      if (w.applied.length)
        waitingNote = `Already paid ${fmt(w.applied.reduce((t, a) => t + a.amount, 0))} — remittance #${w.applied.map((a) => a.paymentNumber).join(", #")}.`;
    }
    const saved = await setInvoices(
      original
        ? invoices
            .map((x) =>
              x.id === original.id
                ? {
                    ...x,
                    isRevised: true,
                    revisedBy: record.invoiceNumber,
                    revisionNote: revisionOf.note,
                  }
                : x,
            )
            .concat(record)
        : editing
          ? invoices.map((x) => (x.id === editing.id ? record : x))
          : [...invoices, record],
      {
        action: editing && !original ? "update" : "create",
        id: record.id,
        label: original
          ? `Invoice #${original.invoiceNumber} revised as #${record.invoiceNumber}${revisionOf.note ? ` — ${revisionOf.note}` : ""}`
          : `Invoice #${record.invoiceNumber} — Route ${record.routeNumber}`,
        changes:
          editing && !original
            ? {
                daysWorked: { from: editing.daysWorked, to: record.daysWorked },
                total: { from: editing.total, to: record.total },
                status: { from: editing.status, to: record.status },
              }
            : null,
      },
    );
    if (!saved) return; // save failed — keep the form open (P0-11f)
    if (undated > 0.005 && receivedDate) {
      const rem = {
        id: uid(),
        paymentNumber: `By hand ${record.invoiceNumber}`,
        total: undated,
        paymentDate: receivedDate,
        items: [{ invoiceNumber: record.invoiceNumber, amount: undated }],
        fileName: "Entered by hand on Invoices",
        createdAt: Date.now(),
      };
      setRemittances([...remittances, rem], {
        action: "create",
        id: rem.id,
        label: `Money received by hand: #${record.invoiceNumber} ${fmt(undated)}`,
      });
    }
    if (original)
      toast.success(
        `#${original.invoiceNumber} replaced by the corrected #${record.invoiceNumber}.`,
      );
    if (waitingNote) toast.success(waitingNote);
    close();
  };

  // Amount marked as received on the form, and how much of it has no date
  const paidFor = (fm) =>
    fm.type === "credit_note"
      ? 0
      : fm.status === "paid"
        ? parseFloat(fm.total) || 0
        : fm.status === "partial"
          ? parseFloat(fm.paidAmount) || 0
          : 0;
  const undatedFor = (fm) =>
    Math.round(
      (paidFor(fm) - remittedFor(remittances, fm.invoiceNumber, invoices)) *
        100,
    ) / 100;

  const del = async (id) => {
    const inv = invoices.find((x) => x.id === id);
    if (!inv) return;
    const isCN = inv.type === "credit_note";
    const no = `#${inv.invoiceNumber}`;

    // B-21: never leave payments, credit notes or revisions pointing at
    // an invoice that's gone (income, VAT and money owed would go wrong)
    const paidBy = isCN
      ? []
      : remittances.filter((r) =>
          (r.items || []).some(
            (it) =>
              invNum(it.invoiceNumber) === invNum(inv.invoiceNumber) ||
              liveInvoiceFor(invoices, it.invoiceNumber)?.id === inv.id,
          ),
        );
    const credits = isCN
      ? []
      : invoices.filter(
          (x) => x.type === "credit_note" && x.originalInvoiceId === inv.id,
        );
    const block = (title, message) =>
      showConfirm({ title, message, type: "warning", confirmLabel: "OK" });

    if (paidBy.length) {
      await block(
        `${no} has been paid — it can't be deleted`,
        `It's paid by ${paidBy
          .map(
            (r) =>
              `remittance ${r.paymentNumber || ""} (${r.paymentDate || "no date"})`,
          )
          .join(
            ", ",
          )}. Deleting it would leave that money with no invoice and make your income and VAT wrong. If the invoice was wrong, issue a credit note or a revision instead. If the payment was recorded by mistake, delete it on Remittances first.`,
      );
      return;
    }
    if (credits.length) {
      await block(
        `${no} has a credit note — it can't be deleted`,
        `Credit note ${credits.map((c) => `#${c.invoiceNumber}`).join(", ")} is against this invoice. Delete the credit note first if both were made by mistake.`,
      );
      return;
    }
    if (inv.isRevised) {
      await block(
        `${no} has been replaced — it's kept as a record`,
        `It was revised as #${inv.revisedBy}. The old version stays so you can see what was sent. To undo the revision, delete #${inv.revisedBy} and this one becomes current again.`,
      );
      return;
    }

    // Deleting a revision puts the original back as the current invoice
    const original =
      !isCN && inv.originalInvoiceId
        ? invoices.find((x) => x.id === inv.originalInvoiceId && x.isRevised)
        : null;

    const confirmed = await showConfirm({
      title: `Delete ${isCN ? "credit note" : "invoice"} ${no}?`,
      message: `Route ${cleanNum(inv.routeNumber || "")} — ${inv.routeName || ""}.${original ? ` The original #${original.invoiceNumber} becomes the current invoice again.` : ""} This cannot be undone.`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const ok = await setInvoices(
      invoices
        .filter((x) => x.id !== id)
        .map((x) =>
          original && x.id === original.id
            ? { ...x, isRevised: false, revisedBy: null }
            : x,
        ),
      {
        action: "delete",
        id,
        label: `${isCN ? "Credit note" : "Invoice"} ${no}${original ? ` (original #${original.invoiceNumber} restored)` : ""}`,
      },
    );
    if (ok !== false) toast.success(`${no} deleted.`);
  };

  const handleFiles = async (files) => {
    setParsing(true);
    setParseErr("");
    setPreview(null);
    try {
      const results = await Promise.allSettled(
        files.map((f) => parseInvoicePDF(f)),
      );
      const parsed = [];
      const errors = [];
      results.forEach((r, i) => {
        if (r.status === "fulfilled")
          parsed.push({ ...r.value, _id: uid(), _file: files[i].name });
        else
          errors.push(
            `${files[i].name}: ${r.reason?.message || "parse error"}`,
          );
      });
      if (errors.length) setParseErr(errors.join(" · "));
      if (parsed.length) setPreview(parsed);
    } catch (e) {
      setParseErr("Failed: " + e.message);
    }
    setParsing(false);
  };

  const updateRow = (id, key, val) =>
    setPreview((p) => p.map((r) => (r._id === id ? { ...r, [key]: val } : r)));

  const confirmImport = async () => {
    const existing = new Set(invoices.map((x) => x.invoiceNumber));
    const duplicates = preview.filter((r) => existing.has(r.invoiceNumber));
    const fresh = preview.filter((r) => !existing.has(r.invoiceNumber));

    if (duplicates.length > 0) {
      const nums = duplicates.map((r) => `#${r.invoiceNumber}`).join(", ");
      const confirmed = await showConfirm({
        title: `${duplicates.length} duplicate invoice${duplicates.length > 1 ? "s" : ""} found`,
        message: `${nums} already exist and will be skipped. Import the ${fresh.length} new invoice${fresh.length !== 1 ? "s" : ""}?`,
        type: "warning",
        confirmLabel: "Import new ones",
      });
      if (!confirmed) return;
    }

    if (fresh.length === 0) {
      toast.info("All invoices in this PDF already exist — nothing imported.");
      setPreview(null);
      return;
    }

    const imported = withWaitingPayments(
      fresh.map((r) => ({
        id: uid(),
        invoiceNumber: r.invoiceNumber,
        poNumber: r.poNumber,
        invoiceDate: r.invoiceDate,
        month: Number(r.month),
        year: Number(r.year),
        routeNumber: r.routeNumber,
        // Name from the Routes list — the PDF's wording can wrap and be
        // read as a fragment ("to")
        routeName: findRoute(r.routeNumber)?.name || r.routeName,
        daysWorked: Number(r.daysWorked) || 0,
        unitPrice: Number(r.unitPrice) || 0,
        netTotal: Number(r.netTotal) || 0,
        vat: Number(r.vat) || 0,
        total: Number(r.total) || 0,
        lines: r.lines || [],
        status: "unpaid",
        paidAmount: 0,
        fileName: r._file || r.fileName,
        isRevised: false,
        revisedBy: null,
        revisionNote: "",
        originalInvoiceId: null,
        remittanceId: null,
        createdAt: Date.now(),
      })),
      invoices,
      remittances,
    );
    // Payments that arrived before the invoice: marked paid now
    setInvoices([...invoices, ...imported.invoices]);
    setPreview(null);
    setParseErr("");
    const paidNow = new Set(imported.applied.map((a) => a.invoiceNumber)).size;
    toast.success(
      `${fresh.length} invoice${fresh.length !== 1 ? "s" : ""} imported${paidNow ? ` — ${paidNow} already paid on a remittance, marked paid` : ""}.`,
    );
  };

  const filtered = invoices
    .filter((x) => {
      if (!showCreditNotes && x.type === "credit_note") return false;
      if (statusF !== "all" && x.status !== statusF) return false;
      if (monthF !== "all" && x.month !== parseInt(monthF)) return false;
      if (yearF !== "all" && x.year !== parseInt(yearF)) return false;
      if (search) {
        const q = search.toLowerCase();
        if (
          !x.invoiceNumber?.includes(search) &&
          !x.routeNumber?.includes(search) &&
          !x.routeName?.toLowerCase().includes(q)
        )
          return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aNum = parseInt(a.invoiceNumber) || 0;
      const bNum = parseInt(b.invoiceNumber) || 0;
      return bNum - aNum;
    });

  const totalF = filtered.reduce((s, x) => s + (x.total || 0), 0);
  const paidF = filtered.reduce((s, x) => s + (x.paidAmount || 0), 0);

  // Edit / Revise / Credit note / PDF / Delete — shared by table and phone cards
  const renderActions = (inv) => (
    <>
      <button className="btn-ghost" onClick={() => openEdit(inv)}>
        Edit
      </button>
      {!inv.isRevised &&
        !inv.originalInvoiceId &&
        inv.type !== "credit_note" &&
        !hasMoney(inv) && (
          <button
            className="btn-ghost text-amber-600 dark:text-amber-400"
            onClick={() => openRevise(inv)}
          >
            Revise
          </button>
        )}
      {inv.type !== "credit_note" && hasMoney(inv) && (
        <button
          className="btn-ghost text-purple-600 dark:text-purple-400"
          onClick={() => openCreditNote(inv)}
        >
          CN
        </button>
      )}
      {inv.type === "credit_note" && (
        <button
          className="btn-ghost text-purple-600 dark:text-purple-400"
          onClick={() => {
            const blob = generateCreditNotePDFBlob({
              creditNote: inv,
              settings,
              recipient: null,
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `credit-note-${inv.invoiceNumber}.pdf`;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          ↓ PDF
        </button>
      )}
      <button
        className="btn-ghost text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
        onClick={() => del(inv.id)}
      >
        Del
      </button>
    </>
  );

  // Credit note / superseded / revised labels
  const renderTags = (inv) => (
    <>
      {inv.type === "credit_note" && (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400">
          CREDIT NOTE
        </span>
      )}
      {inv.isRevised && <span className="chip-red text-xs">superseded</span>}
      {reviseIds.has(inv.id) && (
        <span
          className="chip-red text-xs"
          title="Its days no longer match attendance"
        >
          needs revising
        </span>
      )}
      {isBeforeBooks(settings, inv.month, inv.year) && (
        <span
          className="chip-gray text-xs"
          title="Before your books start — counts only for money still to come in"
        >
          brought forward
        </span>
      )}
      {inv.originalInvoiceId && inv.type !== "credit_note" && (
        <span className="chip-blue text-xs">revised</span>
      )}
      <NoteCount type="invoice" item={inv} month={inv.month} year={inv.year} />
    </>
  );

  // From the Not invoiced grid: open the generator for one route and month
  const generateFor = (route, month, year) => {
    if (billingRecipients.filter((r) => r.active).length === 0) {
      toast.error(
        "Add a billing recipient in Settings before generating invoices.",
      );
      return;
    }
    const defaultR =
      billingRecipients.find((r) => r.isDefault && r.active) ||
      billingRecipients.find((r) => r.active) ||
      null;
    const rid = defaultR?.id || "";
    setGenRecipientId(rid);
    setGenStartNum(nextInvoiceNum(rid));
    setGenMonth(month);
    setGenYear(year);
    // Only this route is shown and filled in
    const { days, bandDays } = buildPreFill(month, year, route.id);
    setGenFocusId(route.id);
    setGenRate(rateFor(route.id, month, year));
    setGenDays(days);
    setGenBandDays(bandDays);
    setGenCover({});
    setGenNotes({});
    setShowGen(true);
  };

  // Rates for one route and month: the ones saved with that month's hold,
  // else the route's current rates
  const rateFor = (routeId, month, year) => {
    const r = routes.find((x) => x.id === routeId);
    const h = invoiceHolds.find(
      (x) =>
        x.routeId === routeId &&
        x.month === month &&
        x.year === year &&
        x.status === "on_hold",
    );
    return {
      day: String(h?.dayRate ?? r?.dailyRate ?? ""),
      pa: String(h?.paDayRate ?? r?.paDailyRate ?? ""),
      fromHold: h?.dayRate != null,
    };
  };
  const rateNum = (v, fallback) =>
    v === "" || v == null ? Number(fallback) || 0 : Number(v) || 0;

  // Routes listed in the generator: just the focused one (even if it has
  // since ended), with the rates typed in the rate boxes, or every active route
  const genFocusOrig = genFocusId
    ? routes.find((r) => r.id === genFocusId)
    : null;
  const genRoutes = genFocusId
    ? routes
        .filter((r) => r.id === genFocusId)
        .map((r) =>
          genRate
            ? {
                ...r,
                dailyRate: rateNum(genRate.day, r.dailyRate),
                paDailyRate: rateNum(genRate.pa, r.paDailyRate),
              }
            : r,
        )
    : routes.filter((r) => r.active && !r.suspended);
  const genFocusRoute = genFocusId ? genRoutes[0] : null;

  // Numbers this run would use that already belong to another invoice
  const genCount = genRoutes.filter(
    (r) => genDays[r.id] || Object.keys(genBandDays[r.id] || {}).length > 0,
  ).length;
  const usedNumbers = new Set(invoices.map((x) => String(x.invoiceNumber)));
  const genClashes =
    parseInt(genStartNum) > 0
      ? Array.from({ length: genCount }, (_, i) =>
          String(parseInt(genStartNum) + i),
        ).filter((n) => usedNumbers.has(n))
      : [];

  // From the grid: show that invoice in the list
  const viewInvoice = (inv) => {
    setSearch(inv.invoiceNumber);
    setMonthF(inv.month);
    setYearF(inv.year);
    setStatusF("all");
    switchView("list");
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Invoices"
        subtitle={`${invoices.length} total · ${invoices.filter((x) => x.status === "unpaid").length} unpaid`}
        actions={
          <div className="flex gap-2">
            <button
              className="btn-secondary"
              onClick={() => {
                if (billingRecipients.filter((r) => r.active).length === 0) {
                  toast.error(
                    "Add a billing recipient in Settings before generating invoices.",
                  );
                  return;
                }
                const defaultR =
                  billingRecipients.find((r) => r.isDefault && r.active) ||
                  billingRecipients.find((r) => r.active) ||
                  null;
                const rid = defaultR?.id || "";
                setGenRecipientId(rid);
                setGenStartNum(nextInvoiceNum(rid));
                const { days, bandDays } = buildPreFill(genMonth, genYear);
                setGenFocusId(null);
                setGenDays(days);
                setGenBandDays(bandDays);
                setGenCover({});
                setGenNotes({});
                setShowGen(true);
              }}
            >
              Generate invoices
            </button>
            <button className="btn-primary" onClick={openAdd}>
              + Add manually
            </button>
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex gap-1 px-4 sm:px-6 border-b border-gray-200 dark:border-gray-800 flex-shrink-0 overflow-x-auto">
        {[
          { key: "list", label: "Invoices" },
          { key: "gaps", label: "Not invoiced" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => switchView(t.key)}
            className={`px-4 py-2.5 whitespace-nowrap text-sm border-b-2 -mb-px transition-colors ${
              view === t.key
                ? "border-blue-600 text-blue-700 dark:text-blue-400 font-medium"
                : "border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view === "gaps" ? (
        <div className="page-body">
          <InvoiceGrid
            onGenerate={generateFor}
            onViewInvoice={viewInvoice}
            focusRouteId={gridFocusId}
            onClearFocus={() => setGridFocusId(null)}
          />
        </div>
      ) : (
        <div className="page-body">
          {/* Drop zone */}
          {!preview && (
            <>
              <DropZone
                onFiles={handleFiles}
                label={
                  parsing
                    ? "Parsing PDFs…"
                    : "Drop invoice PDFs here to bulk import"
                }
                sublabel="Supports multiple files — drop all invoices for a month at once"
              />
              {parseErr && (
                <div className="alert-danger text-sm text-red-700 dark:text-red-400">
                  {parseErr}
                </div>
              )}
              {toRevise.length > 0 && (
                <div className="alert-danger text-sm">
                  <p className="font-medium text-red-800 dark:text-red-300">
                    ⚠ {toRevise.length} invoice
                    {toRevise.length !== 1 ? "s" : ""} no longer match
                    attendance
                  </p>
                  <p className="text-xs text-red-700 dark:text-red-400 mt-0.5">
                    Attendance changed after invoicing. Revise it (not paid
                    yet), credit the difference (paid), fix attendance — or mark
                    it as checked if {clientLabelOf(billingRecipients)} agreed.
                  </p>
                  <div className="mt-2 space-y-2">
                    {toRevise.map((x) => {
                      const inv = x.invoice;
                      return (
                        <div
                          key={inv.id}
                          className="flex flex-wrap items-center gap-2 bg-white dark:bg-gray-800 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2"
                        >
                          <span className="text-xs text-gray-800 dark:text-gray-200 flex-1 min-w-[12rem]">
                            <span className="font-semibold">
                              #{inv.invoiceNumber}
                            </span>{" "}
                            · Route {cleanNum(x.route.number)} ·{" "}
                            {MONTHS_SHORT[inv.month]} {inv.year}: invoiced{" "}
                            {x.invoiced} day{x.invoiced !== 1 ? "s" : ""},
                            attendance now {x.recorded}
                          </span>
                          <button
                            className="btn-secondary text-xs py-1"
                            onClick={() =>
                              hasMoney(inv)
                                ? openCreditNote(inv)
                                : openRevise(inv)
                            }
                          >
                            {hasMoney(inv) ? "Credit note" : "Revise"}
                          </button>
                          <button
                            className="btn-ghost text-xs py-1"
                            onClick={() => {
                              localStorage.setItem("att_month", inv.month);
                              localStorage.setItem("att_year", inv.year);
                              navigate("/attendance");
                            }}
                          >
                            Open attendance
                          </button>
                          <button
                            className="btn-ghost text-xs py-1"
                            onClick={async () => {
                              const reason = await showConfirm({
                                title: `Mark #${inv.invoiceNumber} as checked?`,
                                message: `Invoiced ${x.invoiced} days, attendance has ${x.recorded}. The flag clears — and comes back if attendance changes again.`,
                                input: {
                                  label: "Reason",
                                  placeholder: `e.g. ${clientLabelOf(billingRecipients)} agreed to pay the inset day`,
                                  required: true,
                                },
                                type: "info",
                                confirmLabel: "Mark as checked",
                              });
                              if (!reason) return;
                              const saved = await setInvoices(
                                invoices.map((i) =>
                                  i.id === inv.id
                                    ? {
                                        ...i,
                                        notes: withChecked(
                                          i.notes,
                                          x.recorded,
                                          reason,
                                        ),
                                      }
                                    : i,
                                ),
                              );
                              if (saved)
                                toast.success(
                                  `#${inv.invoiceNumber} marked as checked.`,
                                );
                            }}
                          >
                            Mark as checked
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {(() => {
                // Imported before lines were read: a multi-line invoice may
                // have only its first line's days
                const check = invoices.filter(
                  (i) =>
                    !i.isRevised &&
                    i.type !== "credit_note" &&
                    !(i.lines?.length > 1) &&
                    isMultiLine(i) &&
                    !linesChecked(i), // "Days are right" confirmed
                );
                if (!check.length) return null;
                return (
                  <div className="alert-warn text-sm">
                    <p className="font-medium text-amber-800 dark:text-amber-300">
                      ⚠ {check.length} invoice{check.length !== 1 ? "s" : ""}{" "}
                      with more than one charge — check the days are right
                    </p>
                    <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                      Days × unit price doesn&apos;t equal the net, so the
                      invoice has another line (PA, a price change…). Days
                      should be all the days invoiced. Open each and read its
                      lines from the PDF — or, without the PDF, confirm the days
                      are right.
                    </p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {check.map((i) => (
                        <span
                          key={i.id}
                          className="inline-flex items-center text-xs bg-white dark:bg-gray-800 border border-amber-200 dark:border-amber-700 rounded-full overflow-hidden"
                        >
                          <button
                            className="text-amber-700 dark:text-amber-400 pl-2.5 pr-2 py-1 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                            onClick={() => openEdit(i)}
                          >
                            #{i.invoiceNumber} · {i.daysWorked || 0} days
                          </button>
                          <button
                            className="text-green-700 dark:text-green-400 border-l border-amber-200 dark:border-amber-700 px-2 py-1 hover:bg-green-50 dark:hover:bg-green-900/20"
                            title="The days are right — stop listing it"
                            onClick={async () => {
                              const reason = await showConfirm({
                                title: `Days are right on #${i.invoiceNumber}?`,
                                message: `${i.daysWorked || 0} days × ${fmt(i.unitPrice)} isn't the ${fmt(i.netTotal)} net, so the invoice has another charge. Confirm ${i.daysWorked || 0} days is right and say what the other charge is. It's listed again if the days, unit price or net change.`,
                                input: {
                                  label: "The other charge",
                                  placeholder: "e.g. PA line, mileage extra",
                                  required: true,
                                },
                                type: "info",
                                confirmLabel: "Days are right",
                              });
                              if (!reason) return;
                              await setInvoices(
                                invoices.map((x) =>
                                  x.id === i.id
                                    ? {
                                        ...x,
                                        notes: withLinesChecked(x, reason),
                                      }
                                    : x,
                                ),
                              );
                            }}
                          >
                            ✓ Days right
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {/* Preview table */}
          {preview && (
            <div className="card overflow-hidden border-blue-200 dark:border-blue-800">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-5 py-3 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-100 dark:border-blue-800">
                <div>
                  <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">
                    {preview.length} invoice{preview.length > 1 ? "s" : ""}{" "}
                    parsed — review before importing
                  </p>
                  <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                    You can edit any field before confirming.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn-secondary text-xs"
                    onClick={() => setPreview(null)}
                  >
                    Cancel
                  </button>
                  <button
                    className="btn-primary text-xs"
                    onClick={confirmImport}
                  >
                    ✓ Import {preview.length} invoice
                    {preview.length > 1 ? "s" : ""}
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="thead-row">
                      <th className="th">Invoice #</th>
                      <th className="th">Route</th>
                      <th className="th">PO</th>
                      <th className="th">Period</th>
                      <th className="th-r">Days</th>
                      <th className="th-r">Unit price</th>
                      <th className="th-r">Net</th>
                      <th className="th-r">VAT</th>
                      <th className="th-r">Total</th>
                      <th className="th">Match</th>
                      <th className="th"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {preview.map((r) => {
                      const match = findRoute(r.routeNumber);
                      return (
                        <tr
                          key={r._id}
                          className="hover:bg-gray-50 dark:hover:bg-gray-700/30"
                        >
                          <td className="td">
                            <input
                              className="input w-20 font-mono text-xs py-1"
                              value={r.invoiceNumber}
                              onChange={(e) =>
                                updateRow(
                                  r._id,
                                  "invoiceNumber",
                                  e.target.value,
                                )
                              }
                            />
                          </td>
                          <td className="td">
                            <span className="text-xs font-medium text-gray-900 dark:text-gray-100">
                              {r.routeNumber}
                            </span>{" "}
                            <span className="text-xs text-gray-400 dark:text-gray-500">
                              {match?.name || r.routeName}
                            </span>
                            {r.lines?.length > 1 && (
                              <div className="mt-1 space-y-0.5">
                                {r.lines.map((l, j) => (
                                  <div
                                    key={j}
                                    className="text-[11px] text-gray-500 dark:text-gray-400"
                                  >
                                    {l.description} · {l.qty} ×{" "}
                                    {fmt(l.unitPrice)}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="td font-mono text-xs text-gray-400 dark:text-gray-500">
                            {r.poNumber}
                          </td>
                          <td className="td text-xs">
                            {MONTHS_SHORT[r.month]} {r.year}
                          </td>
                          <td className="td-r">
                            <input
                              className="input w-16 text-right text-xs py-1"
                              type="number"
                              value={r.daysWorked}
                              onChange={(e) =>
                                updateRow(r._id, "daysWorked", e.target.value)
                              }
                            />
                          </td>
                          <td className="td-r">
                            <input
                              className="input w-24 text-right text-xs py-1"
                              type="number"
                              step="0.01"
                              value={r.unitPrice}
                              onChange={(e) =>
                                updateRow(r._id, "unitPrice", e.target.value)
                              }
                            />
                          </td>
                          <td className="td-r font-medium">
                            {fmt(r.netTotal)}
                          </td>
                          <td className="td-r text-gray-400 dark:text-gray-500">
                            {fmt(r.vat)}
                          </td>
                          <td className="td-r font-semibold">{fmt(r.total)}</td>
                          <td className="td">
                            {match ? (
                              <span className="chip-green">✓ route found</span>
                            ) : (
                              <span className="chip-amber">new route</span>
                            )}
                            {(() => {
                              // Paid before it was imported?
                              const w = withWaitingPayments(
                                [
                                  {
                                    invoiceNumber: r.invoiceNumber,
                                    total: r.total,
                                  },
                                ],
                                invoices,
                                remittances,
                              ).applied;
                              return w.length ? (
                                <span className="chip-green block mt-1 w-fit">
                                  ✓ already paid{" "}
                                  {fmt(w.reduce((t, a) => t + a.amount, 0))} —
                                  remittance #{w[0].paymentNumber}
                                </span>
                              ) : null;
                            })()}
                          </td>
                          <td className="td">
                            <button
                              className="text-gray-400 hover:text-red-500 text-xs"
                              onClick={() =>
                                setPreview((p) =>
                                  p.filter((x) => x._id !== r._id),
                                )
                              }
                            >
                              ✕
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex items-center gap-3 flex-wrap">
            <input
              className="input w-full sm:w-52"
              placeholder="Search invoices…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="input flex-1 min-w-[8.5rem] sm:flex-none sm:w-32"
              value={statusF}
              onChange={(e) => setStatusF(e.target.value)}
            >
              <option value="all">All statuses</option>
              {STATUS_OPTS.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
            <select
              className="input flex-1 min-w-[8.5rem] sm:flex-none sm:w-36"
              value={monthF}
              onChange={(e) => setMonthF(e.target.value)}
            >
              <option value="all">All months</option>
              {MONTHS.map((m, i) => (
                <option key={i} value={i}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className="input flex-1 min-w-[7rem] sm:flex-none sm:w-28"
              value={yearF}
              onChange={(e) => {
                setYearF(e.target.value);
                localStorage.setItem("invoices_year", e.target.value);
              }}
            >
              <option value="all">All years</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showCreditNotes}
                onChange={(e) => setShowCreditNotes(e.target.checked)}
                className="w-3.5 h-3.5 rounded"
              />
              Show credit notes
            </label>
            <button
              className="btn-ghost text-xs text-purple-600 dark:text-purple-400"
              onClick={() => openCreditNote(null)}
            >
              + Standalone credit note
            </button>
            {filtered.length > 0 && (
              <span className="w-full sm:w-auto sm:ml-auto text-sm text-gray-500 dark:text-gray-400">
                {filtered.length} ·{" "}
                <span className="font-medium text-gray-900 dark:text-gray-100">
                  {fmt(totalF)}
                </span>{" "}
                ·{" "}
                <span className="text-green-700 dark:text-green-400 font-medium">
                  {fmt(paidF)}
                </span>{" "}
                received
              </span>
            )}
          </div>

          {/* Table */}
          {filtered.length === 0 ? (
            <EmptyState
              icon="🧾"
              title="No invoices found"
              description="Drop your invoice PDFs above to bulk import, or add one manually."
            />
          ) : (
            <>
              {/* Phones: one card per invoice */}
              <div className="md:hidden space-y-2">
                {filtered.map((inv) => (
                  <div key={inv.id} className="card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                            #{inv.invoiceNumber}
                          </p>
                          {renderTags(inv)}
                        </div>
                        <p className="text-sm text-gray-700 dark:text-gray-300">
                          Route {cleanNum(inv.routeNumber)}
                          {otherRoutes(inv, routes).map(
                            (rn) => ` + ${cleanNum(rn)}`,
                          )}{" "}
                          · {inv.routeName}
                        </p>
                        <p className="muted">
                          {MONTHS_SHORT[inv.month]} {inv.year}
                          {inv.daysWorked ? ` · ${inv.daysWorked} days` : ""}
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-base font-semibold text-gray-900 dark:text-gray-100">
                          {fmt(inv.total)}
                        </p>
                        <div className="mt-1">
                          <Badge type={inv.status} />
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-gray-500 dark:text-gray-400">
                      <span>Net {fmt(inv.netTotal)}</span>
                      <span>VAT {fmt(inv.vat)}</span>
                      {inv.paidAmount > 0 && (
                        <span className="text-green-700 dark:text-green-400 font-medium">
                          Received {fmt(inv.paidAmount)}
                        </span>
                      )}
                    </div>
                    {inv.revisionNote && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                        {inv.revisionNote}
                      </p>
                    )}
                    {inv.notes && (
                      <p className="text-xs text-amber-600 dark:text-amber-400 italic mt-1">
                        {inv.notes}
                      </p>
                    )}
                    <div className="flex gap-1 flex-wrap mt-2 -ml-2">
                      {renderActions(inv)}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tablets and desktop: table */}
              <div className="hidden md:block card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full">
                    <thead>
                      <tr className="thead-row">
                        <th className="th">Invoice #</th>
                        <th className="th">Route</th>
                        <th className="th">Period</th>
                        <th className="th-r">Days</th>
                        <th className="th-r">Net</th>
                        <th className="th-r">VAT</th>
                        <th className="th-r">Total</th>
                        <th className="th-r">Received</th>
                        <th className="th">Status</th>
                        <th className="th"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                      {filtered.map((inv) => (
                        <tr key={inv.id} className="tr">
                          <td className="td">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                                #{inv.invoiceNumber}
                              </p>
                              {renderTags(inv)}
                            </div>
                            {inv.poNumber && (
                              <p className="font-mono text-xs text-gray-400 dark:text-gray-500">
                                {inv.poNumber}
                              </p>
                            )}
                            {inv.revisionNote && (
                              <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                                {inv.revisionNote}
                              </p>
                            )}
                          </td>
                          <td className="td">
                            <p className="text-sm text-gray-900 dark:text-gray-100">
                              Route {cleanNum(inv.routeNumber)}
                              {otherRoutes(inv, routes).map(
                                (rn) => ` + ${cleanNum(rn)}`,
                              )}
                            </p>
                            <p className="muted">{inv.routeName}</p>
                            {inv.notes && (
                              <p className="text-xs text-amber-600 dark:text-amber-400 italic mt-0.5">
                                {inv.notes}
                              </p>
                            )}
                          </td>
                          <td className="td text-gray-600 dark:text-gray-400">
                            {MONTHS_SHORT[inv.month]} {inv.year}
                          </td>
                          <td className="td-r text-gray-500 dark:text-gray-400">
                            {inv.daysWorked || "—"}
                          </td>
                          <td className="td-r text-gray-600 dark:text-gray-400">
                            {fmt(inv.netTotal)}
                          </td>
                          <td className="td-r text-gray-400 dark:text-gray-500 text-xs">
                            {fmt(inv.vat)}
                          </td>
                          <td className="td-r font-semibold text-gray-900 dark:text-gray-100">
                            {fmt(inv.total)}
                          </td>
                          <td className="td-r font-medium text-green-700 dark:text-green-400">
                            {inv.paidAmount > 0 ? fmt(inv.paidAmount) : "—"}
                          </td>
                          <td className="td">
                            <Badge type={inv.status} />
                          </td>
                          <td className="td">
                            <div className="flex gap-1 flex-wrap">
                              {renderActions(inv)}
                            </div>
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
      )}

      {showGen && (
        <Modal
          title={
            genFocusRoute
              ? `Generate invoice · Route ${cleanNum(genFocusRoute.number)}`
              : "Generate invoices"
          }
          onClose={() => setShowGen(false)}
          size="lg"
        >
          <div className="space-y-4">
            {genFocusRoute && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-3 py-2.5 text-sm">
                <span className="text-blue-800 dark:text-blue-300">
                  Only{" "}
                  <b>
                    Route {cleanNum(genFocusRoute.number)} · {MONTHS[genMonth]}{" "}
                    {genYear}
                  </b>{" "}
                  will be invoiced.
                </span>
                <button
                  type="button"
                  className="btn-ghost text-xs self-start sm:self-auto"
                  onClick={() => {
                    const { days, bandDays } = buildPreFill(genMonth, genYear);
                    setGenFocusId(null);
                    setGenDays(days);
                    setGenBandDays(bandDays);
                    setGenCover({});
                  }}
                >
                  Show all routes
                </button>
              </div>
            )}
            {/* Notes for these routes this month — read before invoicing */}
            <NotesBanner
              month={genMonth}
              year={genYear}
              items={genRoutes.map((r) => ({ type: "route", id: r.id }))}
              categories={["invoicing", "route"]}
              addLink={genFocusOrig ? makeLink("route", genFocusOrig) : null}
            />
            {genFocusRoute && genRate && (
              <div className="space-y-1">
                <FormGrid cols={2}>
                  <FormField label="Contract rate (£/day)">
                    <input
                      className="input"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={genRate.day}
                      onChange={(e) =>
                        setGenRate((g) => ({ ...g, day: e.target.value }))
                      }
                    />
                    {rateNum(genRate.day, 0) !==
                      Number(genFocusOrig?.dailyRate || 0) && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Route's current rate:{" "}
                        {fmt(genFocusOrig?.dailyRate || 0)} ·{" "}
                        <button
                          type="button"
                          className="text-blue-600 dark:text-blue-400 font-medium underline underline-offset-2 py-1"
                          onClick={() =>
                            setGenRate((g) => ({
                              ...g,
                              day: String(genFocusOrig?.dailyRate ?? ""),
                            }))
                          }
                        >
                          Use this
                        </button>
                      </p>
                    )}
                  </FormField>
                  {genFocusRoute.primaryPAId && (
                    <FormField label="PA rate (£/day)">
                      <input
                        className="input"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={genRate.pa}
                        onChange={(e) =>
                          setGenRate((g) => ({ ...g, pa: e.target.value }))
                        }
                      />
                      {rateNum(genRate.pa, 0) !==
                        Number(genFocusOrig?.paDailyRate || 0) && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          Route's current rate:{" "}
                          {fmt(genFocusOrig?.paDailyRate || 0)} ·{" "}
                          <button
                            type="button"
                            className="text-blue-600 dark:text-blue-400 font-medium underline underline-offset-2 py-1"
                            onClick={() =>
                              setGenRate((g) => ({
                                ...g,
                                pa: String(genFocusOrig?.paDailyRate ?? ""),
                              }))
                            }
                          >
                            Use this
                          </button>
                        </p>
                      )}
                    </FormField>
                  )}
                </FormGrid>
                {genRate.fromHold && (
                  <p className="text-xs text-purple-700 dark:text-purple-400">
                    ⏸ Filled in from the rate saved when this month was put on
                    hold.
                  </p>
                )}
              </div>
            )}
            {billingRecipients.length > 0 && (
              <FormField label="Bill to">
                <select
                  className="input"
                  value={genRecipientId}
                  onChange={(e) => {
                    setGenRecipientId(e.target.value);
                    setGenStartNum(nextInvoiceNum(e.target.value));
                  }}
                >
                  <option value="">No recipient selected</option>
                  {billingRecipients
                    .filter((r) => r.active)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.isDefault ? " (default)" : ""}
                      </option>
                    ))}
                </select>
              </FormField>
            )}
            <FormGrid cols={3}>
              <FormField label="Month">
                <select
                  className="input"
                  value={genMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setGenMonth(m);
                    if (genFocusId) setGenRate(rateFor(genFocusId, m, genYear));
                    const { days, bandDays } = buildPreFill(
                      m,
                      genYear,
                      genFocusId,
                    );
                    setGenDays(days);
                    setGenBandDays(bandDays);
                    setGenCover({});
                  }}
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
                  value={genYear}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setGenYear(y);
                    if (genFocusId)
                      setGenRate(rateFor(genFocusId, genMonth, y));
                    const { days, bandDays } = buildPreFill(
                      genMonth,
                      y,
                      genFocusId,
                    );
                    setGenDays(days);
                    setGenBandDays(bandDays);
                    setGenCover({});
                  }}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Invoice date">
                <input
                  className="input"
                  type="date"
                  value={genDate}
                  onChange={(e) => setGenDate(e.target.value)}
                />
              </FormField>
            </FormGrid>

            <FormField
              label="Starting invoice number"
              hint="Each route gets the next number automatically"
            >
              <input
                className="input font-mono w-40"
                value={genStartNum}
                onChange={(e) => setGenStartNum(e.target.value)}
                placeholder="1433"
              />
              {genClashes.length > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                  ⚠ {genClashes.map((n) => `#${n}`).join(", ")}{" "}
                  {genClashes.length === 1 ? "is" : "are"} already used. Next
                  free number: {nextInvoiceNum(genRecipientId)} ·{" "}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2 py-1"
                    onClick={() =>
                      setGenStartNum(nextInvoiceNum(genRecipientId))
                    }
                  >
                    Use it
                  </button>
                </p>
              )}
            </FormField>

            <div className="pt-1 border-t border-gray-100 dark:border-gray-700">
              <p className="label mb-3">
                {genFocusRoute
                  ? "Days worked"
                  : "Active routes — enter days worked"}
              </p>
              {genRoutes.length === 0 ? (
                <p className="text-sm text-gray-400 dark:text-gray-500">
                  No active routes. Add routes first.
                </p>
              ) : (
                <div className="space-y-2">
                  {genRoutes.map((r) => (
                    <div
                      key={r.id}
                      className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                            Route {cleanNum(r.number)} — {r.name}
                          </p>
                          <p className="muted">PO: {r.poNumber || "—"}</p>
                          {(() => {
                            // Pre-invoice check: attendance against schedule
                            const c = preInvoiceCheck({
                              route: r,
                              attendance,
                              holidays,
                              month: genMonth,
                              year: genYear,
                            });
                            const days = Number(genDays[r.id]) || 0;
                            const noBands = !r.rateBands?.length;
                            // Next month's days added on purpose aren't a mismatch
                            const differs =
                              noBands &&
                              days > 0 &&
                              days - (genCover[r.id] || 0) !== c.run;
                            // The route ends next month: offer its days up
                            // to the last run day on this invoice
                            const nx = nextMonthOf(genMonth, genYear);
                            const nxKey = `${nx.year}-${String(nx.month + 1).padStart(2, "0")}`;
                            const coverN = r.lastRunDay?.startsWith(nxKey)
                              ? coveredDays({
                                  route: r,
                                  attendance,
                                  holidays,
                                  ...nx,
                                })
                              : 0;
                            return (
                              <div className="text-xs mt-1 space-y-0.5">
                                <p className="text-gray-500 dark:text-gray-400">
                                  Schedule {c.expected} · attendance {c.run} run
                                  {c.noRun ? ` · ${c.noRun} no-run` : ""}
                                </p>
                                {differs && (
                                  <p className="text-red-600 dark:text-red-400">
                                    ⚠ Invoicing {days} days — attendance has{" "}
                                    {c.run}
                                  </p>
                                )}
                                {c.issues.map((i) => (
                                  <p
                                    key={i.kind}
                                    className="text-amber-700 dark:text-amber-400"
                                  >
                                    ⚠ {i.text}
                                  </p>
                                ))}
                                {coverN > 0 && (
                                  <label className="flex items-start gap-2 mt-1 p-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      className="mt-0.5"
                                      checked={!!genCover[r.id]}
                                      onChange={(e) => {
                                        const on = e.target.checked;
                                        const add = on ? coverN : 0;
                                        const was = genCover[r.id] || 0;
                                        setGenDays((p) => ({
                                          ...p,
                                          [r.id]: String(
                                            Math.max(
                                              0,
                                              (Number(p[r.id]) || 0) -
                                                was +
                                                add,
                                            ),
                                          ),
                                        }));
                                        setGenCover((p) => ({
                                          ...p,
                                          [r.id]: add,
                                        }));
                                      }}
                                    />
                                    <span>
                                      Route ends on{" "}
                                      {new Date(
                                        r.lastRunDay.replace(/-/g, "/"),
                                      ).toLocaleDateString("en-GB", {
                                        day: "numeric",
                                        month: "short",
                                      })}
                                      . Include 1–
                                      {Number(r.lastRunDay.slice(8, 10))}{" "}
                                      {MONTHS[nx.month].slice(0, 3)} ({coverN}{" "}
                                      day{coverN !== 1 ? "s" : ""}) on this
                                      invoice?
                                    </span>
                                  </label>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        {(!r.rateBands || r.rateBands.length === 0) && (
                          <div className="space-y-1.5 w-full">
                            <div className="flex items-center gap-3">
                              <div className="text-right">
                                <input
                                  className="input w-20 text-center"
                                  type="number"
                                  min="0"
                                  placeholder="Days"
                                  value={genDays[r.id] || ""}
                                  onChange={(e) =>
                                    setGenDays((p) => ({
                                      ...p,
                                      [r.id]: e.target.value,
                                    }))
                                  }
                                />
                                {(() => {
                                  const attDays = getAttendanceDays(
                                    r.id,
                                    genMonth,
                                    genYear,
                                  );
                                  return attDays > 0 ? (
                                    <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-0.5">
                                      📋 {attDays}d from register
                                    </p>
                                  ) : null;
                                })()}
                              </div>
                              <span className="text-sm font-medium text-gray-700 dark:text-gray-300 w-24 text-right">
                                {genDays[r.id]
                                  ? fmt(Number(genDays[r.id]) * r.dailyRate)
                                  : "—"}
                              </span>
                            </div>
                            {/* Partial month note — shown when days look fewer than expected */}
                            <input
                              className="input text-xs py-1"
                              value={genNotes[r.id] || ""}
                              onChange={(e) =>
                                setGenNotes((p) => ({
                                  ...p,
                                  [r.id]: e.target.value,
                                }))
                              }
                              placeholder="Note (optional) e.g. Route cancelled from 15th — 8 days only"
                            />
                          </div>
                        )}
                      </div>
                      {r.rateBands?.length > 0 &&
                        (() => {
                          const additiveBands = r.rateBands.filter(
                            (b) => b.isAdditive,
                          );
                          const replacementBands = r.rateBands.filter(
                            (b) => !b.isAdditive,
                          );
                          const allAdditive =
                            replacementBands.length === 0 &&
                            additiveBands.length > 0;
                          const hasDatedReplacement = replacementBands.some(
                            (b) => b.effectiveFrom,
                          );
                          const datedBand = replacementBands.find(
                            (b) => b.effectiveFrom,
                          );
                          return (
                            <div className="space-y-1.5 pt-1">
                              {(allAdditive || replacementBands.length > 0) && (
                                <div className="flex items-center gap-3">
                                  <span className="text-xs text-gray-600 dark:text-gray-400 flex-1">
                                    {hasDatedReplacement
                                      ? `Before ${new Date(datedBand.effectiveFrom).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} (${fmt(r.dailyRate)}/day)`
                                      : `Standard run (${fmt(r.dailyRate)}/day)`}
                                  </span>
                                  <div className="text-right">
                                    <input
                                      className="input w-20 text-center"
                                      type="number"
                                      min="0"
                                      placeholder="Days"
                                      value={genDays[r.id] || ""}
                                      onChange={(e) =>
                                        setGenDays((p) => ({
                                          ...p,
                                          [r.id]: e.target.value,
                                        }))
                                      }
                                    />
                                    {(() => {
                                      const attDays = getAttendanceDays(
                                        r.id,
                                        genMonth,
                                        genYear,
                                      );
                                      return attDays > 0 ? (
                                        <p className="text-[10px] text-blue-600 dark:text-blue-400 mt-0.5">
                                          📋 {attDays}d from register
                                        </p>
                                      ) : null;
                                    })()}
                                  </div>
                                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300 w-24 text-right">
                                    {genDays[r.id]
                                      ? fmt(Number(genDays[r.id]) * r.dailyRate)
                                      : "—"}
                                  </span>
                                </div>
                              )}
                              {/* All rate bands */}
                              {r.rateBands.map((b) => (
                                <div
                                  key={b.id}
                                  className="flex items-center gap-3"
                                >
                                  <span
                                    className={`text-xs flex-1 truncate ${b.isAdditive ? "text-green-600 dark:text-green-400" : "text-gray-600 dark:text-gray-400"}`}
                                  >
                                    {b.isAdditive ? "+ " : ""}
                                    {b.description}
                                    {b.isAdditive && (
                                      <span className="ml-1 text-[10px] bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 px-1 rounded">
                                        add-on
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-xs text-gray-500 dark:text-gray-400 w-20 text-right">
                                    {fmt(b.wsccRate)}/day
                                  </span>
                                  <input
                                    className="input w-20 text-center"
                                    type="number"
                                    min="0"
                                    placeholder="Days"
                                    value={genBandDays[r.id]?.[b.id] || ""}
                                    onChange={(e) =>
                                      setGenBandDays((p) => ({
                                        ...p,
                                        [r.id]: {
                                          ...(p[r.id] || {}),
                                          [b.id]: e.target.value,
                                        },
                                      }))
                                    }
                                  />
                                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300 w-24 text-right">
                                    {genBandDays[r.id]?.[b.id]
                                      ? fmt(
                                          Number(genBandDays[r.id][b.id]) *
                                            Number(b.wsccRate),
                                        )
                                      : "—"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <ModalFooter>
            <button
              className="btn-secondary"
              onClick={() => setShowGen(false)}
              disabled={generating}
            >
              Cancel
            </button>
            <button
              className="btn-primary"
              disabled={
                generating ||
                !genStartNum ||
                genRoutes.filter(
                  (r) =>
                    genDays[r.id] ||
                    Object.keys(genBandDays[r.id] || {}).length > 0,
                ).length === 0
              }
              onClick={async () => {
                const toGenerate = genRoutes.filter(
                  (r) =>
                    genDays[r.id] ||
                    Object.keys(genBandDays[r.id] || {}).length > 0,
                );
                const newInvoices = [];

                toGenerate.forEach((r, i) => {
                  const invNumber = String(parseInt(genStartNum) + i);
                  const vatRate = Number(settings?.vatRate || 20);
                  const bands = genBandDays[r.id] || {};
                  const usesBands =
                    r.rateBands?.length > 0 && Object.keys(bands).length > 0;

                  let netTotal, daysWorked, unitPrice;
                  if (usesBands) {
                    const allAdditive = r.rateBands.every((b) => b.isAdditive);
                    const hasDatedReplacement = r.rateBands.some(
                      (b) => !b.isAdditive && b.effectiveFrom,
                    );
                    const stdDays = Number(genDays[r.id] || 0);
                    const stdAmount = stdDays * Number(r.dailyRate);
                    // Band amounts
                    const bandAmount = r.rateBands
                      .filter((b) => bands[b.id] && Number(bands[b.id]) > 0)
                      .reduce(
                        (s, b) =>
                          s +
                          Math.round(
                            Number(bands[b.id]) * Number(b.wsccRate) * 100,
                          ) /
                            100,
                        0,
                      );
                    // Additive bands are extra charges on the same days
                    const bandDays = r.rateBands
                      .filter((b) => !b.isAdditive)
                      .reduce((s, b) => s + (Number(bands[b.id]) || 0), 0);
                    daysWorked = stdDays + bandDays;
                    // PA days, at a band's own PA rate where it has one
                    const paAmount = paLines({
                      route: r,
                      bands,
                      standardDays: stdDays,
                      daysWorked,
                    }).reduce((s, l) => s + l.amount, 0);
                    netTotal =
                      Math.round((stdAmount + bandAmount + paAmount) * 100) /
                      100;
                    unitPrice = daysWorked > 0 ? netTotal / daysWorked : 0;
                  } else {
                    daysWorked = Number(genDays[r.id] || 0);
                    unitPrice = Number(r.dailyRate);
                    const paAmount = paLines({
                      route: r,
                      bands: {},
                      standardDays: 0,
                      daysWorked,
                    }).reduce((s, l) => s + l.amount, 0);
                    netTotal =
                      Math.round(daysWorked * unitPrice * 100) / 100 + paAmount;
                  }
                  const vat =
                    Math.round(netTotal * (vatRate / 100) * 100) / 100;
                  const total = Math.round((netTotal + vat) * 100) / 100;

                  // Generate the PDF
                  // generateInvoicePDF({
                  //   invoiceNumber: invNumber,
                  //   route: r,
                  //   settings,
                  //   daysWorked,
                  //   invoiceDate: new Date(genDate).toLocaleDateString("en-GB"),
                  //   month: genMonth,
                  //   year: genYear,
                  //   bands,
                  //   notes: genNotes[r.id] || "",
                  //   standardDays: Number(genDays[r.id] || 0),
                  // });

                  // Build invoice record
                  newInvoices.push({
                    id: uid(),
                    invoiceNumber: invNumber,
                    poNumber: r.poNumber || "",
                    invoiceDate: genDate,
                    month: genMonth,
                    year: genYear,
                    routeNumber: r.number,
                    routeName: r.name,
                    daysWorked,
                    unitPrice: Math.round(unitPrice * 100) / 100,
                    lines: buildLines({
                      route: r,
                      bands,
                      notes: genNotes[r.id] || "",
                      standardDays: Number(genDays[r.id] || 0),
                      daysWorked,
                    }),
                    netTotal,
                    vat,
                    total,
                    status: "unpaid",
                    paidAmount: 0,
                    fileName: "",
                    // Marked when next month's days were added (route ending)
                    notes: genCover[r.id]
                      ? withCovers(
                          genNotes[r.id] || "",
                          nextMonthOf(genMonth, genYear),
                        )
                      : genNotes[r.id] || "",
                    isRevised: false,
                    revisedBy: null,
                    revisionNote: "",
                    originalInvoiceId: null,
                    remittanceId: null,
                    clientId: genRecipientId || null,
                    createdAt: Date.now(),
                  });
                });

                // Check for duplicates
                const existing = new Set(invoices.map((x) => x.invoiceNumber));
                const duplicates = newInvoices.filter((x) =>
                  existing.has(x.invoiceNumber),
                );
                const fresh = newInvoices.filter(
                  (x) => !existing.has(x.invoiceNumber),
                );

                if (duplicates.length > 0) {
                  const nums = duplicates
                    .map((x) => `#${x.invoiceNumber}`)
                    .join(", ");
                  const proceed = await showConfirm({
                    title: `${duplicates.length} duplicate invoice${duplicates.length !== 1 ? "s" : ""} found`,
                    message: `${nums} already exist and will be skipped. Generate ${fresh.length} new invoice${fresh.length !== 1 ? "s" : ""}?`,
                    type: "warning",
                    confirmLabel: "Generate new ones",
                  });
                  if (!proceed) return;
                }

                if (fresh.length === 0) {
                  toast.info(
                    "All invoices already exist — nothing to generate.",
                  );
                  return;
                }

                setGenerating(true);
                try {
                  const zip = new JSZip();
                  const folder = zip.folder(
                    `Invoices-${MONTHS[genMonth]}-${genYear}`,
                  );
                  for (const inv of fresh) {
                    const blob = generateInvoicePDFBlob({
                      invoiceNumber: inv.invoiceNumber,
                      // genRoutes carries any rate typed in single-route mode
                      route: genRoutes.find(
                        (r) => r.number === inv.routeNumber,
                      ),
                      settings,
                      daysWorked: inv.daysWorked,
                      invoiceDate: new Date(genDate).toLocaleDateString(
                        "en-GB",
                      ),
                      month: genMonth,
                      year: genYear,
                      bands:
                        genBandDays[
                          routes.find((r) => r.number === inv.routeNumber)?.id
                        ] || {},
                      notes: inv.notes || "",
                      standardDays: Number(
                        genDays[
                          routes.find((r) => r.number === inv.routeNumber)?.id
                        ] || 0,
                      ),
                      recipient:
                        billingRecipients.find(
                          (r) => r.id === genRecipientId,
                        ) || null,
                    });
                    folder.file(
                      `INV-${inv.invoiceNumber}-R${cleanNum(inv.routeNumber)}-${genYear}-${String(genMonth + 1).padStart(2, "0")}.pdf`,
                      blob,
                    );
                  }
                  const zipBlob = await zip.generateAsync({ type: "blob" });
                  const url = URL.createObjectURL(zipBlob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `Invoices-${MONTHS[genMonth]}-${genYear}.zip`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  // Payments that arrived before the invoice count now
                  setInvoices([
                    ...invoices,
                    ...withWaitingPayments(fresh, invoices, remittances)
                      .invoices,
                  ]);
                  // Months that were on hold for these routes are now invoiced
                  const releasedHolds = invoiceHolds.filter(
                    (h) =>
                      h.status === "on_hold" &&
                      h.month === genMonth &&
                      h.year === genYear &&
                      fresh.some(
                        (inv) =>
                          cleanNum(inv.routeNumber) === cleanNum(h.routeNumber),
                      ),
                  );
                  if (releasedHolds.length) {
                    await setInvoiceHolds(
                      invoiceHolds.map((h) => {
                        if (!releasedHolds.includes(h)) return h;
                        const inv = fresh.find(
                          (x) =>
                            cleanNum(x.routeNumber) === cleanNum(h.routeNumber),
                        );
                        return {
                          ...h,
                          status: "released",
                          releasedAt: Date.now(),
                          invoiceId: inv?.id || null,
                        };
                      }),
                      {
                        action: "update",
                        id: releasedHolds[0].id,
                        label: `Hold released — invoiced: ${releasedHolds
                          .map(
                            (h) =>
                              `Route ${cleanNum(h.routeNumber)} · ${MONTHS[h.month]} ${h.year}`,
                          )
                          .join(", ")}`,
                      },
                    );
                  }
                  // Update recipient's lastInvoiceNumber
                  if (genRecipientId && fresh.length > 0) {
                    const maxNum = Math.max(
                      ...fresh.map((inv) => parseInt(inv.invoiceNumber) || 0),
                    );
                    if (maxNum > 0) {
                      await setBillingRecipients(
                        billingRecipients.map((r) =>
                          r.id === genRecipientId
                            ? {
                                ...r,
                                lastInvoiceNumber: Math.max(
                                  r.lastInvoiceNumber || 0,
                                  maxNum,
                                ),
                              }
                            : r,
                        ),
                      );
                    }
                  }
                  toast.success(
                    `${fresh.length} invoice${fresh.length !== 1 ? "s" : ""} generated — ZIP downloading.`,
                  );
                  setShowGen(false);
                } finally {
                  setGenerating(false);
                }
              }}
            >
              {generating
                ? "Generating…"
                : `Generate ${
                    routes.filter(
                      (r) =>
                        r.active &&
                        !r.suspended &&
                        (genDays[r.id] ||
                          Object.keys(genBandDays[r.id] || {}).length > 0),
                    ).length || ""
                  } PDF${
                    routes.filter(
                      (r) =>
                        r.active &&
                        !r.suspended &&
                        (genDays[r.id] ||
                          Object.keys(genBandDays[r.id] || {}).length > 0),
                    ).length !== 1
                      ? "s"
                      : ""
                  } → ZIP`}
            </button>
          </ModalFooter>
        </Modal>
      )}

      {showModal && (
        <Modal
          title={
            revisionOf
              ? `Revise #${revisionOf.original.invoiceNumber}`
              : editing
                ? `Edit #${form.invoiceNumber}`
                : "Add invoice"
          }
          onClose={close}
          size="lg"
        >
          <div className="space-y-4">
            <FormGrid cols={3}>
              <FormField label="Invoice number *">
                <input
                  className={`input font-mono ${formErrors.invoiceNumber ? "border-red-400 dark:border-red-600" : ""}`}
                  value={form.invoiceNumber}
                  onChange={f("invoiceNumber")}
                  placeholder="1407"
                />
                {formErrors.invoiceNumber && (
                  <p className="text-xs text-red-500 mt-0.5">
                    {formErrors.invoiceNumber}
                  </p>
                )}
              </FormField>
              <FormField label="Invoice date">
                <input
                  className="input"
                  type="date"
                  value={form.invoiceDate || ""}
                  onChange={f("invoiceDate")}
                />
              </FormField>
              <FormField label="PO number">
                <input
                  className="input font-mono"
                  value={form.poNumber}
                  onChange={f("poNumber")}
                  placeholder="WSP000000786"
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Route number">
                <input
                  className="input"
                  value={form.routeNumber}
                  onChange={f("routeNumber")}
                  placeholder="50540"
                />
              </FormField>
              <FormField label="Route name">
                <input
                  className="input"
                  value={form.routeName}
                  onChange={f("routeName")}
                  placeholder="Philpots taxi"
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Month">
                <select
                  className="input"
                  value={form.month}
                  onChange={f("month")}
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
                  onChange={f("year")}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </FormField>
            </FormGrid>
            <FormGrid cols={3}>
              <FormField
                label="Days worked"
                hint={
                  isMultiLine(form)
                    ? "Multi-line invoice — the net isn't worked out from days"
                    : undefined
                }
              >
                <input
                  className="input"
                  type="number"
                  value={form.daysWorked}
                  onChange={fc("daysWorked")}
                />
              </FormField>
              <FormField label="Unit price (£)">
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  value={form.unitPrice}
                  onChange={fc("unitPrice")}
                />
              </FormField>
              <FormField label="Net total (£)">
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  value={form.netTotal}
                  onChange={fc("netTotal")}
                />
              </FormField>
            </FormGrid>
            {/* The invoice's lines, or read them from its PDF */}
            {form.lines?.length > 1 ? (
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 text-xs space-y-1">
                <p className="font-medium text-gray-600 dark:text-gray-300">
                  Invoice lines
                </p>
                <p className="text-gray-500 dark:text-gray-400">
                  Each line&apos;s route and kind are worked out from its
                  description — change them if they&apos;re wrong. Only
                  &quot;Days&quot; lines count as days worked.
                </p>
                {form.lines.map((l, j) => {
                  const setLine = (k, v) =>
                    setForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === j ? { ...x, [k]: v } : x,
                      ),
                    }));
                  const rn = lineRouteNumber(l, form, routes);
                  return (
                    <div
                      key={j}
                      className="border-t border-gray-100 dark:border-gray-700/60 pt-1.5"
                    >
                      <div className="flex justify-between gap-3 text-gray-600 dark:text-gray-400">
                        <span className="min-w-0 truncate">
                          {l.description}
                        </span>
                        <span className="flex-shrink-0">
                          {l.qty} × {fmt(l.unitPrice)} = {fmt(l.amount)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2 mt-1">
                        <select
                          className="input py-1 text-xs w-full sm:w-auto sm:max-w-[18rem] min-w-0"
                          aria-label="Route"
                          value={cleanNum(rn)}
                          onChange={(e) =>
                            setLine(
                              "routeNumber",
                              routes.find(
                                (r) => cleanNum(r.number) === e.target.value,
                              )?.number || e.target.value,
                            )
                          }
                        >
                          {!routes.some(
                            (r) => cleanNum(r.number) === cleanNum(rn),
                          ) && (
                            <option value={cleanNum(rn)}>
                              Route {cleanNum(rn)}
                            </option>
                          )}
                          {routes.map((r) => (
                            <option key={r.id} value={cleanNum(r.number)}>
                              Route {cleanNum(r.number)}
                              {r.name ? ` · ${r.name}` : ""}
                            </option>
                          ))}
                        </select>
                        <select
                          className="input py-1 text-xs w-auto"
                          aria-label="Kind"
                          value={lineKind(l)}
                          onChange={(e) => setLine("kind", e.target.value)}
                        >
                          <option value="days">Days</option>
                          <option value="pa">PA</option>
                          <option value="extra">Extra (no days)</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              isMultiLine(form) && (
                <label className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400 cursor-pointer">
                  <input
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const r = await parseInvoicePDF(file);
                        if (
                          r.invoiceNumber &&
                          invoiceKey(r.invoiceNumber) !==
                            invoiceKey(form.invoiceNumber)
                        )
                          return toast.error(
                            `That PDF is invoice #${r.invoiceNumber}, not #${form.invoiceNumber}.`,
                          );
                        if (!(r.lines?.length > 1))
                          return toast.error(
                            "Couldn't find more than one line in that PDF — enter the days by hand.",
                          );
                        setForm((p) => ({
                          ...p,
                          lines: r.lines,
                          daysWorked: String(r.daysWorked),
                        }));
                      } catch {
                        toast.error("Couldn't read that PDF.");
                      }
                    }}
                  />
                  📄 Read the lines from this invoice&apos;s PDF (sets the days)
                </label>
              )
            )}
            <FormGrid cols={2}>
              <FormField label="VAT (£)">
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  value={form.vat}
                  onChange={fc("vat")}
                />
              </FormField>
              <FormField label="Total (£) *">
                <input
                  className={`input ${formErrors.total ? "border-red-400 dark:border-red-600" : ""}`}
                  type="number"
                  step="0.01"
                  value={form.total}
                  onChange={f("total")}
                />
                {formErrors.total && (
                  <p className="text-xs text-red-500 mt-0.5">
                    {formErrors.total}
                  </p>
                )}
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Status">
                <select
                  className="input"
                  value={form.status}
                  onChange={f("status")}
                >
                  {STATUS_OPTS.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </select>
              </FormField>
              {form.status === "partial" && (
                <FormField label="Amount received (£)">
                  <input
                    className={`input ${formErrors.paidAmount ? "border-red-400 dark:border-red-600" : ""}`}
                    type="number"
                    step="0.01"
                    value={form.paidAmount}
                    onChange={f("paidAmount")}
                  />
                  {formErrors.paidAmount && (
                    <p className="text-xs text-red-500 mt-0.5">
                      {formErrors.paidAmount}
                    </p>
                  )}
                </FormField>
              )}
            </FormGrid>
            {form.type !== "credit_note" &&
              (() => {
                const nx = nextMonthOf(form.month, form.year);
                const name = `${MONTHS[nx.month]} ${nx.year}`;
                const on = !!coveredMonth(form);
                // The invoice's routes that end next month — the ones whose
                // days can be on this invoice
                const ending = invoiceRouteDays(form, routes)
                  .map((x) =>
                    routes.find(
                      (r) => cleanNum(r.number) === cleanNum(x.routeNumber),
                    ),
                  )
                  .filter((r) => endsIn(r, nx.month, nx.year));
                return (
                  <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={on}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          notes: withCovers(
                            p.notes,
                            e.target.checked ? nx : null,
                          ),
                        }))
                      }
                    />
                    <span>
                      Also covers {name} days
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        For a route that ends part-way through {name} and was
                        invoiced up to its last run day here.
                      </span>
                      {on &&
                        (ending.length ? (
                          <span className="block text-xs text-blue-700 dark:text-blue-300">
                            {ending
                              .map(
                                (r) =>
                                  `Route ${cleanNum(r.number)} (ends ${new Date(
                                    r.lastRunDay.replace(/-/g, "/"),
                                  ).toLocaleDateString("en-GB", {
                                    day: "numeric",
                                    month: "short",
                                  })}): ${coveredDays({ route: r, attendance, holidays, ...nx })} days`,
                              )
                              .join(" · ")}
                          </span>
                        ) : (
                          <span className="block text-xs text-amber-700 dark:text-amber-400">
                            None of this invoice&apos;s routes ends in {name} —
                            set the route&apos;s last run day on Routes first.
                          </span>
                        ))}
                    </span>
                  </label>
                );
              })()}
            {undatedFor(form) > 0.005 && (
              <FormField
                label={`Date received (${fmt(undatedFor(form))})`}
                hint="When this money reached the bank. Needed for VAT on the cash scheme; saved as a remittance."
              >
                <input
                  className={`input ${formErrors.receivedDate ? "border-red-400 dark:border-red-600" : ""}`}
                  type="date"
                  value={form.receivedDate || ""}
                  onChange={f("receivedDate")}
                />
                {formErrors.receivedDate && (
                  <p className="text-xs text-red-500 mt-0.5">
                    {formErrors.receivedDate}
                  </p>
                )}
              </FormField>
            )}
          </div>
          <ModalFooter>
            <button className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveManual}>
              Save invoice
            </button>
          </ModalFooter>
        </Modal>
      )}
      {showCreditNote && (
        <Modal
          title={
            creditSource
              ? `Credit note — Invoice #${creditSource.invoiceNumber}`
              : "Standalone credit note"
          }
          onClose={() => setShowCreditNote(false)}
          size="md"
        >
          <div className="space-y-4">
            {creditSource && (
              <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">
                    Original invoice
                  </span>
                  <span className="font-mono font-semibold">
                    #{creditSource.invoiceNumber}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">
                    Route
                  </span>
                  <span>
                    Route {creditSource.routeNumber} — {creditSource.routeName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">
                    Original total
                  </span>
                  <span className="font-semibold">
                    {fmt(creditSource.total)}
                  </span>
                </div>
              </div>
            )}
            <FormField
              label="Credit note number"
              hint="Auto-generated — override if needed"
            >
              <input
                className="input font-mono"
                value={creditForm.creditNumber}
                onChange={(e) =>
                  setCreditForm((p) => ({ ...p, creditNumber: e.target.value }))
                }
                placeholder="CN-1407"
              />
            </FormField>
            <FormField label="Credit note date">
              <input
                className="input"
                type="date"
                value={creditForm.invoiceDate}
                onChange={(e) =>
                  setCreditForm((p) => ({ ...p, invoiceDate: e.target.value }))
                }
              />
            </FormField>
            <FormField
              label="Credit amount (£)"
              hint="Enter the amount to credit — VAT will be calculated automatically"
            >
              <input
                className="input"
                type="number"
                step="0.01"
                min="0"
                value={creditForm.amount}
                onChange={(e) =>
                  setCreditForm((p) => ({ ...p, amount: e.target.value }))
                }
                placeholder="250.00"
              />
              {creditForm.amount &&
                parseFloat(creditForm.amount) > 0 &&
                (() => {
                  const amount = parseFloat(creditForm.amount);
                  const vatRate = Number(settings?.vatRate || 20);
                  const net =
                    Math.round((amount / (1 + vatRate / 100)) * 100) / 100;
                  const vat = Math.round((amount - net) * 100) / 100;
                  return (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Net: -{fmt(net)} · VAT: -{fmt(vat)} · Total: -
                      {fmt(amount)}
                    </p>
                  );
                })()}
            </FormField>
            <FormField label="Reason *">
              <input
                className="input"
                value={creditForm.reason}
                onChange={(e) =>
                  setCreditForm((p) => ({ ...p, reason: e.target.value }))
                }
                placeholder={`e.g. 2 days disputed by ${clientLabelOf(billingRecipients)} — route did not run 14–15 Apr`}
              />
            </FormField>
            <div className="p-3 bg-purple-50 dark:bg-purple-900/10 border border-purple-200 dark:border-purple-800 rounded-lg text-xs text-purple-700 dark:text-purple-400">
              ℹ Credit notes are stored as negative invoices. They appear in
              remittance matching to offset the original invoice amount.
            </div>
          </div>
          <ModalFooter>
            <button
              className="btn-secondary"
              onClick={() => setShowCreditNote(false)}
            >
              Cancel
            </button>
            <button
              className="btn-primary"
              onClick={saveCreditNote}
              disabled={
                !creditForm.creditNumber?.trim() ||
                !creditForm.amount ||
                !creditForm.reason?.trim()
              }
            >
              Issue credit note
            </button>
          </ModalFooter>
        </Modal>
      )}

      {showRevise && revising && (
        <Modal
          title={`Revise invoice #${revising.invoiceNumber}`}
          onClose={() => setShowRevise(false)}
          size="md"
        >
          <div className="space-y-4">
            <div className="alert-warn text-sm text-amber-700 dark:text-amber-400">
              <p className="font-semibold mb-1">What this does:</p>
              <ul className="space-y-1 list-disc list-inside">
                <li>
                  Marks{" "}
                  <span className="font-mono">#{revising.invoiceNumber}</span>{" "}
                  as superseded
                </li>
                <li>Opens a copy so you can correct the details</li>
                <li>
                  Nothing changes until you save the copy — Cancel leaves{" "}
                  <span className="font-mono">#{revising.invoiceNumber}</span>{" "}
                  as it is
                </li>
              </ul>
            </div>
            <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">
                  Original invoice
                </span>
                <span className="font-mono font-semibold">
                  #{revising.invoiceNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Route</span>
                <span>
                  Route {cleanNum(revising.routeNumber)} — {revising.routeName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Total</span>
                <span className="font-semibold">{fmt(revising.total)}</span>
              </div>
            </div>
            <FormField label="Reason for revision">
              <input
                className="input"
                value={reviseNote}
                onChange={(e) => setReviseNote(e.target.value)}
                placeholder="e.g. Wrong number of days — corrected from 22 to 20"
              />
            </FormField>
            <FormField label="Number on the corrected invoice">
              <div className="space-y-2 text-sm">
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    className="mt-1"
                    checked={reviseKeepNumber}
                    onChange={() => setReviseKeepNumber(true)}
                  />
                  <span>
                    Keep{" "}
                    <span className="font-mono">#{revising.invoiceNumber}</span>{" "}
                    — resend to {clientLabelOf(billingRecipients)} with the same
                    number
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    className="mt-1"
                    checked={!reviseKeepNumber}
                    onChange={() => setReviseKeepNumber(false)}
                  />
                  <span>
                    New number{" "}
                    <span className="font-mono">
                      #{revising.invoiceNumber}-R1
                    </span>
                  </span>
                </label>
              </div>
            </FormField>
          </div>
          <ModalFooter>
            <button
              className="btn-secondary"
              onClick={() => setShowRevise(false)}
            >
              Cancel
            </button>
            <button className="btn-primary" onClick={saveRevision}>
              Continue
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
