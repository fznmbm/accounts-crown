import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../context/ConfirmContext";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import { fmt, uid, MONTHS_SHORT } from "../lib/utils";
import { recentVatPeriods, VAT_SCHEMES } from "../lib/accounts";
import {
  buildVatPeriod,
  freezeVatPeriod,
  vatHistory,
  vatSettings,
} from "../lib/vat";
import { buildVatPack, attachPaths } from "../lib/vatPack";
import { CONFIG } from "../config";

// VAT (Phase 2, P2-02 to P2-05). Built so you can see what is happening with
// your VAT in plain English: what you collected, what you claim back, what
// you owe and when, and what is left out and why. The HMRC boxes, the
// accountant's pack and filing are at the bottom.

const today = () => new Date().toISOString().split("T")[0];
const fmtDay = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";

const SCHEME_EXPLAIN = {
  standard:
    "Standard accounting: VAT is due on invoices dated in the period, and claimed on costs dated in it.",
  cash: "Cash accounting: VAT is due when you're paid, and claimed back when you pay.",
  flat: "Flat rate: you pay a fixed % of your takings (VAT included) and don't claim VAT on costs.",
};

const STATUS_CHIP = {
  outside: "chip-gray",
  open: "chip-blue",
  ready: "chip-amber",
  pack_sent: "chip-blue",
  overdue: "chip-red",
  filed: "chip-green",
  paid: "chip-green",
};

const REASONS = {
  not_paid_yet: {
    title: "Not paid to you yet",
    explain: "Counts in the return for the period the money arrives.",
  },
  next_period: {
    title: "Paid after the period ended",
    explain: "Claimed in the return for the period you paid it.",
  },
  no_vat_receipt: {
    title: "VAT you could still claim",
    explain:
      "These have VAT but no VAT receipt ticked. Find the receipt, tick it on the expense, and the VAT is claimed.",
  },
  not_on_vat: {
    title: "No VAT on these",
    explain:
      "Things like vehicle tax, MOT and council licences have no VAT and stay off the return.",
  },
  flat_rate: {
    title: "Costs (flat rate)",
    explain:
      "On the flat rate scheme VAT on costs isn't claimed, except on single assets of £2,000 or more.",
  },
};

// Boxes you can add an adjustment to, in plain words
const ADJ_BOXES = [
  { box: 1, label: "Box 1 — extra VAT you owe (e.g. fuel scale charge)" },
  { box: 4, label: "Box 4 — extra VAT you claim back (e.g. bad debt relief)" },
  { box: 6, label: "Box 6 — extra sales, without VAT" },
  { box: 7, label: "Box 7 — extra costs, without VAT" },
  { box: 2, label: "Box 2 — VAT on goods from the EU (NI only)" },
  { box: 8, label: "Box 8 — goods sold to the EU (NI only)" },
  { box: 9, label: "Box 9 — goods bought from the EU (NI only)" },
];

const BOXES = [
  [1, "VAT due on sales"],
  [2, "VAT due on goods from the EU"],
  [3, "Total VAT due (1 + 2)"],
  [4, "VAT reclaimed on costs"],
  [5, "Net VAT to pay or reclaim"],
  [6, "Total sales, without VAT"],
  [7, "Total costs, without VAT"],
  [8, "Goods sold to the EU"],
  [9, "Goods bought from the EU"],
];

const PAGE_FOR = {
  invoice: "/invoices",
  remittance: "/remittances",
  expense: "/expenses",
  payment: "/payments",
  allocation: "/allocations",
};

