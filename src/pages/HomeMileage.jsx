import { useMemo, useState } from "react";
import JSZip from "jszip";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import DocumentUploader from "../components/DocumentUploader";
import { uid, fmt, MONTHS_SHORT } from "../lib/utils";
import { accountsSettings, financialYear } from "../lib/accounts";
import {
  uploadReceipt,
  openReceipt,
  deleteReceipt,
  fetchReceipt,
  RECEIPT_ACCEPT,
} from "../lib/receipts";
import ReceiptScanner from "../components/ReceiptScanner";
import { isPhoto } from "../lib/scan";
import {
  BILL_TYPES,
  VEHICLES,
  homeMileageSettings,
  tripMiles,
  tripClaims,
  carMilesInTaxYear,
  yearSummary,
  yearGaps,
  isoDate,
  fromIso,
} from "../lib/homeMileage";

// P2-10 to P2-13 — household bills and mileage are records for the
// accountant. Estimates only; the accountant's yearly figures become expenses.

const today = () => isoDate(new Date());
const day = (s) =>
  fromIso(s)?.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) ||
  "";

const EMPTY_BILL = {
  billDate: "",
  billType: "Electricity",
  supplier: "",
  amount: "",
  periodFrom: "",
  periodTo: "",
  receiptPath: "",
  receiptName: "",
  notes: "",
};
const EMPTY_TRIP = {
  tripDate: "",
  fromPlace: "",
  toPlace: "",
  purpose: "",
  miles: "",
  returnTrip: false,
  vehicle: "car",
  unsure: false,
  notes: "",
  saveJourney: false,
};

function csv(rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}
const safe = (s) =>
  String(s || "")
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

