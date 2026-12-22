import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import Modal, { FormField, FormGrid, ModalFooter } from "./Modal";
import {
  MONTHS,
  MONTHS_SHORT,
  fmt,
  fmtD,
  uid,
  cleanNum,
  clientLabelOf,
} from "../lib/utils";
import {
  getInvoiceGaps,
  HOLD_REASONS,
  holdReasonLabel,
} from "../lib/invoiceGaps";

// What each box looks like
const CELL = {
  paid: {
    label: "Paid",
    sym: "✓",
    cls: "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800",
  },
  unpaid: {
    label: "Invoiced, awaiting payment",
    sym: "£",
    cls: "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800",
  },
  missed: {
    label: "Worked but not invoiced",
    sym: "!",
    cls: "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 border-red-300 dark:border-red-800",
  },
  hold: {
    label: "On hold",
    sym: "⏸",
    cls: "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800",
  },
  no_register: {
    label: "No register — check attendance",
    sym: "?",
    cls: "bg-white dark:bg-gray-900 text-gray-400 dark:text-gray-500 border-dashed border-gray-300 dark:border-gray-600",
  },
  none: {
    label: "No work",
    sym: "·",
    cls: "bg-gray-50 dark:bg-gray-800/40 text-gray-300 dark:text-gray-600 border-transparent",
  },
};

const EMPTY_HOLD = {
  reason: "no_po",
  note: "",
  expectedDate: "",
  chaser: "",
};