export default function Vat() {
  const {
    settings,
    invoices = [],
    remittances = [],
    expenses = [],
    payments = [],
    allocations = [],
    staff = [],
    monthCloses = [],
    vatReturns = [],
    setVatReturns,
  } = useApp();
  const { user } = useAuth();
  const showConfirm = useConfirm();

  const vs = vatSettings(settings);
  const data = useMemo(
    () => ({
      settings,
      invoices,
      remittances,
      expenses,
      payments,
      allocations,
      staff,
      monthCloses,
      vatReturns,
    }),
    [
      settings,
      invoices,
      remittances,
      expenses,
      payments,
      allocations,
      staff,
      monthCloses,
      vatReturns,
    ],
  );

  // ── Periods: the last 8; start on the one that needs you ────────────────
  const periods = useMemo(() => recentVatPeriods(vs, 8), [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(() => vatHistory(data, 4), [data]);
  const [key, setKey] = useState(null);
  const firstKey = useMemo(() => {
    const due = history.find((h) =>
      ["ready", "pack_sent", "overdue", "filed"].includes(h.status.key),
    );
    return (due || history[0])?.period.key;
  }, [history]);
  const period = periods.find((p) => p.key === (key || firstKey)) || periods[0];

  const v = useMemo(() => buildVatPeriod(period, data), [period, data]);
  const row = v.row;
  const locked = row && (row.status === "filed" || row.status === "paid");

  // ── Saving the period's row ─────────────────────────────────────────────
  const saveRow = async (patch, audit) => {
    const base = row || {
      id: uid(),
      periodKey: period.key,
      status: "open",
      adjustments: [],
      interimPayments: [],
      notes: "",
      createdAt: Date.now(),
    };
    const next = {
      ...base,
      periodStart: period.start.toLocaleDateString("en-CA"),
      periodEnd: period.end.toLocaleDateString("en-CA"),
      ...patch,
    };
    const list = row
      ? vatReturns.map((r) => (r.id === row.id ? next : r))
      : [next, ...vatReturns];
    return setVatReturns(list, {
      ...audit,
      id: next.id,
      label: `VAT ${period.label}: ${audit.label}`,
    });
  };

  // ── Modals ──────────────────────────────────────────────────────────────
  const [detail, setDetail] = useState(null); // { title, explain, groups }
  const [adjForm, setAdjForm] = useState(null);
  const [fileForm, setFileForm] = useState(null);
  const [payForm, setPayForm] = useState(null);
  const [packing, setPacking] = useState(null); // { done, total } while building
  const [interimForm, setInterimForm] = useState(null); // annual accounting

  const showLines = (title, explain, groups) =>
    setDetail({ title, explain, groups: groups.filter((g) => g.lines.length) });

  // ── The pack for the accountant (ZIP: summary PDF, CSVs, receipts) ──────
  const downloadPack = async () => {
    setPacking({ done: 0, total: 0 });
    try {
      const { blob, fileName, missing, failed } = await buildVatPack(
        attachPaths(v, expenses),
        {
          company: settings?.companyName || CONFIG.companyName,
          onProgress: (done, total) => setPacking({ done, total }),
        },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (failed.length)
        toast.warning(
          `Pack downloaded, but ${failed.length} receipt${failed.length === 1 ? "" : "s"} couldn't be downloaded — listed in missing-receipts.txt.`,
          { duration: 10000 },
        );
      else if (missing.length)
        toast.success(
          `Pack downloaded. ${missing.length} expense${missing.length === 1 ? " has" : "s have"} no receipt — listed inside.`,
        );
      else toast.success("Pack downloaded with every receipt.");
    } catch (e) {
      toast.error(e.message || "Couldn't build the pack. Please try again.");
    } finally {
      setPacking(null);
    }
  };

  const markPackSent = async () => {
    const ok = await saveRow(
      { status: "pack_sent", packSentAt: new Date().toISOString() },
      { action: "update", label: "pack sent to accountant" },
    );
    if (ok) toast.success("Marked as sent to your accountant.");
  };

  const openFile = () =>
    setFileForm({
      boxes: Object.fromEntries(BOXES.map(([b]) => [b, String(v.boxes[b])])),
      filedAt: today(),
      hmrcReference: "",
    });

  const saveFile = async () => {
    const f = fileForm;
    const boxes = Object.fromEntries(
      BOXES.map(([b]) => [b, Number(f.boxes[b]) || 0]),
    );
    const ok = await saveRow(
      {
        status: "filed",
        filedFigures: boxes,
        filedAt: f.filedAt,
        filedBy: user?.id || null,
        hmrcReference: f.hmrcReference.trim(),
        frozen: freezeVatPeriod(v),
      },
      {
        action: "update",
        label: `filed — Box 5 ${fmt(boxes[5])}`,
        changes: f.hmrcReference
          ? { "HMRC reference": f.hmrcReference }
          : undefined,
      },
    );
    if (ok) {
      toast.success(
        `${period.label} marked as filed. Its figures are now fixed.`,
      );
      setFileForm(null);
    }
  };

  const undoFile = async () => {
    const yes = await showConfirm({
      title: `Undo filing for ${period.label}?`,
      message:
        "Only do this if it was marked as filed by mistake. The figures go back to being worked out live, and the saved filed figures are removed.",
      type: "danger",
      confirmLabel: "Undo filing",
    });
    if (!yes) return;
    const ok = await saveRow(
      {
        status: row.packSentAt ? "pack_sent" : "open",
        filedFigures: null,
        filedAt: "",
        filedBy: null,
        hmrcReference: "",
        frozen: null,
        paidAt: "",
        paidAmount: null,
      },
      { action: "update", label: "filing undone" },
    );
    if (ok) toast.success("Filing undone.");
  };

  const savePaid = async () => {
    const ok = await saveRow(
      {
        status: "paid",
        paidAt: payForm.paidAt,
        paidAmount: Number(payForm.amount) || 0,
      },
      { action: "update", label: `paid ${fmt(Number(payForm.amount) || 0)}` },
    );
    if (ok) {
      toast.success("Payment recorded.");
      setPayForm(null);
    }
  };

  const undoPaid = async () => {
    const yes = await showConfirm({
      title: `Remove the payment for ${period.label}?`,
      message:
        "The return goes back to filed but not paid, and the payment date and amount are cleared.",
      type: "warning",
      confirmLabel: "Remove payment",
    });
    if (!yes) return;
    const ok = await saveRow(
      { status: "filed", paidAt: "", paidAmount: null },
      { action: "update", label: "payment removed" },
    );
    if (ok) toast.success("Payment removed.");
  };

  const saveAdj = async () => {
    const a = adjForm;
    const amount = Number(a.amount);
    if (!amount) return toast.error("Enter an amount.");
    if (!a.note.trim()) return toast.error("Say what it's for.");
    const rec = {
      id: uid(),
      box: Number(a.box),
      amount,
      note: a.note.trim(),
      date: today(),
    };
    const ok = await saveRow(
      { adjustments: [...(row?.adjustments || []), rec] },
      {
        action: "update",
        label: `adjustment Box ${rec.box} ${fmt(amount)} — ${rec.note}`,
      },
    );
    if (ok) setAdjForm(null);
  };

  // ── Annual accounting: payments on account (from HMRC's letter) ────────
  const saveInterim = async () => {
    const f = interimForm;
    const amount = Number(f.amount);
    if (!f.date || !(amount > 0))
      return toast.error("Enter the due date and amount.");
    const rec = {
      id: f.id || uid(),
      date: f.date,
      amount,
      paidAt: f.paidAt || "",
    };
    const list = row?.interimPayments || [];
    const next = f.id
      ? list.map((p) => (p.id === f.id ? rec : p))
      : [...list, rec];
    next.sort((a, b) => a.date.localeCompare(b.date));
    const ok = await saveRow(
      { interimPayments: next },
      {
        action: "update",
        label: `payment on account ${fmt(amount)} due ${fmtDay(rec.date)}${rec.paidAt ? `, paid ${fmtDay(rec.paidAt)}` : ""}`,
      },
    );
    if (ok) setInterimForm(null);
  };

  const removeInterim = async (p) => {
    const yes = await showConfirm({
      title: "Remove this payment on account?",
      message: `${fmt(p.amount)} due ${fmtDay(p.date)}`,
      type: "danger",
      confirmLabel: "Remove",
    });
    if (!yes) return;
    await saveRow(
      {
        interimPayments: (row?.interimPayments || []).filter(
          (x) => x.id !== p.id,
        ),
      },
      {
        action: "update",
        label: `payment on account removed — ${fmt(p.amount)}`,
      },
    );
  };

  const removeAdj = async (a) => {
    const yes = await showConfirm({
      title: "Remove this adjustment?",
      message: `Box ${a.box} · ${fmt(a.amount)} · ${a.label}`,
      type: "danger",
      confirmLabel: "Remove",
    });
    if (!yes) return;
    await saveRow(
      {
        adjustments: (row?.adjustments || []).filter((x) => x.id !== a.ref.id),
      },
      { action: "update", label: `adjustment removed — ${a.label}` },
    );
  };

  // ── Not VAT registered ──────────────────────────────────────────────────
  if (!vs.vatRegistered)
    return (
      <div className="flex flex-col h-full overflow-hidden">
        <PageHeader title="VAT" />
        <div className="page-body">
          <EmptyState
            icon="🧾"
            title="Not VAT registered"
            description="If the company registers for VAT, turn it on in Settings → Accounts and this page will work out every return."
            action={
              <Link to="/settings" className="btn-primary">
                Open Settings
              </Link>
            }
          />
        </div>
      </div>
    );

  // ── Figures for the page ────────────────────────────────────────────────
  const owed = v.finalOwed;
  const outside = v.status.key === "outside";
  const byReason = Object.keys(REASONS)
    .map((r) => ({
      reason: r,
      lines: v.excluded.filter((l) => l.reason === r),
    }))
    .filter((g) => g.lines.length);
  const salesBase =
    v.scheme === "flat"
      ? `${v.flatRate}% of ${fmt(sum(v.lines.out, "gross"))} takings (VAT included)`
      : v.scheme === "cash"
        ? `inside ${fmt(sum(v.lines.out, "gross"))} you were paid`
        : `on ${fmt(sum(v.lines.out, "gross"))} invoiced`;
  const costsWithVat = v.lines.in.filter((l) => l.vat > 0);
  const costsNoVat = v.lines.in.filter((l) => !(l.vat > 0));
  const adjTotal = v.adjustments.reduce(
    (s, a) =>
      s + (a.box === 1 || a.box === 2 ? a.amount : a.box === 4 ? -a.amount : 0),
    0,
  );
  const warnings = v.checks.filter((c) => c.level === "warn");

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="VAT"
        subtitle={VAT_SCHEMES[v.scheme] || ""}
        actions={
          <select
            className="input w-auto"
            value={period.key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="VAT period"
          >
            {periods.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        }
      />

      <div className="page-body space-y-4">
        {/* ── Headline ── */}
        <div className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {period.label}
            </span>
            <span className={STATUS_CHIP[v.status.key]}>{v.status.label}</span>
          </div>
          {outside ? (
            <p className="text-sm text-gray-600 dark:text-gray-300">
              This return was done before you started using the app for VAT. The
              figures below are what the app can see, for reference only.
            </p>
          ) : (
            <>
              <p className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">
                {owed > 0.004
                  ? `You owe HMRC ${fmt(owed)}`
                  : owed < -0.004
                    ? `HMRC owes you ${fmt(-owed)}`
                    : "Nothing to pay"}
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {v.status.key === "open"
                  ? `So far — the period ends ${fmtDay(period.end)}. `
                  : ""}
                Return and payment due {fmtDay(period.dueDate)}
                {v.status.key === "paid" && row?.paidAt
                  ? ` · paid ${fmt(row.paidAmount)} on ${fmtDay(row.paidAt)}`
                  : ""}
              </p>
              {v.status.key === "open" && owed > 0 && (
                <p className="text-sm text-blue-700 dark:text-blue-300 mt-2">
                  Put {fmt(owed)} aside now so it's ready on{" "}
                  {fmtDay(period.dueDate)}.
                </p>
              )}
              {v.filed && Math.abs(v.filed[5] - v.boxes[5]) > 0.004 && (
                <p className="text-sm text-amber-700 dark:text-amber-300 mt-2">
                  Your accountant filed {fmt(v.filed[5])}; the app worked out{" "}
                  {fmt(v.boxes[5])} — a difference of{" "}
                  {fmt(Math.abs(v.filed[5] - v.boxes[5]))}.
                </p>
              )}
            </>
          )}
          <p className="muted mt-3">{SCHEME_EXPLAIN[v.scheme]}</p>
        </div>

        {/* ── Annual accounting: payments on account ── */}
        {period.months.length === 12 && !outside && (
          <div className="card p-4 sm:p-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="section-title">Payments on account</h3>
              <button
                className="btn-secondary text-sm"
                onClick={() =>
                  setInterimForm({ date: "", amount: "", paidAt: "" })
                }
              >
                + Add
              </button>
            </div>
            <p className="muted">
              On annual accounting you pay HMRC in instalments during the year
              (amounts from HMRC&apos;s letter), then the balance with the
              return.
            </p>
            {(row?.interimPayments || []).length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                None added yet.
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {row.interimPayments.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <button
                      type="button"
                      className="min-w-0 text-left"
                      onClick={() =>
                        setInterimForm({ ...p, amount: String(p.amount) })
                      }
                    >
                      <p className="text-sm text-gray-900 dark:text-gray-100">
                        Due {fmtDay(p.date)}
                      </p>
                      <p
                        className={
                          p.paidAt
                            ? "text-xs text-green-700 dark:text-green-400"
                            : "text-xs text-amber-700 dark:text-amber-300"
                        }
                      >
                        {p.paidAt
                          ? `Paid ${fmtDay(p.paidAt)}`
                          : "Not paid yet — tap to mark paid"}
                      </p>
                    </button>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">
                        {fmt(p.amount)}
                      </span>
                      <button
                        className="btn-icon"
                        aria-label="Remove payment on account"
                        onClick={() => removeInterim(p)}
                      >
                        ✕
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {v.interim && (
              <div className="pt-2 border-t border-gray-100 dark:border-gray-700 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span>VAT for the year</span>
                  <span>{fmt(owed)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Paid on account so far</span>
                  <span>− {fmt(v.interim.paid)}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>
                    {owed - v.interim.paid >= 0
                      ? "Balance to pay with the return"
                      : "HMRC owes you back"}
                  </span>
                  <span>{fmt(Math.abs(owed - v.interim.paid))}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Where it comes from ── */}
        <div className="card p-4 sm:p-5 space-y-1">
          <h3 className="section-title mb-2">Where it comes from</h3>
          <SumRow
            label="VAT you collected"
            sub={salesBase}
            value={v.collected}
            onClick={() =>
              showLines(
                "VAT you collected",
                v.scheme === "cash"
                  ? "Each payment you received in the period, and the VAT inside it."
                  : v.scheme === "flat"
                    ? `${v.flatRate}% of each amount, VAT included.`
                    : "Each invoice and credit note dated in the period.",
                [{ title: "", lines: v.lines.out, flat: v.scheme === "flat" }],
              )
            }
          />
          <SumRow
            label="VAT you claim back"
            sub={`on ${costsWithVat.length} cost${costsWithVat.length === 1 ? "" : "s"} with a VAT receipt`}
            value={-v.claimed}
            onClick={() =>
              showLines(
                "VAT you claim back",
                v.scheme === "cash"
                  ? "Costs paid in the period that have VAT and a VAT receipt. Costs with no VAT (drivers, PAs, insurance) are listed too — they go in Box 7 only."
                  : "Costs dated in the period that have VAT and a VAT receipt. Costs with no VAT are listed too — they go in Box 7 only.",
                [
                  { title: "With VAT", lines: costsWithVat },
                  { title: "No VAT (Box 7 only)", lines: costsNoVat },
                ],
              )
            }
          />
          {v.corrections.length > 0 && (
            <SumRow
              label="Corrections to earlier returns"
              sub="changes made after they were filed"
              value={v.correctionTotal}
              onClick={() =>
                showLines(
                  "Corrections to earlier returns",
                  "Things changed in periods already filed. HMRC lets small corrections go on this return.",
                  [
                    {
                      title: "",
                      lines: v.corrections.map((c) => ({
                        ...c,
                        key: `${c.fromKey}|${c.key}`,
                        sub: `${c.fromLabel} · ${c.change} · ${c.side === "out" ? "VAT owed" : "VAT claimed"}`,
                        gross: null,
                        vat: c.side === "out" ? c.vat : -c.vat,
                      })),
                    },
                  ],
                )
              }
            />
          )}
          {v.adjustments.length > 0 && (
            <SumRow
              label="Adjustments"
              sub={`${v.adjustments.length} added by hand`}
              value={adjTotal}
              onClick={() =>
                document
                  .getElementById("vat-accountant")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            />
          )}
          <div className="flex items-center justify-between pt-3 mt-2 border-t border-gray-200 dark:border-gray-700">
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {v.owed >= 0 ? "VAT to pay" : "VAT back from HMRC"}
            </span>
            <span className="text-base font-bold text-gray-900 dark:text-gray-100">
              {fmt(Math.abs(v.owed))}
            </span>
          </div>
        </div>

        {/* ── Left out of this period ── */}
        {byReason.length > 0 && (
          <div className="card p-4 sm:p-5 space-y-1">
            <h3 className="section-title mb-2">Not in this period, and why</h3>
            {byReason.map((g) => (
              <SumRow
                key={g.reason}
                label={REASONS[g.reason].title}
                sub={`${g.lines.length} item${g.lines.length === 1 ? "" : "s"}${g.reason === "not_on_vat" || g.reason === "flat_rate" ? " (amount spent)" : " (VAT)"} · ${REASONS[g.reason].explain}`}
                value={sum(
                  g.lines,
                  g.reason === "not_on_vat" || g.reason === "flat_rate"
                    ? "gross"
                    : "vat",
                )}
                plain
                onClick={() =>
                  showLines(
                    REASONS[g.reason].title,
                    REASONS[g.reason].explain,
                    [{ title: "", lines: g.lines }],
                  )
                }
              />
            ))}
          </div>
        )}

        {/* ── Coming next ── */}
        {(v.coming.owed > 0 || v.coming.back > 0) && (
          <div className="card p-4 sm:p-5 space-y-1">
            <h3 className="section-title mb-2">Already on the way</h3>
            <SumRow
              label="VAT you'll owe when you're paid"
              sub="on invoices not paid yet"
              value={v.coming.owed}
              plain
              onClick={() =>
                showLines(
                  "VAT you'll owe when you're paid",
                  "Invoices sent but not paid yet. The VAT counts in the period the money arrives.",
                  [
                    {
                      title: "",
                      lines: v.coming.lines.filter((l) => l.side === "out"),
                    },
                  ],
                )
              }
            />
            {v.coming.back > 0 && (
              <SumRow
                label="VAT you'll claim when you pay"
                sub="costs not paid yet"
                value={v.coming.back}
                plain
                onClick={() =>
                  showLines(
                    "VAT you'll claim when you pay",
                    "Costs dated by the end of the period but paid after it.",
                    [
                      {
                        title: "",
                        lines: v.coming.lines.filter((l) => l.side === "in"),
                      },
                    ],
                  )
                }
              />
            )}
          </div>
        )}

        {/* ── Invoiced vs owed ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Stat
            label="VAT on invoices dated in the period"
            value={fmt(v.invoiced.vat)}
            onClick={() =>
              showLines(
                "VAT on invoices dated in the period",
                "Every invoice and credit note dated in the period, paid or not.",
                [{ title: "", lines: v.invoiced.lines }],
              )
            }
          />
          <Stat label="VAT owed on sales (Box 1)" value={fmt(v.boxes[1])} />
          <Stat
            label="Difference"
            value={fmt(v.invoiced.difference)}
            sub={
              v.scheme === "cash"
                ? "mostly VAT on invoices not paid yet"
                : v.scheme === "flat"
                  ? "flat rate is a % of takings, not the VAT charged"
                  : "corrections and adjustments"
            }
          />
        </div>

        {/* ── Month by month ── */}
        {v.months.length > 1 && (
          <div className="card overflow-hidden">
            <div className="card-section">
              <h3 className="section-title">Month by month</h3>
            </div>
            <table className="w-full">
              <thead>
                <tr className="thead-row">
                  <th className="th">Month</th>
                  <th className="th-r">Collected</th>
                  <th className="th-r">Claimed</th>
                  <th className="th-r">Owed</th>
                </tr>
              </thead>
              <tbody>
                {v.months.map((m) => (
                  <tr key={`${m.year}-${m.month}`} className="tr">
                    <td className="td">
                      {MONTHS_SHORT[m.month]} {m.year}
                    </td>
                    <td className="td-r">{fmt(m.collected)}</td>
                    <td className="td-r">{fmt(m.claimed)}</td>
                    <td className="td-r font-medium">{fmt(m.owed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── Before you file ── */}
        {!outside && (
          <div className="card p-4 sm:p-5">
            <h3 className="section-title mb-2">Before you file</h3>
            {v.checks.length === 0 ? (
              <p className="text-sm text-green-700 dark:text-green-400">
                ✓ Everything looks complete for this period.
              </p>
            ) : (
              <ul className="space-y-2">
                {v.checks.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={!c.lines?.length}
                      onClick={() =>
                        showLines(c.text, "", [{ title: "", lines: c.lines }])
                      }
                      className="w-full text-left flex items-start gap-2 text-sm disabled:cursor-default"
                    >
                      <span aria-hidden>
                        {c.level === "warn" ? "⚠️" : "ℹ️"}
                      </span>
                      <span
                        className={
                          c.level === "warn"
                            ? "text-amber-800 dark:text-amber-300"
                            : "text-gray-600 dark:text-gray-300"
                        }
                      >
                        {c.text}
                        {c.lines?.length ? (
                          <span className="text-blue-600 dark:text-blue-400">
                            {" "}
                            · see
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ── Your VAT over the last year ── */}
        <div className="card overflow-hidden">
          <div className="card-section">
            <h3 className="section-title">Your last four returns</h3>
          </div>
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {history.map((h) => (
              <li key={h.period.key}>
                <button
                  type="button"
                  onClick={() => setKey(h.period.key)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700/40 ${h.period.key === period.key ? "bg-blue-50/60 dark:bg-blue-900/20" : ""}`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                      {h.period.label}
                    </p>
                    <span className={STATUS_CHIP[h.status.key]}>
                      {h.status.label}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {h.status.key === "outside" ? "—" : fmt(h.owed)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* ── For your accountant ── */}
        {!outside && (
          <details id="vat-accountant" className="card overflow-hidden group">
            <summary className="card-section cursor-pointer list-none flex items-center justify-between">
              <span className="section-title">
                For your accountant: boxes, filing and payment
              </span>
              <span className="text-gray-400 group-open:rotate-180 transition">
                ▾
              </span>
            </summary>
            <div className="p-4 sm:p-5 space-y-4">
              {/* Boxes */}
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="thead-row">
                      <th className="th">Box</th>
                      <th className="th-r">
                        {v.filed ? "Filed" : "Worked out"}
                      </th>
                      {v.filed && <th className="th-r">App</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {BOXES.map(([b, label]) => (
                      <tr key={b} className="tr">
                        <td className="td">
                          <span className="font-semibold mr-2">{b}</span>
                          <span className="text-gray-600 dark:text-gray-300">
                            {label}
                          </span>
                        </td>
                        <td className="td-r font-medium">
                          {b >= 6
                            ? `£${(v.filed ? v.filed[b] : v.boxes[b]).toLocaleString("en-GB")}`
                            : fmt(v.filed ? v.filed[b] : v.boxes[b])}
                        </td>
                        {v.filed && (
                          <td className="td-r text-gray-500">
                            {b >= 6
                              ? `£${v.boxes[b].toLocaleString("en-GB")}`
                              : fmt(v.boxes[b])}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Adjustments */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="label">Adjustments</p>
                  {!locked && (
                    <button
                      className="btn-secondary text-sm"
                      onClick={() =>
                        setAdjForm({ box: 1, amount: "", note: "" })
                      }
                    >
                      + Add adjustment
                    </button>
                  )}
                </div>
                {v.adjustments.length === 0 ? (
                  <p className="muted">
                    None. Use these for anything the app doesn't record — a fuel
                    scale charge, other income, bad debt relief.
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                    {v.adjustments.map((a) => (
                      <li
                        key={a.key}
                        className="flex items-center justify-between gap-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm text-gray-900 dark:text-gray-100">
                            {a.label}
                          </p>
                          <p className="muted">Box {a.box}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">
                            {fmt(a.amount)}
                          </span>
                          {!locked && (
                            <button
                              className="btn-icon"
                              aria-label="Remove adjustment"
                              onClick={() => removeAdj(a)}
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Filing */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                <button
                  className="btn-secondary"
                  onClick={downloadPack}
                  disabled={!!packing}
                >
                  {packing
                    ? packing.total
                      ? `Preparing… ${packing.done}/${packing.total} receipts`
                      : "Preparing…"
                    : "Download pack (ZIP)"}
                </button>
                {!locked &&
                  v.status.key !== "open" &&
                  row?.status !== "pack_sent" && (
                    <button className="btn-secondary" onClick={markPackSent}>
                      Mark pack sent
                    </button>
                  )}
                {!locked && (
                  <button
                    className="btn-primary"
                    onClick={openFile}
                    disabled={v.status.key === "open"}
                    title={
                      v.status.key === "open"
                        ? "The period hasn't ended yet"
                        : ""
                    }
                  >
                    Mark as filed…
                  </button>
                )}
                {row?.status === "filed" && (
                  <button
                    className="btn-primary"
                    onClick={() =>
                      setPayForm({
                        paidAt: today(),
                        // annual accounting: the balance after payments on account
                        amount: String(
                          Math.max(0, owed - (v.interim?.paid || 0)),
                        ),
                      })
                    }
                  >
                    Mark as paid…
                  </button>
                )}
                {row?.status === "paid" && (
                  <button className="btn-secondary" onClick={undoPaid}>
                    Remove payment
                  </button>
                )}
                {locked && (
                  <button className="btn-danger" onClick={undoFile}>
                    Undo filing
                  </button>
                )}
              </div>
              {row?.packSentAt && (
                <p className="muted">Pack sent {fmtDay(row.packSentAt)}.</p>
              )}
              {locked && (
                <p className="muted">
                  Filed {fmtDay(row.filedAt)}
                  {row.hmrcReference
                    ? ` · HMRC reference ${row.hmrcReference}`
                    : ""}
                  . Figures are fixed; later changes carry into the next return.
                </p>
              )}
            </div>
          </details>
        )}

        {warnings.length > 0 && !outside && (
          <p className="muted text-center">
            {warnings.length} thing{warnings.length === 1 ? "" : "s"} to check
            before filing — see "Before you file".
          </p>
        )}
      </div>

      {/* ── Lines behind a figure ── */}
      {detail && (
        <Modal title={detail.title} onClose={() => setDetail(null)} size="lg">
          {detail.explain && <p className="muted mb-3">{detail.explain}</p>}
          {detail.groups.length === 0 ? (
            <p className="text-sm text-gray-500">Nothing here.</p>
          ) : (
            detail.groups.map((g, i) => (
              <div key={i} className="mb-4">
                {g.title && <p className="label mb-1">{g.title}</p>}
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                  {g.lines.map((l) => (
                    <LineRow key={l.key} l={l} flat={g.flat} />
                  ))}
                </ul>
                <div className="flex justify-between pt-2 mt-1 border-t border-gray-200 dark:border-gray-700 text-sm font-semibold">
                  <span>
                    {g.lines.length} item{g.lines.length === 1 ? "" : "s"}
                  </span>
                  <span>
                    VAT{" "}
                    {fmt(
                      g.lines.reduce(
                        (s, l) => s + (Number(g.flat ? l.flatVat : l.vat) || 0),
                        0,
                      ),
                    )}
                  </span>
                </div>
              </div>
            ))
          )}
        </Modal>
      )}

      {/* ── Payment on account (annual accounting) ── */}
      {interimForm && (
        <Modal
          title={
            interimForm.id ? "Payment on account" : "Add a payment on account"
          }
          onClose={() => setInterimForm(null)}
        >
          <div className="space-y-4">
            <FormGrid cols={2}>
              <FormField label="Due date">
                <input
                  className="input"
                  type="date"
                  value={interimForm.date}
                  onChange={(e) =>
                    setInterimForm((f) => ({ ...f, date: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Amount (£)">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={interimForm.amount}
                  onChange={(e) =>
                    setInterimForm((f) => ({ ...f, amount: e.target.value }))
                  }
                />
              </FormField>
            </FormGrid>
            <FormField label="Date paid" hint="Leave empty until it's paid.">
              <input
                className="input"
                type="date"
                value={interimForm.paidAt}
                onChange={(e) =>
                  setInterimForm((f) => ({ ...f, paidAt: e.target.value }))
                }
              />
            </FormField>
            <ModalFooter>
              <button
                className="btn-secondary"
                onClick={() => setInterimForm(null)}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={saveInterim}>
                Save
              </button>
            </ModalFooter>
          </div>
        </Modal>
      )}

      {/* ── Add adjustment ── */}
      {adjForm && (
        <Modal title="Add an adjustment" onClose={() => setAdjForm(null)}>
          <div className="space-y-4">
            <FormField label="Which box">
              <select
                className="input"
                value={adjForm.box}
                onChange={(e) =>
                  setAdjForm((f) => ({ ...f, box: e.target.value }))
                }
              >
                {ADJ_BOXES.map((b) => (
                  <option key={b.box} value={b.box}>
                    {b.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Amount (£)" hint="Use a minus for a reduction.">
              <input
                className="input"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={adjForm.amount}
                onChange={(e) =>
                  setAdjForm((f) => ({ ...f, amount: e.target.value }))
                }
              />
            </FormField>
            <FormField label="What it's for">
              <input
                className="input"
                value={adjForm.note}
                placeholder="e.g. Fuel scale charge, Ford Galaxy"
                onChange={(e) =>
                  setAdjForm((f) => ({ ...f, note: e.target.value }))
                }
              />
            </FormField>
            <ModalFooter>
              <button
                className="btn-secondary"
                onClick={() => setAdjForm(null)}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={saveAdj}>
                Add
              </button>
            </ModalFooter>
          </div>
        </Modal>
      )}

      {/* ── Mark as filed ── */}
      {fileForm && (
        <Modal
          title={`Mark ${period.label} as filed`}
          onClose={() => setFileForm(null)}
          size="lg"
        >
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Enter the figures your accountant actually submitted. They start
              as the app's figures — change any that are different.
            </p>
            <FormGrid cols={3}>
              {BOXES.map(([b, label]) => (
                <FormField key={b} label={`Box ${b}`} hint={label}>
                  <input
                    className="input"
                    type="number"
                    inputMode="decimal"
                    step={b >= 6 ? "1" : "0.01"}
                    value={fileForm.boxes[b]}
                    onChange={(e) =>
                      setFileForm((f) => ({
                        ...f,
                        boxes: { ...f.boxes, [b]: e.target.value },
                      }))
                    }
                  />
                </FormField>
              ))}
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Date filed">
                <input
                  className="input"
                  type="date"
                  value={fileForm.filedAt}
                  onChange={(e) =>
                    setFileForm((f) => ({ ...f, filedAt: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="HMRC reference (optional)">
                <input
                  className="input"
                  value={fileForm.hmrcReference}
                  onChange={(e) =>
                    setFileForm((f) => ({
                      ...f,
                      hmrcReference: e.target.value,
                    }))
                  }
                />
              </FormField>
            </FormGrid>
            <ModalFooter>
              <button
                className="btn-secondary"
                onClick={() => setFileForm(null)}
              >
                Cancel
              </button>
              <button
                className="btn-primary"
                onClick={saveFile}
                disabled={!fileForm.filedAt}
              >
                Mark as filed
              </button>
            </ModalFooter>
          </div>
        </Modal>
      )}

      {/* ── Mark as paid ── */}
      {payForm && (
        <Modal
          title={`Pay VAT for ${period.label}`}
          onClose={() => setPayForm(null)}
        >
          <div className="space-y-4">
            <FormGrid cols={2}>
              <FormField label="Date paid">
                <input
                  className="input"
                  type="date"
                  value={payForm.paidAt}
                  onChange={(e) =>
                    setPayForm((f) => ({ ...f, paidAt: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Amount (£)">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={payForm.amount}
                  onChange={(e) =>
                    setPayForm((f) => ({ ...f, amount: e.target.value }))
                  }
                />
              </FormField>
            </FormGrid>
            <ModalFooter>
              <button
                className="btn-secondary"
                onClick={() => setPayForm(null)}
              >
                Cancel
              </button>
              <button
                className="btn-primary"
                onClick={savePaid}
                disabled={!payForm.paidAt}
              >
                Save payment
              </button>
            </ModalFooter>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function sum(list, k) {
  return (
    Math.round(list.reduce((s, l) => s + (Number(l[k]) || 0), 0) * 100) / 100
  );
}

/** A tappable line: label and explanation on the left, amount on the right */
function SumRow({ label, sub, value, onClick, plain = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-start justify-between gap-3 py-2 text-left rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/40 -mx-2 px-2"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {label}
        </p>
        {sub && (
          <p className="text-xs text-gray-500 dark:text-gray-400">{sub}</p>
        )}
      </div>
      <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 whitespace-nowrap">
        {plain ? fmt(value) : value < 0 ? `− ${fmt(-value)}` : fmt(value)}
        <span className="text-blue-600 dark:text-blue-400 ml-1">›</span>
      </span>
    </button>
  );
}

function Stat({ label, value, sub, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className="card p-3 sm:p-4 text-left w-full"
    >
      <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
      <p className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-0.5">
        {value}
        {onClick && (
          <span className="text-blue-600 dark:text-blue-400 ml-1 text-sm">
            ›
          </span>
        )}
      </p>
      {sub && (
        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
          {sub}
        </p>
      )}
    </Tag>
  );
}

/** One invoice, payment or expense, with a link to its page */
function LineRow({ l, flat }) {
  const page = l.ref ? PAGE_FOR[l.ref.type] : null;
  const vat = flat ? l.flatVat : l.vat;
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-sm text-gray-900 dark:text-gray-100 truncate">
          {l.label}
          {l.kind === "expense" && l.hasReceiptFile === false && (
            <span className="ml-1 text-amber-600" title="No receipt file">
              ⚠︎
            </span>
          )}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {[l.date ? fmtDay(l.date) : "", l.sub].filter(Boolean).join(" · ")}
          {page && (
            <>
              {" · "}
              <Link to={page} className="text-blue-600 dark:text-blue-400">
                open
              </Link>
            </>
          )}
        </p>
      </div>
      <div className="text-right flex-shrink-0">
        {l.gross != null && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {fmt(l.gross)}
          </p>
        )}
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
          VAT {fmt(vat)}
        </p>
      </div>
    </li>
  );
}
