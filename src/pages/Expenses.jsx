import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import {
  MONTHS,
  YEARS,
  currentMonth,
  currentYear,
  fmt,
  uid,
} from "../lib/utils";
import {
  accountsSettings,
  expenseCategories,
  PAID_FROM,
  splitGross,
} from "../lib/accounts";
import {
  uploadReceipt,
  openReceipt,
  deleteReceipt,
  RECEIPT_ACCEPT,
} from "../lib/receipts";
import ReceiptScanner from "../components/ReceiptScanner";
import { isPhoto } from "../lib/scan";
import { NOT_ON_VAT_DEFAULT, CAPITAL_ASSET_MIN } from "../lib/vat";

// Business expenses (Phase 2, P2-06 / P2-08). You type the gross (what you
// paid) and pick the VAT rate; net and VAT are worked out. Only expenses with
// a proper VAT receipt count towards VAT you can reclaim.

const today = () => new Date().toISOString().split("T")[0];
const VAT_OPTIONS = [
  { v: "20", l: "20% (standard)" },
  { v: "5", l: "5% (reduced)" },
  { v: "0", l: "No VAT" },
  { v: "custom", l: "Other amount…" },
];
const EMPTY = {
  date: "",
  paidDate: "",
  supplier: "",
  category: "",
  description: "",
  gross: "",
  vatChoice: "20",
  vatCustom: "",
  hasVatReceipt: true,
  isCapitalAsset: false,
  paidFrom: "company_bank",
  notes: "",
  receiptPath: null,
  receiptName: null,
};

const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";