export default function InvoiceGrid({
  onGenerate,
  onViewInvoice,
  focusRouteId = null, // show just this route (opened from Routes)
  onClearFocus,
}) {
  const {
    routes,
    invoices,
    attendance,
    invoiceHolds,
    setInvoiceHolds,
    poHistory,
    billingRecipients,
  } = useApp();
  const client = clientLabelOf(billingRecipients);
  const { user, effectiveUserId } = useAuth();
  const [onlyAction, setOnlyAction] = useState(
    () => localStorage.getItem("gaps_only_action") === "1",
  );
  const [cell, setCell] = useState(null); // { route, ...cell }
  const [holdForm, setHoldForm] = useState(null); // form while editing a hold
  const [team, setTeam] = useState([]);

  const gaps = useMemo(
    () => getInvoiceGaps({ routes, invoices, attendance, invoiceHolds }),
    [routes, invoices, attendance, invoiceHolds],
  );

  // Team list for "who's chasing" — you plus your team members
  useEffect(() => {
    if (!holdForm || team.length) return;
    supabase
      .from("workspace_members")
      .select("member_email")
      .eq("owner_user_id", effectiveUserId)
      .then(({ data }) => {
        const emails = [
          user?.email,
          ...(data || []).map((m) => m.member_email),
        ].filter(Boolean);
        setTeam([...new Set(emails)]);
      });
  }, [holdForm, team.length, effectiveUserId, user?.email]);

  const focusRow = focusRouteId
    ? gaps.rows.find((r) => r.route.id === focusRouteId)
    : null;
  const rows = focusRouteId
    ? focusRow
      ? [focusRow]
      : []
    : onlyAction
      ? gaps.rows.filter((r) =>
          r.cells.some((c) =>
            ["missed", "hold", "no_register"].includes(c.status),
          ),
        )
      : gaps.rows;

  const label = (c) => `${MONTHS[c.month]} ${c.year}`;

  const openCell = (route, c) => {
    setCell({ route, ...c });
    setHoldForm(null);
  };

  const startHold = () => {
    const h = cell.hold;
    setHoldForm(
      h
        ? {
            reason: h.reason,
            note: h.note,
            expectedDate: h.expectedDate,
            chaser: h.chaser,
            dayRate: h.dayRate ?? cell.route.dailyRate ?? "",
            paDayRate: h.paDayRate ?? cell.route.paDailyRate ?? "",
          }
        : {
            ...EMPTY_HOLD,
            chaser: user?.email || "",
            // The rate in force now — held months are invoiced at this
            // unless it's changed here or in the generator
            dayRate: cell.route.dailyRate ?? "",
            paDayRate: cell.route.primaryPAId
              ? (cell.route.paDailyRate ?? "")
              : "",
          },
    );
  };

  const saveHold = async () => {
    const { route, month, year } = cell;
    // One record per route per month — reuse it if one exists (even released)
    const existing = invoiceHolds.find(
      (h) => h.routeId === route.id && h.month === month && h.year === year,
    );
    const rec = {
      ...(existing || { id: uid(), createdAt: Date.now() }),
      routeId: route.id,
      routeNumber: route.number,
      routeName: route.name,
      month,
      year,
      ...holdForm,
      status: "on_hold",
      releasedAt: null,
      invoiceId: null,
    };
    const next = existing
      ? invoiceHolds.map((h) => (h.id === existing.id ? rec : h))
      : [...invoiceHolds, rec];
    const where = `Route ${cleanNum(route.number)} · ${label(cell)}`;
    const ok = await setInvoiceHolds(next, {
      action: existing?.status === "on_hold" ? "update" : "create",
      id: rec.id,
      label:
        existing?.status === "on_hold"
          ? `${where} hold updated`
          : `${where} put on hold`,
      changes: {
        Reason: holdReasonLabel(rec.reason, client),
        ...(rec.chaser && { Chasing: rec.chaser }),
        ...(rec.expectedDate && { "Expected by": rec.expectedDate }),
        ...(rec.dayRate !== "" &&
          rec.dayRate != null && { Rate: `£${rec.dayRate}/day` }),
      },
    });
    if (ok === false) return;
    toast.success(
      `Route ${cleanNum(route.number)} · ${label(cell)} put on hold.`,
    );
    setCell(null);
    setHoldForm(null);
  };

  const releaseHold = async () => {
    const h = cell.hold;
    const ok = await setInvoiceHolds(
      invoiceHolds.map((x) =>
        x.id === h.id
          ? { ...x, status: "released", releasedAt: Date.now() }
          : x,
      ),
      {
        action: "update",
        id: h.id,
        label: `Route ${cleanNum(cell.route.number)} · ${label(cell)} hold removed`,
      },
    );
    if (ok === false) return;
    toast.success("Hold removed — it now shows as not invoiced.");
    setCell(null);
  };

  const { summary } = gaps;

  return (
    <div className="space-y-4">
      {/* Opened from Routes after a new PO: just this route */}
      {focusRouteId && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-3 py-2.5 text-sm">
          <span className="text-blue-800 dark:text-blue-300">
            {focusRow ? (
              <>
                Showing <b>Route {cleanNum(focusRow.route.number)}</b> only. Tap
                each ⏸ month to invoice it.
              </>
            ) : (
              "That route isn't in the last 12 months."
            )}
          </span>
          <button
            type="button"
            className="btn-ghost text-xs self-start sm:self-auto"
            onClick={onClearFocus}
          >
            Show all routes
          </button>
        </div>
      )}

      {/* Summary */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="text-gray-600 dark:text-gray-300">
          Not invoiced:{" "}
          <b className="text-red-600 dark:text-red-400">{summary.missed}</b>
          {summary.missed > 0 && (
            <span className="text-gray-500 dark:text-gray-400">
              {" "}
              (about {fmt(summary.missedValue)} + VAT)
            </span>
          )}
        </span>
        <span className="text-gray-600 dark:text-gray-300">
          On hold:{" "}
          <b className="text-purple-600 dark:text-purple-400">
            {summary.onHold}
          </b>
          {summary.holdsOver30 > 0 && (
            <span className="text-red-600 dark:text-red-400">
              {" "}
              ({summary.holdsOver30} over 30 days)
            </span>
          )}
        </span>
        <span className="text-gray-600 dark:text-gray-300">
          No register: <b>{summary.noRegister}</b>
        </span>
        <label className="flex items-center gap-2 sm:ml-auto text-gray-600 dark:text-gray-300 cursor-pointer">
          <input
            type="checkbox"
            className="w-4 h-4 rounded"
            checked={onlyAction}
            onChange={(e) => {
              setOnlyAction(e.target.checked);
              localStorage.setItem(
                "gaps_only_action",
                e.target.checked ? "1" : "0",
              );
            }}
          />
          Only routes needing action
        </label>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        {["paid", "unpaid", "missed", "hold", "no_register", "none"].map(
          (s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span
                className={`w-5 h-5 rounded border flex items-center justify-center text-[11px] font-bold ${CELL[s].cls}`}
              >
                {CELL[s].sym}
              </span>
              {CELL[s].label}
            </span>
          ),
        )}
      </div>

      {/* Grid — route column stays put while the months scroll sideways */}
      {rows.length === 0 ? (
        <div className="card p-8 text-center text-sm text-gray-500 dark:text-gray-400">
          {onlyAction
            ? "✓ Nothing needs action in the last 12 months."
            : "No routes yet."}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="min-w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-gray-50 dark:bg-gray-800 th border-b border-gray-200 dark:border-gray-700">
                  Route
                </th>
                {gaps.months.map((m) => (
                  <th
                    key={`${m.year}-${m.month}`}
                    className="bg-gray-50 dark:bg-gray-800 px-1 py-2 text-center text-[11px] font-semibold text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700 whitespace-nowrap"
                  >
                    {MONTHS_SHORT[m.month]}
                    <div className="font-normal text-[10px]">
                      {String(m.year).slice(2)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ route, cells }) => (
                <tr key={route.id}>
                  <td className="sticky left-0 z-10 bg-white dark:bg-gray-900 px-3 py-1.5 border-b border-gray-100 dark:border-gray-800 whitespace-nowrap">
                    <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {cleanNum(route.number)}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 max-w-[8rem] sm:max-w-[12rem] truncate">
                      {route.name}
                    </p>
                  </td>
                  {cells.map((c) => (
                    <td
                      key={`${c.year}-${c.month}`}
                      className="px-0.5 py-1 border-b border-gray-100 dark:border-gray-800 text-center"
                    >
                      <button
                        type="button"
                        onClick={() => openCell(route, c)}
                        title={`${label(c)} — ${CELL[c.status].label}`}
                        aria-label={`Route ${cleanNum(route.number)}, ${label(c)}: ${CELL[c.status].label}`}
                        className={`w-9 h-9 rounded-lg border text-sm font-bold transition-opacity hover:opacity-75 ${CELL[c.status].cls}`}
                      >
                        {CELL[c.status].sym}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Box details + actions */}
      {cell && (
        <Modal
          title={`Route ${cleanNum(cell.route.number)} · ${label(cell)}`}
          onClose={() => {
            setCell(null);
            setHoldForm(null);
          }}
          size="sm"
        >
          {!holdForm ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <span
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center text-sm font-bold ${CELL[cell.status].cls}`}
                >
                  {CELL[cell.status].sym}
                </span>
                <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  {CELL[cell.status].label}
                </span>
              </div>
              <div className="text-sm text-gray-600 dark:text-gray-300 space-y-1">
                <p>{cell.route.name}</p>
                <p>
                  Days run (attendance): <b>{cell.days || 0}</b>
                  {cell.days > 0 && !cell.invoice && (
                    <> · about {fmt(cell.estValue)} + VAT</>
                  )}
                </p>
                {cell.invoice && (
                  <p>
                    Invoice #{cell.invoice.invoiceNumber} ·{" "}
                    {fmt(cell.invoice.total)}
                    {cell.invoice.paidAmount > 0 &&
                      ` · received ${fmt(cell.invoice.paidAmount)}`}
                    {cell.invoice.sharedWith && (
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        On the same invoice as Route{" "}
                        {cleanNum(cell.invoice.sharedWith)} — the total is for
                        both.
                      </span>
                    )}
                    {cell.invoice.coveredFrom && (
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        These days are on the{" "}
                        {MONTHS[cell.invoice.coveredFrom.month]}{" "}
                        {cell.invoice.coveredFrom.year} invoice.
                      </span>
                    )}
                  </p>
                )}
                {cell.status === "no_register" && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    No attendance recorded for this month. If the route ran,
                    fill in the register first so the days are right.
                  </p>
                )}
              </div>

              {cell.hold && (
                <div className="rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 p-3 text-sm space-y-1">
                  <p className="font-medium text-purple-800 dark:text-purple-300">
                    {holdReasonLabel(cell.hold.reason, client)}
                  </p>
                  {(() => {
                    // Waiting on a PO, and one has been added since?
                    if (!["no_po", "po_expired"].includes(cell.hold.reason))
                      return null;
                    const newPO = (poHistory || []).find(
                      (p) =>
                        p.routeId === cell.route.id &&
                        !p.endDate &&
                        (p.createdAt || 0) > (cell.hold.createdAt || 0),
                    );
                    const po =
                      newPO?.poNumber ||
                      (cell.hold.reason === "no_po" && cell.route.poNumber);
                    return po ? (
                      <p className="font-medium text-green-700 dark:text-green-400">
                        ✓ PO {po} is now on the route — ready to invoice.
                      </p>
                    ) : null;
                  })()}
                  {cell.hold.note && (
                    <p className="text-gray-700 dark:text-gray-300">
                      {cell.hold.note}
                    </p>
                  )}
                  {cell.hold.dayRate != null && (
                    <p className="text-gray-700 dark:text-gray-300">
                      Rate held at {fmt(cell.hold.dayRate)}/day
                      {cell.route.primaryPAId &&
                        cell.hold.paDayRate != null &&
                        ` + PA ${fmt(cell.hold.paDayRate)}/day`}
                    </p>
                  )}
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {cell.hold.chaser && <>Chasing: {cell.hold.chaser} · </>}
                    {cell.hold.expectedDate && (
                      <>Expected {fmtD(cell.hold.expectedDate)} · </>
                    )}
                    On hold since{" "}
                    {new Date(cell.hold.createdAt).toLocaleDateString("en-GB")}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                This month won't count as missed while it's on hold. Release it
                when you can invoice.
              </p>
              <FormField label="Reason">
                <select
                  className="input"
                  value={holdForm.reason}
                  onChange={(e) =>
                    setHoldForm((f) => ({ ...f, reason: e.target.value }))
                  }
                >
                  {Object.keys(HOLD_REASONS).map((v) => (
                    <option key={v} value={v}>
                      {holdReasonLabel(v, client)}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormGrid cols={2}>
                <FormField label="Expected to invoice by">
                  <input
                    className="input"
                    type="date"
                    value={holdForm.expectedDate}
                    onChange={(e) =>
                      setHoldForm((f) => ({
                        ...f,
                        expectedDate: e.target.value,
                      }))
                    }
                  />
                </FormField>
                <FormField label="Who's chasing">
                  <input
                    className="input"
                    list="hold-chasers"
                    value={holdForm.chaser}
                    onChange={(e) =>
                      setHoldForm((f) => ({ ...f, chaser: e.target.value }))
                    }
                    placeholder="Pick or type a name"
                  />
                  <datalist id="hold-chasers">
                    {team.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </FormField>
              </FormGrid>
              <FormGrid cols={2}>
                <FormField
                  label="Contract rate (£/day)"
                  hint="Rate to invoice this month at"
                >
                  <input
                    className="input"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={holdForm.dayRate}
                    onChange={(e) =>
                      setHoldForm((f) => ({ ...f, dayRate: e.target.value }))
                    }
                  />
                </FormField>
                {cell.route.primaryPAId && (
                  <FormField label="PA rate (£/day)">
                    <input
                      className="input"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={holdForm.paDayRate}
                      onChange={(e) =>
                        setHoldForm((f) => ({
                          ...f,
                          paDayRate: e.target.value,
                        }))
                      }
                    />
                  </FormField>
                )}
              </FormGrid>
              <FormField label="Note">
                <textarea
                  className="input"
                  rows={3}
                  value={holdForm.note}
                  onChange={(e) =>
                    setHoldForm((f) => ({ ...f, note: e.target.value }))
                  }
                  placeholder="e.g. PO requested from the transport team 2 Dec"
                />
              </FormField>
            </div>
          )}

          <ModalFooter>
            {holdForm ? (
              <>
                <button
                  className="btn-secondary"
                  onClick={() => setHoldForm(null)}
                >
                  Back
                </button>
                <button className="btn-primary" onClick={saveHold}>
                  {cell.hold ? "Save hold" : "Put on hold"}
                </button>
              </>
            ) : (
              <>
                {cell.invoice && (
                  <button
                    className="btn-secondary"
                    onClick={() => {
                      setCell(null);
                      onViewInvoice?.(cell.invoice);
                    }}
                  >
                    View invoice
                  </button>
                )}
                {cell.hold && (
                  <>
                    <button className="btn-secondary" onClick={releaseHold}>
                      Remove hold
                    </button>
                    <button className="btn-secondary" onClick={startHold}>
                      Edit hold
                    </button>
                  </>
                )}
                {!cell.invoice && !cell.hold && (
                  <button className="btn-secondary" onClick={startHold}>
                    ⏸ Put on hold
                  </button>
                )}
                {!cell.invoice && (cell.days > 0 || cell.hold) && (
                  <button
                    className="btn-primary"
                    onClick={() => {
                      const c = cell;
                      setCell(null);
                      onGenerate?.(c.route, c.month, c.year);
                    }}
                  >
                    Generate invoice
                  </button>
                )}
              </>
            )}
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