export default function HomeMileage() {
  const {
    settings,
    setSettings,
    householdBills: bills = [],
    setHouseholdBills,
    mileageTrips: trips = [],
    setMileageTrips,
    expenses = [],
    setExpenses,
  } = useApp();
  const showConfirm = useConfirm();
  const acc = accountsSettings(settings);
  const hm = homeMileageSettings(settings);
  const [tab, setTab] = useState("bills");

  // ── Financial year ────────────────────────────────────────────────────────
  const fyNow = financialYear(new Date(), acc);
  const fyList = [0, 1, 2, 3].map((i) =>
    financialYear(
      new Date(fyNow.end.getFullYear() - i, fyNow.end.getMonth(), 1),
      acc,
    ),
  );
  const [fyIdx, setFyIdx] = useState(0);
  const fy = fyList[fyIdx];
  const fyKey = isoDate(fy.end);
  const inFy = (s) => {
    const d = fromIso(s);
    return d && d >= fy.start && d <= fy.end;
  };
  const fyBills = bills.filter((b) => inFy(b.billDate));
  const fyTrips = trips.filter((t) => inFy(t.tripDate));
  const claims = useMemo(() => tripClaims(trips, settings), [trips, settings]);
  const rows = useMemo(
    () => yearSummary({ fy, bills, trips, settings }),
    [fyKey, bills, trips, settings], // fy changes with fyKey
  );
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  const gaps = yearGaps(rows);

  const saveHm = (patch) =>
    setSettings({
      ...settings,
      homeMileage: { ...(settings?.homeMileage || {}), ...patch },
    });

  // ── Bills ─────────────────────────────────────────────────────────────────
  const [billEditing, setBillEditing] = useState(null); // bill or "new"
  const [bf, setBf] = useState(EMPTY_BILL);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(null); // photo being scanned
  const bset = (k) => (e) => setBf((p) => ({ ...p, [k]: e.target.value }));
  const newUpload = (path) =>
    !!path && path !== (billEditing !== "new" && billEditing?.receiptPath);

  const openBill = (b) => {
    setBf(
      b
        ? { ...EMPTY_BILL, ...b, amount: String(b.amount) }
        : { ...EMPTY_BILL, billDate: today() },
    );
    setBillEditing(b || "new");
  };
  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (isPhoto(file)) setScanning(file);
    else addPhoto(file);
  };
  const addPhoto = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const old = bf.receiptPath;
      const { path, name } = await uploadReceipt(file);
      setBf((p) => ({ ...p, receiptPath: path, receiptName: name }));
      if (newUpload(old)) deleteReceipt(old).catch(() => {});
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };
  const closeBill = () => {
    if (uploading) {
      toast.error("Please wait for the photo to finish uploading.");
      return;
    }
    if (newUpload(bf.receiptPath))
      deleteReceipt(bf.receiptPath).catch(() => {});
    setBillEditing(null);
  };
  const saveBill = async () => {
    if (!(Number(bf.amount) > 0) || !bf.billDate) {
      toast.error("Please fill in the amount and the date.");
      return;
    }
    const record = {
      ...bf,
      amount: Number(bf.amount),
      id: billEditing === "new" ? uid() : billEditing.id,
      createdAt: billEditing === "new" ? Date.now() : billEditing.createdAt,
    };
    const label = `${record.billType} bill ${fmt(record.amount)} (${record.billDate})`;
    const saved = await setHouseholdBills(
      billEditing === "new"
        ? [...bills, record]
        : bills.map((b) => (b.id === record.id ? record : b)),
      {
        action: billEditing === "new" ? "create" : "update",
        id: record.id,
        label,
      },
    );
    if (!saved) return; // save failed — keep the form open
    // an old photo replaced in this form
    if (
      billEditing !== "new" &&
      billEditing.receiptPath &&
      billEditing.receiptPath !== record.receiptPath
    )
      deleteReceipt(billEditing.receiptPath).catch(() => {});
    toast.success(billEditing === "new" ? "Bill added." : "Bill updated.");
    setBillEditing(null);
  };
  const deleteBill = async () => {
    const b = billEditing;
    const yes = await showConfirm({
      title: `Delete this ${b.billType.toLowerCase()} bill?`,
      message: `${fmt(b.amount)} on ${day(b.billDate)}. The photo is deleted too.`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const saved = await setHouseholdBills(
      bills.filter((x) => x.id !== b.id),
      {
        action: "delete",
        id: b.id,
        label: `${b.billType} bill ${fmt(b.amount)} (${b.billDate})`,
      },
    );
    if (!saved) return;
    if (b.receiptPath) deleteReceipt(b.receiptPath).catch(() => {});
    toast.success("Bill deleted.");
    setBillEditing(null);
  };

  // ── Trips ─────────────────────────────────────────────────────────────────
  const [tripEditing, setTripEditing] = useState(null); // trip or "new"
  const [tf, setTf] = useState(EMPTY_TRIP);
  const tset = (k) => (e) =>
    setTf((p) => ({
      ...p,
      [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
    }));
  const openTrip = (t, preset) => {
    setTf(
      t
        ? { ...EMPTY_TRIP, ...t, miles: String(t.miles) }
        : { ...EMPTY_TRIP, tripDate: today(), ...preset },
    );
    setTripEditing(t || "new");
  };
  const repeatLast = () => {
    const last = [...trips].sort(
      (a, b) =>
        (b.tripDate || "").localeCompare(a.tripDate || "") ||
        (b.createdAt || 0) - (a.createdAt || 0),
    )[0];
    if (!last) return openTrip(null);
    const { id: _i, createdAt: _c, tripDate: _d, ...rest } = last;
    openTrip(null, { ...rest, miles: String(rest.miles) });
  };
  const saveTrip = async () => {
    if (!(Number(tf.miles) > 0) || !tf.tripDate) {
      toast.error("Please fill in the date and the miles.");
      return;
    }
    const { saveJourney, ...rest } = tf;
    const record = {
      ...rest,
      miles: Number(tf.miles),
      id: tripEditing === "new" ? uid() : tripEditing.id,
      createdAt: tripEditing === "new" ? Date.now() : tripEditing.createdAt,
    };
    const label = `Trip ${record.fromPlace || "?"} → ${record.toPlace || "?"} (${record.tripDate})`;
    const saved = await setMileageTrips(
      tripEditing === "new"
        ? [...trips, record]
        : trips.map((t) => (t.id === record.id ? record : t)),
      {
        action: tripEditing === "new" ? "create" : "update",
        id: record.id,
        label,
      },
    );
    if (!saved) return; // save failed — keep the form open
    if (saveJourney)
      await saveHm({
        journeys: [
          ...hm.journeys,
          {
            id: uid(),
            fromPlace: record.fromPlace,
            toPlace: record.toPlace,
            miles: record.miles,
            returnTrip: record.returnTrip,
            purpose: record.purpose,
            vehicle: record.vehicle,
          },
        ],
      });
    toast.success(tripEditing === "new" ? "Trip added." : "Trip updated.");
    setTripEditing(null);
  };
  const deleteTrip = async () => {
    const t = tripEditing;
    const yes = await showConfirm({
      title: "Delete this trip?",
      message: `${t.fromPlace} → ${t.toPlace}, ${tripMiles(t)} miles on ${day(t.tripDate)}.`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const saved = await setMileageTrips(
      trips.filter((x) => x.id !== t.id),
      {
        action: "delete",
        id: t.id,
        label: `Trip ${t.fromPlace} → ${t.toPlace} (${t.tripDate})`,
      },
    );
    if (!saved) return;
    toast.success("Trip deleted.");
    setTripEditing(null);
  };
  const removeJourney = async (j) => {
    const yes = await showConfirm({
      title: "Remove this saved journey?",
      message: `${j.fromPlace} → ${j.toPlace}. Trips already logged stay.`,
      type: "warning",
      confirmLabel: "Remove",
    });
    if (yes) saveHm({ journeys: hm.journeys.filter((x) => x.id !== j.id) });
  };
  const carMiles = carMilesInTaxYear(trips);
  const nearLimit = carMiles >= Number(acc.mileage.carThreshold) * 0.9;

  // ── Accountant's figures → expenses ───────────────────────────────────────
  const yearRec = hm.years[fyKey] || {};
  const [af, setAf] = useState(null); // form for accountant's figures
  const openFigures = () =>
    setAf({
      homeOffice: yearRec.homeOffice ?? "",
      mileage: yearRec.mileage ?? "",
      method: yearRec.method || "",
      note: yearRec.note || "",
    });

  const saveFigures = async () => {
    const ids = yearRec.expenseIds || [];
    const date = fyKey;
    const line = (id, category, amount, what) => ({
      ...(expenses.find((e) => e.id === id) || {}),
      id: id || uid(),
      date,
      paidDate: date,
      supplier: "Director",
      category,
      description: `${what} — accountant's figure, ${fy.label.toLowerCase()}`,
      net: amount,
      vat: 0,
      gross: amount,
      vatRate: 0,
      hasVatReceipt: false,
      isCapitalAsset: false,
      paidFrom: "director",
      notes: "From Home & mileage",
      createdAt: expenses.find((e) => e.id === id)?.createdAt || Date.now(),
    });
    const ho = Number(af.homeOffice) || 0;
    const mi = Number(af.mileage) || 0;
    const [hoId, miId] = ids;
    const wanted = [
      ho ? line(hoId, "Use of home", ho, "Use of home") : null,
      mi ? line(miId, "Mileage allowance", mi, "Mileage allowance") : null,
    ];
    const keepIds = wanted.map((w) => w?.id || null);
    const others = expenses.filter((e) => !ids.includes(e.id));
    const saved = await setExpenses([...others, ...wanted.filter(Boolean)], {
      action: "update",
      id: fyKey,
      label: `Home & mileage — accountant's figures for ${fy.label.toLowerCase()}`,
    });
    if (!saved) return; // keep the form open
    await saveHm({
      years: {
        ...hm.years,
        [fyKey]: {
          homeOffice: af.homeOffice,
          mileage: af.mileage,
          method: af.method,
          note: af.note,
          expenseIds: keepIds,
          savedAt: today(),
        },
      },
    });
    toast.success(
      ho || mi
        ? "Saved — added to Expenses as costs paid by you personally."
        : "Accountant's figures cleared.",
    );
    setAf(null);
  };

  // ── Download for the accountant ───────────────────────────────────────────
  const [packing, setPacking] = useState(false);
  const download = async () => {
    setPacking(true);
    try {
      const zip = new JSZip();
      const company = settings?.companyName || "Company";
      zip.file(
        "summary.txt",
        [
          `${company} — home office and mileage, ${fy.label.toLowerCase()}`,
          "",
          "HOME OFFICE (estimates — for you to decide)",
          `Flat rate (£${acc.homeOffice.flatWeekly} a week): £${sum("flat").toFixed(2)}`,
          `${acc.homeOffice.percent}% of household bills (£${sum("bills").toFixed(2)}): £${sum("percent").toFixed(2)}`,
          hm.licenceDocs.length
            ? "Licence agreement: attached in the app"
            : "Licence agreement: none recorded",
          "",
          "MILEAGE (own vehicle, HMRC rates — estimate)",
          `Miles: ${sum("miles").toFixed(1)}`,
          `Estimated claim: £${sum("mileage").toFixed(2)}`,
          ...(gaps.length
            ? ["", "TO CHECK", ...gaps.map((g) => `- ${g}`)]
            : []),
        ].join("\r\n"),
      );
      zip.file(
        "bills.csv",
        csv([
          [
            "Date",
            "Type",
            "Supplier",
            "Amount",
            "Period from",
            "Period to",
            "Notes",
            "Photo",
          ],
          ...fyBills
            .slice()
            .sort((a, b) => a.billDate.localeCompare(b.billDate))
            .map((b) => [
              b.billDate,
              b.billType,
              b.supplier,
              b.amount.toFixed(2),
              b.periodFrom,
              b.periodTo,
              b.notes,
              b.receiptPath
                ? `bills/${b.billDate} ${safe(b.billType)} ${b.id.slice(0, 4)}`
                : "",
            ]),
        ]),
      );
      zip.file(
        "trips.csv",
        csv([
          [
            "Date",
            "From",
            "To",
            "Purpose",
            "Miles",
            "Return",
            "Total miles",
            "Vehicle",
            "Not sure",
            "Estimate £",
            "Notes",
          ],
          ...fyTrips
            .slice()
            .sort((a, b) => a.tripDate.localeCompare(b.tripDate))
            .map((t) => [
              t.tripDate,
              t.fromPlace,
              t.toPlace,
              t.purpose,
              t.miles,
              t.returnTrip ? "Yes" : "",
              tripMiles(t),
              VEHICLES[t.vehicle],
              t.unsure ? "Yes" : "",
              (claims.get(t.id) || 0).toFixed(2),
              t.notes,
            ]),
        ]),
      );
      let failed = 0;
      for (const b of fyBills.filter((x) => x.receiptPath)) {
        try {
          const blob = await fetchReceipt(b.receiptPath);
          const ext = (b.receiptName || "").split(".").pop() || "jpg";
          zip.file(
            `bills/${b.billDate} ${safe(b.billType)} ${b.id.slice(0, 4)}.${ext}`,
            blob,
          );
        } catch {
          failed++;
        }
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${safe(company)} home and mileage ${fyKey}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (failed)
        toast.warning(
          `Downloaded, but ${failed} bill photo${failed === 1 ? "" : "s"} couldn't be included.`,
        );
    } catch (e) {
      toast.error(e.message || "Couldn't build the download.");
    } finally {
      setPacking(false);
    }
  };

  // ── UI ────────────────────────────────────────────────────────────────────
  const monthGroups = (list, dateKey) => {
    const out = [];
    list
      .slice()
      .sort((a, b) => b[dateKey].localeCompare(a[dateKey]))
      .forEach((x) => {
        const d = fromIso(x[dateKey]);
        const label = d.toLocaleDateString("en-GB", {
          month: "long",
          year: "numeric",
        });
        const g = out[out.length - 1];
        if (g?.label === label) g.items.push(x);
        else out.push({ label, items: [x] });
      });
    return out;
  };
  const muted = "text-xs text-gray-500 dark:text-gray-400";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Home & mileage"
        subtitle="Records for your accountant — they work out what can be claimed"
        actions={
          <select
            className="input w-auto"
            value={fyIdx}
            onChange={(e) => setFyIdx(Number(e.target.value))}
            aria-label="Financial year"
          >
            {fyList.map((f, i) => (
              <option key={i} value={i}>
                {f.label}
              </option>
            ))}
          </select>
        }
      />
      <div className="page-body space-y-4">
        <div className="flex gap-1 overflow-x-auto">
          {[
            ["bills", `Bills (${fyBills.length})`],
            ["trips", `Trips (${fyTrips.length})`],
            ["accountant", "For your accountant"],
          ].map(([k, label]) => (
            <button
              key={k}
              className={
                tab === k ? "btn-primary text-sm" : "btn-ghost text-sm"
              }
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ── Bills ── */}
        {tab === "bills" && (
          <>
            <button className="btn-primary" onClick={() => openBill(null)}>
              + Bill
            </button>
            {fyBills.length === 0 && (
              <div className="card p-6 text-center text-sm text-gray-500 dark:text-gray-400">
                Snap household bills as they arrive — electricity, gas,
                broadband, council tax. Your accountant uses them to work out
                what the company can pay you for working from home.
              </div>
            )}
            {monthGroups(fyBills, "billDate").map((g) => (
              <div key={g.label} className="card px-4 py-1">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 pt-3">
                  {g.label}
                </div>
                {g.items.map((b) => (
                  <button
                    key={b.id}
                    className="w-full text-left flex items-center gap-3 py-3 border-b border-gray-100 dark:border-gray-700 last:border-0"
                    onClick={() => openBill(b)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {b.billType}
                        {b.supplier && (
                          <span className="font-normal text-gray-500">
                            {" "}
                            · {b.supplier}
                          </span>
                        )}
                      </div>
                      <div className={muted}>
                        {day(b.billDate)}
                        {b.receiptPath ? " · 📎 photo" : " · no photo"}
                      </div>
                    </div>
                    <div className="text-sm font-semibold">{fmt(b.amount)}</div>
                  </button>
                ))}
              </div>
            ))}
          </>
        )}

        {/* ── Trips ── */}
        {tab === "trips" && (
          <>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => openTrip(null)}>
                + Trip
              </button>
              {trips.length > 0 && (
                <button className="btn-secondary" onClick={repeatLast}>
                  Repeat last trip
                </button>
              )}
            </div>
            {hm.journeys.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {hm.journeys.map((j) => (
                  <span
                    key={j.id}
                    className="chip-gray inline-flex items-center gap-1"
                  >
                    <button
                      onClick={() =>
                        openTrip(null, {
                          fromPlace: j.fromPlace,
                          toPlace: j.toPlace,
                          miles: String(j.miles),
                          returnTrip: !!j.returnTrip,
                          purpose: j.purpose || "",
                          vehicle: j.vehicle || "car",
                        })
                      }
                    >
                      {j.fromPlace} → {j.toPlace} ·{" "}
                      {j.miles * (j.returnTrip ? 2 : 1)} mi
                    </button>
                    <button
                      className="btn-remove"
                      aria-label="Remove saved journey"
                      onClick={() => removeJourney(j)}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            {nearLimit && (
              <div className="alert-warn text-sm">
                {carMiles.toLocaleString("en-GB")} car miles this tax year — the
                higher rate stops at{" "}
                {Number(acc.mileage.carThreshold).toLocaleString("en-GB")}.
              </div>
            )}
            {fyTrips.length === 0 && (
              <div className="card p-6 text-center text-sm text-gray-500 dark:text-gray-400">
                Log journeys in your own vehicle for company business —
                meetings, inspections, collecting parts. Not your commute, and
                not driving the company already pays you for. If you're not
                sure, log it and tick "Not sure" — your accountant decides.
              </div>
            )}
            {monthGroups(fyTrips, "tripDate").map((g) => (
              <div key={g.label} className="card px-4 py-1">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 pt-3">
                  {g.label}
                </div>
                {g.items.map((t) => (
                  <button
                    key={t.id}
                    className="w-full text-left flex items-center gap-3 py-3 border-b border-gray-100 dark:border-gray-700 last:border-0"
                    onClick={() => openTrip(t)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {t.fromPlace || "?"} → {t.toPlace || "?"}
                        {t.returnTrip && (
                          <span className="font-normal text-gray-500">
                            {" "}
                            and back
                          </span>
                        )}
                      </div>
                      <div className={muted}>
                        {day(t.tripDate)}
                        {t.purpose ? ` · ${t.purpose}` : " · no purpose"}
                        {t.unsure && (
                          <span className="chip-amber ml-1">Not sure</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold">
                        {tripMiles(t)} mi
                      </div>
                      <div className={muted}>
                        ≈ {fmt(claims.get(t.id) || 0)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ))}
          </>
        )}

        {/* ── For your accountant ── */}
        {tab === "accountant" && (
          <>
            {gaps.length > 0 && (
              <div className="alert-info text-sm">
                <b>Worth a look:</b> {gaps.join(" · ")}
              </div>
            )}

            <div className="card overflow-x-auto">
              <div className="px-4 pt-3 text-sm font-medium text-gray-700 dark:text-gray-300">
                Estimates — your accountant decides what applies
              </div>
              <table className="min-w-full text-sm mt-2">
                <thead className="bg-gray-50 dark:bg-gray-800/60">
                  <tr>
                    {[
                      "Month",
                      `Flat £${acc.homeOffice.flatWeekly}/wk`,
                      `${acc.homeOffice.percent}% of bills`,
                      "Miles",
                      "Mileage",
                    ].map((h, i) => (
                      <th key={h} className={i ? "th-r" : "th"}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700 text-gray-500 dark:text-gray-400">
                  {rows.map((r) => (
                    <tr key={`${r.year}-${r.month}`}>
                      <td className="td">
                        {MONTHS_SHORT[r.month]} {r.year}
                      </td>
                      <td className="td-r">{fmt(r.flat)}</td>
                      <td className="td-r">
                        {r.billCount ? fmt(r.percent) : "—"}
                      </td>
                      <td className="td-r">{r.miles || "—"}</td>
                      <td className="td-r">{r.miles ? fmt(r.mileage) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-gray-50 dark:bg-gray-800/60 font-semibold">
                  <tr>
                    <td className="td">Year so far</td>
                    <td className="td-r">{fmt(sum("flat"))}</td>
                    <td className="td-r">{fmt(sum("percent"))}</td>
                    <td className="td-r">{sum("miles").toFixed(1)}</td>
                    <td className="td-r">{fmt(sum("mileage"))}</td>
                  </tr>
                </tfoot>
              </table>
              <p className={`${muted} px-4 py-3`}>
                The {acc.homeOffice.percent}% method normally needs a licence
                agreement between you and the company, and the payment is
                taxable rent for you personally — ask your accountant before
                using it.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                className="btn-primary"
                onClick={download}
                disabled={packing}
              >
                {packing ? "Building…" : "↓ Download for accountant"}
              </button>
              <span className={muted}>
                Bills with photos, trips, and the estimates
              </span>
            </div>

            <div className="card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  Accountant's figures — {fy.label.toLowerCase()}
                </div>
                <button
                  className="btn-secondary text-xs py-1"
                  onClick={openFigures}
                >
                  {yearRec.savedAt ? "Change" : "Enter figures"}
                </button>
              </div>
              {yearRec.savedAt ? (
                <div className="text-sm space-y-0.5">
                  <div>
                    Home office: <b>{fmt(Number(yearRec.homeOffice) || 0)}</b>
                    {yearRec.method && (
                      <span className={muted}> · {yearRec.method}</span>
                    )}
                  </div>
                  <div>
                    Mileage: <b>{fmt(Number(yearRec.mileage) || 0)}</b>
                  </div>
                  <div className="chip-green inline-block mt-1">
                    In Expenses (paid by you personally) · saved{" "}
                    {day(yearRec.savedAt)}
                  </div>
                  {yearRec.note && <div className={muted}>{yearRec.note}</div>}
                </div>
              ) : (
                <p className={muted}>
                  When your accountant sends the final figures for this year,
                  enter them here. Only then do they go into Expenses, Reports
                  and the profit figures.
                </p>
              )}
            </div>

            <div className="card p-4 space-y-3">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={hm.showEstimates}
                  onChange={(e) => saveHm({ showEstimates: e.target.checked })}
                />
                <span>
                  Show estimates in Reports
                  <span className={`block ${muted}`}>
                    A greyed "Home & mileage (est.)" column, until the
                    accountant's figures for that year are in. It isn't taken
                    off the profit figures.
                  </span>
                </span>
              </label>
              <FormField label="Licence agreement (if you have one)">
                <DocumentUploader
                  documents={hm.licenceDocs}
                  onChange={(docs) => saveHm({ licenceDocs: docs })}
                />
              </FormField>
            </div>
          </>
        )}
      </div>

      {scanning && (
        <ReceiptScanner
          file={scanning}
          onCancel={() => setScanning(null)}
          onDone={(file) => {
            setScanning(null);
            addPhoto(file);
          }}
        />
      )}

      {/* Bill form */}
      {billEditing && (
        <Modal
          title={
            billEditing === "new"
              ? "Add a bill"
              : `${billEditing.billType} bill`
          }
          onClose={closeBill}
          size="sm"
        >
          <div className="space-y-4">
            <div>
              {bf.receiptPath ? (
                <div className="flex items-center gap-2 text-sm">
                  <button
                    className="text-blue-600 dark:text-blue-400 truncate"
                    onClick={() =>
                      openReceipt(bf.receiptPath).catch((e) =>
                        toast.error(e.message),
                      )
                    }
                  >
                    📎 {bf.receiptName || "Photo"}
                  </button>
                  <label className="btn-ghost text-xs cursor-pointer">
                    Replace
                    <input
                      type="file"
                      accept={RECEIPT_ACCEPT}
                      className="hidden"
                      onChange={pickPhoto}
                    />
                  </label>
                </div>
              ) : (
                <label className="btn-secondary w-full justify-center cursor-pointer">
                  {uploading ? "Uploading…" : "📷 Add a photo of the bill"}
                  <input
                    type="file"
                    accept={RECEIPT_ACCEPT}
                    capture="environment"
                    className="hidden"
                    onChange={pickPhoto}
                    disabled={uploading}
                  />
                </label>
              )}
            </div>
            <FormGrid cols={2}>
              <FormField label="Amount">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={bf.amount}
                  onChange={bset("amount")}
                  autoFocus
                />
              </FormField>
              <FormField label="Type">
                <select
                  className="input"
                  value={bf.billType}
                  onChange={bset("billType")}
                >
                  {BILL_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Bill date">
                <input
                  className="input"
                  type="date"
                  value={bf.billDate}
                  onChange={bset("billDate")}
                />
              </FormField>
            </FormGrid>
            <details>
              <summary className="text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                More details
              </summary>
              <div className="space-y-3 mt-3">
                <FormField label="Supplier">
                  <input
                    className="input"
                    value={bf.supplier}
                    onChange={bset("supplier")}
                  />
                </FormField>
                <FormGrid cols={2}>
                  <FormField label="Covers from">
                    <input
                      className="input"
                      type="date"
                      value={bf.periodFrom}
                      onChange={bset("periodFrom")}
                    />
                  </FormField>
                  <FormField label="Covers to">
                    <input
                      className="input"
                      type="date"
                      value={bf.periodTo}
                      onChange={bset("periodTo")}
                    />
                  </FormField>
                </FormGrid>
                <FormField label="Notes">
                  <input
                    className="input"
                    value={bf.notes}
                    onChange={bset("notes")}
                  />
                </FormField>
              </div>
            </details>
          </div>
          <ModalFooter>
            {billEditing !== "new" && (
              <button className="btn-danger mr-auto" onClick={deleteBill}>
                Delete
              </button>
            )}
            <button className="btn-secondary" onClick={closeBill}>
              Cancel
            </button>
            <button
              className="btn-primary"
              onClick={saveBill}
              disabled={uploading}
            >
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* Trip form */}
      {tripEditing && (
        <Modal
          title={tripEditing === "new" ? "Add a trip" : "Trip"}
          onClose={() => setTripEditing(null)}
          size="sm"
        >
          <div className="space-y-4">
            <FormGrid cols={2}>
              <FormField label="From">
                <input
                  className="input"
                  value={tf.fromPlace}
                  onChange={tset("fromPlace")}
                  placeholder="e.g. Home"
                />
              </FormField>
              <FormField label="To">
                <input
                  className="input"
                  value={tf.toPlace}
                  onChange={tset("toPlace")}
                  placeholder="e.g. County Hall"
                />
              </FormField>
              <FormField label="Miles (one way)">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tf.miles}
                  onChange={tset("miles")}
                />
              </FormField>
              <FormField label="Date">
                <input
                  className="input"
                  type="date"
                  value={tf.tripDate}
                  onChange={tset("tripDate")}
                />
              </FormField>
            </FormGrid>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={tf.returnTrip}
                onChange={tset("returnTrip")}
              />
              Return trip (counts the miles twice)
            </label>
            <FormField label="Purpose">
              <input
                className="input"
                value={tf.purpose}
                onChange={tset("purpose")}
                placeholder="e.g. Contract meeting with WSCC"
              />
            </FormField>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={tf.unsure}
                onChange={tset("unsure")}
              />
              Not sure if this counts — let the accountant decide
            </label>
            <details>
              <summary className="text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
                More details
              </summary>
              <div className="space-y-3 mt-3">
                <FormField label="Vehicle">
                  <select
                    className="input"
                    value={tf.vehicle}
                    onChange={tset("vehicle")}
                  >
                    {Object.entries(VEHICLES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Notes">
                  <input
                    className="input"
                    value={tf.notes}
                    onChange={tset("notes")}
                  />
                </FormField>
              </div>
            </details>
            {tripEditing === "new" && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={tf.saveJourney}
                  onChange={tset("saveJourney")}
                />
                Save this journey for one-tap next time
              </label>
            )}
          </div>
          <ModalFooter>
            {tripEditing !== "new" && (
              <button className="btn-danger mr-auto" onClick={deleteTrip}>
                Delete
              </button>
            )}
            <button
              className="btn-secondary"
              onClick={() => setTripEditing(null)}
            >
              Cancel
            </button>
            <button className="btn-primary" onClick={saveTrip}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* Accountant's figures */}
      {af && (
        <Modal
          title={`Accountant's figures — ${fy.label.toLowerCase()}`}
          onClose={() => setAf(null)}
          size="sm"
        >
          <div className="space-y-4">
            <p className={muted}>
              These go into Expenses as costs paid by you personally, dated{" "}
              {day(fyKey)} {fy.end.getFullYear()} — so they show in Reports and
              the accountant pack. Leave a box empty to remove it.
            </p>
            <FormGrid cols={2}>
              <FormField label="Home office £">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={af.homeOffice}
                  onChange={(e) =>
                    setAf((p) => ({ ...p, homeOffice: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Mileage £">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={af.mileage}
                  onChange={(e) =>
                    setAf((p) => ({ ...p, mileage: e.target.value }))
                  }
                />
              </FormField>
            </FormGrid>
            <FormField label="Method the accountant used (optional)">
              <input
                className="input"
                value={af.method}
                placeholder="e.g. Flat rate £6 a week"
                onChange={(e) =>
                  setAf((p) => ({ ...p, method: e.target.value }))
                }
              />
            </FormField>
            <FormField label="Note (optional)">
              <input
                className="input"
                value={af.note}
                onChange={(e) => setAf((p) => ({ ...p, note: e.target.value }))}
              />
            </FormField>
          </div>
          <ModalFooter>
            <button className="btn-secondary" onClick={() => setAf(null)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveFigures}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