function downloadCSV(rows, name) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Expenses() {
  const { expenses = [], setExpenses, settings, setSettings } = useApp();
  const showConfirm = useConfirm();

  const categories = expenseCategories(settings);
  // Flat rate VAT: only single assets of £2,000+ get their VAT back
  const isFlat = accountsSettings(settings).vatScheme === "flat";
  const visibleCats = categories.filter((c) => !c.hidden).map((c) => c.name);

  // ── Filters ────────────────────────────────────────────────────────────
  const [month, setMonth] = useState(currentMonth()); // "all" or 0-11
  const [year, setYear] = useState(currentYear());
  const [catF, setCatF] = useState("all");
  const [paidF, setPaidF] = useState("all");
  const [search, setSearch] = useState("");

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      const d = e.date ? new Date(e.date) : null;
      if (!d) return false;
      if (d.getFullYear() !== Number(year)) return false;
      if (month !== "all" && d.getMonth() !== Number(month)) return false;
      if (catF !== "all" && e.category !== catF) return false;
      if (paidF !== "all" && e.paidFrom !== paidF) return false;
      if (
        q &&
        ![e.supplier, e.description, e.category, e.notes]
          .join(" ")
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [expenses, month, year, catF, paidF, search]);

  const totals = useMemo(() => {
    const t = { net: 0, vat: 0, gross: 0, reclaim: 0, director: 0 };
    list.forEach((e) => {
      t.net += e.net;
      t.vat += e.vat;
      t.gross += e.gross;
      if (e.hasVatReceipt) t.reclaim += e.vat;
      if (e.paidFrom === "director") t.director += e.gross;
    });
    return t;
  }, [list]);

  const byCategory = useMemo(() => {
    const m = new Map();
    list.forEach((e) => m.set(e.category, (m.get(e.category) || 0) + e.gross));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [list]);

  // ── Add / edit ─────────────────────────────────────────────────────────
  const [form, setForm] = useState(null);
  const [editing, setEditing] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // ── Receipt (uploaded straight away, kept only if the form is saved) ──
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(null); // photo being scanned
  // A receipt uploaded in this form that isn't saved on the expense yet
  const isNewUpload = (path) => !!path && path !== editing?.receiptPath;

  const addReceipt = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const old = form.receiptPath;
      const { path, name } = await uploadReceipt(file);
      setForm((f) => ({ ...f, receiptPath: path, receiptName: name }));
      if (isNewUpload(old)) deleteReceipt(old).catch(() => {});
      toast.success(
        editing ? "Receipt added — press Save to keep it." : "Receipt added.",
      );
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };
  const pickReceipt = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // lets the same file be picked again
    if (isPhoto(file)) setScanning(file);
    else addReceipt(file);
  };
  const removeReceiptFromForm = () => {
    if (isNewUpload(form.receiptPath))
      deleteReceipt(form.receiptPath).catch(() => {});
    setForm((f) => ({ ...f, receiptPath: null, receiptName: null }));
  };
  const viewReceipt = (path) =>
    openReceipt(path).catch((e) => toast.error(e.message));

  // Closing without saving removes a receipt uploaded in this form
  const closeForm = () => {
    if (uploading) {
      toast.error("Please wait for the receipt to finish uploading.");
      return false;
    }
    if (form && isNewUpload(form.receiptPath))
      deleteReceipt(form.receiptPath).catch(() => {});
    setForm(null);
    return true;
  };

  const suppliers = useMemo(
    () => [...new Set(expenses.map((e) => e.supplier).filter(Boolean))].sort(),
    [expenses],
  );

  const openAdd = () => {
    setEditing(null);
    setForm({ ...EMPTY, date: today(), category: visibleCats[0] || "Other" });
  };
  const openEdit = (e) => {
    const preset = ["20", "5", "0"].find(
      (r) => e.vatRate != null && Number(r) === Number(e.vatRate),
    );
    setEditing(e);
    setForm({
      ...EMPTY,
      ...e,
      gross: String(e.gross),
      vatChoice: preset || "custom",
      vatCustom: preset ? "" : String(e.vat),
      paidDate: e.paidDate && e.paidDate !== e.date ? e.paidDate : "",
    });
  };

  // Picking a supplier you've used before fills in its usual category / VAT
  const pickSupplier = (name) => {
    setForm((f) => {
      const last = !editing && expenses.find((e) => e.supplier === name);
      if (!last) return { ...f, supplier: name };
      const preset = ["20", "5", "0"].find(
        (r) => last.vatRate != null && Number(r) === Number(last.vatRate),
      );
      return {
        ...f,
        supplier: name,
        category: last.category,
        vatChoice: preset || f.vatChoice,
        hasVatReceipt: last.hasVatReceipt,
        paidFrom: last.paidFrom,
      };
    });
  };

  const split = form
    ? form.vatChoice === "custom"
      ? {
          vat: Math.round((Number(form.vatCustom) || 0) * 100) / 100,
          net:
            Math.round(
              ((Number(form.gross) || 0) - (Number(form.vatCustom) || 0)) * 100,
            ) / 100,
        }
      : splitGross(form.gross, form.vatChoice)
    : null;

  const save = async () => {
    if (uploading) {
      toast.error("Please wait for the receipt to finish uploading.");
      return;
    }
    const missing = [
      !form.date && "Date",
      !form.supplier.trim() && "Supplier",
      !(Number(form.gross) > 0) && "Amount",
    ].filter(Boolean);
    if (missing.length) {
      toast.error(`Please fill in: ${missing.join(", ")}`);
      return;
    }
    if (split.net < 0) {
      toast.error("The VAT can't be more than the amount paid.");
      return;
    }
    // B-27: the same receipt entered twice would claim its VAT twice. Same
    // amount and supplier within 3 days of each other → ask first.
    const gross = Math.round(Number(form.gross) * 100) / 100;
    const sameSupplier = (x) =>
      x.trim().toLowerCase() === form.supplier.trim().toLowerCase();
    const near = (d) =>
      Math.abs(new Date(d) - new Date(form.date)) <= 3 * 86400000;
    const twin = expenses.find(
      (e) =>
        e.id !== editing?.id &&
        Math.abs((Number(e.gross) || 0) - gross) < 0.005 &&
        sameSupplier(e.supplier || "") &&
        near(e.date),
    );
    if (
      twin &&
      (!editing ||
        editing.gross !== gross ||
        editing.date !== form.date ||
        !sameSupplier(editing.supplier || ""))
    ) {
      const yes = await showConfirm({
        title: "This looks like an expense you've already added",
        message: `${twin.supplier}, ${fmt(twin.gross)} on ${fmtDate(twin.date)}${twin.vat > 0 ? ` (VAT ${fmt(twin.vat)})` : ""} is already recorded. Saving this one too would count it — and claim its VAT — twice. Only save if it's a separate purchase.`,
        type: "warning",
        confirmLabel: "Save anyway",
      });
      if (!yes) return;
    }
    const rec = {
      id: editing?.id || uid(),
      createdAt: editing?.createdAt || Date.now(),
      date: form.date,
      paidDate: form.paidDate || form.date,
      supplier: form.supplier.trim(),
      category: form.category || "Other",
      description: form.description.trim(),
      gross: Math.round(Number(form.gross) * 100) / 100,
      net: split.net,
      vat: split.vat,
      vatRate: form.vatChoice === "custom" ? null : Number(form.vatChoice),
      hasVatReceipt: split.vat > 0 && !!form.hasVatReceipt,
      isCapitalAsset: !!form.isCapitalAsset,
      paidFrom: form.paidFrom,
      receiptPath: form.receiptPath || null,
      receiptName: form.receiptPath ? form.receiptName || "Receipt" : null,
      notes: form.notes || "",
    };
    const ok = await setExpenses(
      editing
        ? expenses.map((e) => (e.id === editing.id ? rec : e))
        : [rec, ...expenses],
      {
        action: editing ? "update" : "create",
        id: rec.id,
        label: `Expense ${editing ? "updated" : "added"}: ${rec.supplier} ${fmt(rec.gross)}`,
        changes: {
          Date: fmtDate(rec.date),
          Category: rec.category,
          ...(rec.vat > 0 && { VAT: fmt(rec.vat) }),
          "Paid from": PAID_FROM[rec.paidFrom],
        },
      },
    );
    if (ok === false) return;
    // Replaced or removed receipt: the old file is no longer needed
    if (editing?.receiptPath && editing.receiptPath !== rec.receiptPath)
      deleteReceipt(editing.receiptPath).catch((err) =>
        console.error("old receipt not removed:", err),
      );
    toast.success(editing ? "Expense updated." : "Expense added.");
    setForm(null);
  };

  const remove = async (e) => {
    const yes = await showConfirm({
      title: "Delete this expense?",
      message: `${e.supplier} · ${fmt(e.gross)} on ${fmtDate(e.date)}.${e.receiptPath ? " Its receipt is deleted too." : ""}`,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    const ok = await setExpenses(
      expenses.filter((x) => x.id !== e.id),
      {
        action: "delete",
        id: e.id,
        label: `Expense deleted: ${e.supplier} ${fmt(e.gross)}`,
      },
    );
    if (ok === false) return;
    if (e.receiptPath)
      deleteReceipt(e.receiptPath).catch((err) =>
        console.error("receipt not removed:", err),
      );
    toast.success("Expense deleted.");
  };

  // ── Categories editor ─────────────────────────────────────────────────
  const [catForm, setCatForm] = useState(null); // [{ name, was, hidden }]
  const [newCat, setNewCat] = useState("");
  const openCats = () => {
    setCatForm(
      categories.map((c) => ({
        ...c,
        was: c.name,
        notOnVat: c.notOnVat ?? NOT_ON_VAT_DEFAULT.includes(c.name),
      })),
    );
    setNewCat("");
  };
  const saveCats = async () => {
    const cleaned = catForm
      .map((c) => ({ ...c, name: c.name.trim() }))
      .filter((c) => c.name);
    const names = cleaned.map((c) => c.name.toLowerCase());
    if (new Set(names).size !== names.length) {
      toast.error("Two categories have the same name.");
      return;
    }
    // Renamed categories: move their expenses to the new name
    const renames = cleaned.filter((c) => c.was && c.was !== c.name);
    await setSettings({
      ...settings,
      accounts: {
        ...accountsSettings(settings),
        expenseCategories: cleaned.map(
          ({ name, hidden, notOnVat, flatRateGoods }) => ({
            name,
            hidden: !!hidden,
            notOnVat: !!notOnVat,
            ...(flatRateGoods != null && { flatRateGoods }),
          }),
        ),
      },
    });
    if (renames.length) {
      const map = new Map(renames.map((c) => [c.was, c.name]));
      await setExpenses(
        expenses.map((e) =>
          map.has(e.category) ? { ...e, category: map.get(e.category) } : e,
        ),
      );
    }
    toast.success("Categories saved.");
    setCatForm(null);
  };

  const exportCSV = () => {
    const label = month === "all" ? `${year}` : `${MONTHS[month]}-${year}`;
    downloadCSV(
      [
        [
          "Date",
          "Paid on",
          "Supplier",
          "Description",
          "Category",
          "Net",
          "VAT",
          "Gross",
          "VAT receipt",
          "Paid from",
          "Receipt file",
          "Notes",
        ],
        ...list.map((e) => [
          e.date,
          e.paidDate,
          e.supplier,
          e.description,
          e.category,
          e.net.toFixed(2),
          e.vat.toFixed(2),
          e.gross.toFixed(2),
          e.hasVatReceipt ? "Yes" : "No",
          PAID_FROM[e.paidFrom],
          e.receiptName || "",
          e.notes,
        ]),
      ],
      `expenses-${label}.csv`,
    );
  };

  const periodLabel = month === "all" ? `${year}` : `${MONTHS[month]} ${year}`;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Expenses"
        subtitle={`${list.length} in ${periodLabel} · ${fmt(totals.gross)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-secondary text-sm" onClick={openCats}>
              Categories
            </button>
            <button
              className="btn-secondary text-sm"
              onClick={exportCSV}
              disabled={!list.length}
            >
              Export CSV
            </button>
            <button className="btn-primary" onClick={openAdd}>
              + Add expense
            </button>
          </div>
        }
      />

      <div className="page-body space-y-4">
        {/* Filters */}
        <div className="card p-3 space-y-2">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            <select
              className="input"
              value={month}
              onChange={(e) =>
                setMonth(
                  e.target.value === "all" ? "all" : Number(e.target.value),
                )
              }
              aria-label="Month"
            >
              <option value="all">All months</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              aria-label="Year"
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={catF}
              onChange={(e) => setCatF(e.target.value)}
              aria-label="Category"
            >
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={paidF}
              onChange={(e) => setPaidF(e.target.value)}
              aria-label="Paid from"
            >
              <option value="all">Paid from anywhere</option>
              {Object.entries(PAID_FROM).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <input
              className="input col-span-2 lg:col-span-1"
              type="search"
              placeholder="Search supplier, description…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Totals */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Net (ex-VAT)" value={fmt(totals.net)} />
          <Stat
            label="VAT you can reclaim"
            value={fmt(totals.reclaim)}
            sub={
              totals.vat - totals.reclaim > 0.01
                ? `${fmt(totals.vat - totals.reclaim)} without a VAT receipt`
                : "with VAT receipts"
            }
          />
          <Stat label="Total paid" value={fmt(totals.gross)} />
          <Stat
            label="Paid by director"
            value={fmt(totals.director)}
            sub="owed back to you"
          />
        </div>

        {list.length === 0 ? (
          <EmptyState
            icon="🧾"
            title={
              expenses.length
                ? `No expenses in ${periodLabel}`
                : "No expenses yet"
            }
            description="Record fuel, insurance, phone, software and every other business cost here — with its VAT — so your accounts and VAT return are complete."
            action={
              <button className="btn-primary" onClick={openAdd}>
                + Add expense
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* List */}
            <div className="lg:col-span-2">
              {/* Phones: cards */}
              <div className="md:hidden space-y-2">
                {list.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => openEdit(e)}
                    className="card p-3 w-full text-left"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
                          {e.receiptPath && (
                            <span className="mr-1" title="Receipt attached">
                              📎
                            </span>
                          )}
                          {e.supplier}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {fmtDate(e.date)} · {e.category}
                        </p>
                        {e.description && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {e.description}
                          </p>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          {fmt(e.gross)}
                        </p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          {e.vat > 0 ? `VAT ${fmt(e.vat)}` : "No VAT"}
                          {e.vat > 0 && !e.hasVatReceipt && " · no receipt"}
                        </p>
                        {e.paidFrom === "director" && (
                          <p className="text-[11px] text-purple-600 dark:text-purple-400">
                            Director
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {/* Tablets and up: table */}
              <div className="hidden md:block card overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr>
                      {[
                        "Date",
                        "Supplier",
                        "Category",
                        "Net",
                        "VAT",
                        "Total",
                        "",
                      ].map((h, i) => (
                        <th
                          key={i}
                          className={`th ${i >= 3 && i <= 5 ? "text-right" : ""}`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((e) => (
                      <tr key={e.id} className="tr">
                        <td className="td whitespace-nowrap">
                          {fmtDate(e.date)}
                        </td>
                        <td className="td">
                          <p className="font-medium text-gray-900 dark:text-gray-100">
                            {e.supplier}
                          </p>
                          <p className="muted">
                            {e.description}
                            {e.paidFrom !== "company_bank" && (
                              <span className="text-purple-600 dark:text-purple-400">
                                {e.description ? " · " : ""}
                                {PAID_FROM[e.paidFrom]}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="td">{e.category}</td>
                        <td className="td text-right">{fmt(e.net)}</td>
                        <td className="td text-right">
                          {e.vat > 0 ? fmt(e.vat) : "—"}
                          {e.vat > 0 && !e.hasVatReceipt && (
                            <span
                              className="block text-[10px] text-amber-600 dark:text-amber-400"
                              title="No VAT receipt — can't be reclaimed"
                            >
                              no receipt
                            </span>
                          )}
                        </td>
                        <td className="td text-right font-medium">
                          {fmt(e.gross)}
                        </td>
                        <td className="td whitespace-nowrap text-right">
                          {e.receiptPath && (
                            <button
                              className="btn-ghost text-xs"
                              onClick={() => viewReceipt(e.receiptPath)}
                              title={`Open receipt: ${e.receiptName || ""}`}
                            >
                              📎
                            </button>
                          )}
                          <button
                            className="btn-ghost text-xs"
                            onClick={() => openEdit(e)}
                          >
                            Edit
                          </button>
                          <button
                            className="btn-delete text-xs"
                            onClick={() => remove(e)}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* By category */}
            <div className="card p-4 self-start">
              <h3 className="section-title mb-3">By category</h3>
              <ul className="space-y-2.5">
                {byCategory.map(([cat, amt]) => (
                  <li key={cat}>
                    <div className="flex justify-between gap-2 text-sm">
                      <button
                        type="button"
                        className="text-left text-gray-700 dark:text-gray-300 hover:underline truncate"
                        onClick={() => setCatF(catF === cat ? "all" : cat)}
                      >
                        {cat}
                      </button>
                      <span className="font-medium text-gray-900 dark:text-gray-100">
                        {fmt(amt)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden mt-1">
                      <div
                        className="h-full bg-blue-500"
                        style={{
                          width: `${Math.round((amt / (byCategory[0][1] || 1)) * 100)}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Add / edit form */}
      {form && (
        <Modal
          title={editing ? "Edit expense" : "Add expense"}
          onClose={closeForm}
          size="md"
        >
          <div className="space-y-4">
            <FormGrid cols={2}>
              <FormField label="Date on receipt *">
                <input
                  className="input"
                  type="date"
                  value={form.date}
                  onChange={(e) => set("date", e.target.value)}
                />
              </FormField>
              <FormField label="Supplier *">
                <input
                  className="input"
                  list="expense-suppliers"
                  value={form.supplier}
                  onChange={(e) => pickSupplier(e.target.value)}
                  placeholder="e.g. Shell Crawley"
                />
                <datalist id="expense-suppliers">
                  {suppliers.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Category">
                <select
                  className="input"
                  value={form.category}
                  onChange={(e) => set("category", e.target.value)}
                >
                  {/* Keep a hidden category if this expense already uses it */}
                  {[
                    ...new Set([
                      ...visibleCats,
                      ...(form.category ? [form.category] : []),
                    ]),
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Description">
                <input
                  className="input"
                  value={form.description}
                  onChange={(e) => set("description", e.target.value)}
                  placeholder="e.g. Diesel for spare car"
                />
              </FormField>
            </FormGrid>

            <FormGrid cols={2}>
              <FormField label="Amount paid (incl. VAT) *">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={form.gross}
                  onChange={(e) => set("gross", e.target.value)}
                  placeholder="0.00"
                />
              </FormField>
              <FormField label="VAT">
                <select
                  className="input"
                  value={form.vatChoice}
                  onChange={(e) => set("vatChoice", e.target.value)}
                >
                  {VAT_OPTIONS.map((o) => (
                    <option key={o.v} value={o.v}>
                      {o.l}
                    </option>
                  ))}
                </select>
              </FormField>
            </FormGrid>
            {form.vatChoice === "custom" && (
              <FormField label="VAT amount (from the receipt)">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={form.vatCustom}
                  onChange={(e) => set("vatCustom", e.target.value)}
                />
              </FormField>
            )}
            <p className="text-sm text-gray-600 dark:text-gray-300 -mt-1">
              Net <b>{fmt(split.net)}</b> + VAT <b>{fmt(split.vat)}</b> ={" "}
              <b>{fmt(Number(form.gross) || 0)}</b>
            </p>
            {split.vat > 0 && (
              <label className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded"
                  checked={!!form.hasVatReceipt}
                  onChange={(e) => set("hasVatReceipt", e.target.checked)}
                />
                I have a proper VAT receipt (shows the supplier&apos;s VAT
                number) — needed to reclaim the VAT
              </label>
            )}
            {isFlat &&
              split.vat > 0 &&
              Number(form.gross) >= CAPITAL_ASSET_MIN && (
                <label className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded mt-0.5"
                    checked={!!form.isCapitalAsset}
                    onChange={(e) => set("isCapitalAsset", e.target.checked)}
                  />
                  <span>
                    This is one item costing £2,000 or more that the business
                    keeps (e.g. a vehicle, a wheelchair lift, a laptop)
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      On the flat rate scheme, VAT is only claimed back on
                      these.
                    </span>
                  </span>
                </label>
              )}

            <FormGrid cols={2}>
              <FormField label="Paid from">
                <select
                  className="input"
                  value={form.paidFrom}
                  onChange={(e) => set("paidFrom", e.target.value)}
                >
                  {Object.entries(PAID_FROM).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Paid on (if a different day)">
                <input
                  className="input"
                  type="date"
                  value={form.paidDate}
                  onChange={(e) => set("paidDate", e.target.value)}
                />
              </FormField>
            </FormGrid>
            {form.paidFrom === "director" && (
              <p className="text-xs text-purple-700 dark:text-purple-400 -mt-2">
                Paid with your own money — the company owes you this back
                (director&apos;s loan account).
              </p>
            )}
            <FormField label="Notes">
              <textarea
                className="input"
                rows={2}
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            </FormField>
            {/* Receipt */}
            <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-3">
              {uploading ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  ⏳ Uploading receipt…
                </p>
              ) : form.receiptPath ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <span aria-hidden="true">📎</span>
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left text-sm text-blue-600 dark:text-blue-400 hover:underline truncate"
                    onClick={() => viewReceipt(form.receiptPath)}
                  >
                    {form.receiptName || "Receipt"}
                  </button>
                  <label className="btn-secondary text-xs cursor-pointer">
                    Replace
                    <input
                      type="file"
                      accept={RECEIPT_ACCEPT}
                      className="hidden"
                      onChange={pickReceipt}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-danger text-xs"
                    onClick={removeReceiptFromForm}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <label className="btn-secondary text-sm cursor-pointer hidden [@media(pointer:coarse)]:inline-flex">
                      📷 Scan receipt
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={pickReceipt}
                      />
                    </label>
                    <label className="btn-secondary text-sm cursor-pointer">
                      📎 Add receipt
                      <input
                        type="file"
                        accept={RECEIPT_ACCEPT}
                        className="hidden"
                        onChange={pickReceipt}
                      />
                    </label>
                  </div>
                  <p className="text-xs text-gray-400 dark:text-gray-500">
                    Photos are straightened and cleaned up for you. PDFs are
                    fine too.
                  </p>
                </div>
              )}
            </div>
          </div>
          <ModalFooter>
            {editing && (
              <button
                type="button"
                className="btn-danger sm:mr-auto"
                onClick={() => {
                  if (closeForm()) remove(editing);
                }}
              >
                Delete
              </button>
            )}
            <button className="btn-secondary" onClick={closeForm}>
              Cancel
            </button>
            <button className="btn-primary" onClick={save} disabled={uploading}>
              {editing ? "Save" : "Add expense"}
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* Categories */}
      {catForm && (
        <Modal
          title="Expense categories"
          onClose={() => setCatForm(null)}
          size="sm"
        >
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            Rename (existing expenses move to the new name), add, or hide ones
            you don&apos;t use. Tick <b>No VAT</b> for costs that never have VAT
            (vehicle tax, MOT, council licences) — they stay off the VAT return
            completely.
          </p>
          <ul className="space-y-2">
            {catForm.map((c, i) => (
              <li key={i} className="flex items-center gap-2">
                <input
                  className={`input flex-1 ${c.hidden ? "opacity-50" : ""}`}
                  value={c.name}
                  onChange={(e) =>
                    setCatForm((list) =>
                      list.map((x, j) =>
                        j === i ? { ...x, name: e.target.value } : x,
                      ),
                    )
                  }
                />
                <label
                  className="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300 whitespace-nowrap cursor-pointer"
                  title="Never has VAT — left off the VAT return"
                >
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded"
                    checked={!!c.notOnVat}
                    onChange={(e) =>
                      setCatForm((list) =>
                        list.map((x, j) =>
                          j === i ? { ...x, notOnVat: e.target.checked } : x,
                        ),
                      )
                    }
                  />
                  No VAT
                </label>
                <button
                  type="button"
                  className="btn-ghost text-xs whitespace-nowrap"
                  onClick={() =>
                    setCatForm((list) =>
                      list.map((x, j) =>
                        j === i ? { ...x, hidden: !x.hidden } : x,
                      ),
                    )
                  }
                >
                  {c.hidden ? "Show" : "Hide"}
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2 mt-3">
            <input
              className="input flex-1"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              placeholder="New category"
              onKeyDown={(e) => {
                if (e.key === "Enter" && newCat.trim()) {
                  setCatForm((l) => [
                    ...l,
                    { name: newCat.trim(), hidden: false },
                  ]);
                  setNewCat("");
                }
              }}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={!newCat.trim()}
              onClick={() => {
                setCatForm((l) => [
                  ...l,
                  { name: newCat.trim(), hidden: false },
                ]);
                setNewCat("");
              }}
            >
              Add
            </button>
          </div>
          <ModalFooter>
            <button className="btn-secondary" onClick={() => setCatForm(null)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveCats}>
              Save categories
            </button>
          </ModalFooter>
        </Modal>
      )}
      {scanning && (
        <ReceiptScanner
          file={scanning}
          onCancel={() => setScanning(null)}
          onDone={(file) => {
            setScanning(null);
            addReceipt(file);
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="card p-3 sm:p-4">
      <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
      <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-0.5">
        {value}
      </p>
      {sub && (
        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
          {sub}
        </p>
      )}
    </div>
  );
}
