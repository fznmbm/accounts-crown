import { useState } from "react";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { ModalFooter } from "../components/Modal";
import EmptyState from "../components/EmptyState";
import DropZone from "../components/DropZone";
import { parseRemittancePDF } from "../lib/pdfParser";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import { uid, fmt, fmtD } from "../lib/utils";

// Normalize invoice numbers for matching — strips prefixes/suffixes.
// "INV-1407", "CC-1407", "2024-1407", "001407" all resolve to 1407.
// Extracts the last numeric sequence so "INV-2024-1407" → 1407 not 20241407.
const normalizeInvoiceNum = (n) => {
  const m = String(n).match(/(\d+)(?:\D*$)/);
  return m ? parseInt(m[1], 10) : NaN;
};

// Adds (sign 1) or takes off (sign -1) a remittance's lines from the invoices
// they pay. Every remittance adds to what's been received, so two part
// payments of £6,000 show £12,000 received (B-16).
const applyRemittance = (invoices, rem, sign) =>
  invoices.map((inv) => {
    const lines = (rem.items || []).filter(
      (it) =>
        normalizeInvoiceNum(it.invoiceNumber) ===
        normalizeInvoiceNum(inv.invoiceNumber),
    );
    if (!lines.length) return inv;
    const amount = lines.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const paid =
      Math.round(((Number(inv.paidAmount) || 0) + sign * amount) * 100) / 100;
    return {
      ...inv,
      paidAmount: Math.max(0, paid),
      status:
        paid <= 0.005
          ? "unpaid"
          : paid >= Number(inv.total) - 0.02
            ? "paid"
            : "partial",
      remittanceId:
        sign > 0
          ? rem.id
          : inv.remittanceId === rem.id
            ? null
            : inv.remittanceId,
    };
  });

export default function Remittances() {
  const {
    remittances,
    setRemittances,
    invoices,
    setInvoices,
    billingRecipients,
  } = useApp();
  const defaultRecipient =
    billingRecipients?.find((r) => r.isDefault) ||
    billingRecipients?.[0] ||
    null;
  const clientLabel =
    defaultRecipient?.shortName || defaultRecipient?.name || "Client";
  const [parsing, setParsing] = useState(false);
  const [parseErr, setParseErr] = useState("");
  const [preview, setPreview] = useState(null);
  const [detail, setDetail] = useState(null);
  const showConfirm = useConfirm();

  const handleFile = async (files) => {
    setParsing(true);
    setParseErr("");
    setPreview(null);
    try {
      const r = await parseRemittancePDF(files[0]);
      if (r.items.length === 0)
        setParseErr(
          `No invoice data found. Check this is a ${clientLabel} remittance advice PDF.`,
        );
      else setPreview(r);
    } catch (e) {
      setParseErr("Parse failed: " + e.message);
    }
    setParsing(false);
  };

  const confirmSave = async () => {
    if (!preview) return;
    const duplicate = remittances.find(
      (r) => r.paymentNumber === preview.paymentNumber,
    );
    if (duplicate) {
      const confirmed = await showConfirm({
        title: `Payment #${preview.paymentNumber} already imported`,
        message: "This remittance has already been imported. Import again?",
        type: "warning",
        confirmLabel: "Import again",
      });
      if (!confirmed) return;
    }
    const rem = {
      id: uid(),
      paymentNumber: preview.paymentNumber,
      total: preview.total,
      paymentDate: preview.paymentDate,
      items: preview.items,
      fileName: preview.fileName,
      createdAt: Date.now(),
    };
    // Importing the same payment again replaces it (never counted twice)
    const kept = duplicate
      ? remittances.filter((r) => r.id !== duplicate.id)
      : remittances;
    const base = duplicate
      ? applyRemittance(invoices, duplicate, -1)
      : invoices;
    setRemittances([...kept, rem]);
    setInvoices(applyRemittance(base, rem, 1));
    setPreview(null);
    toast.success(
      `Remittance #${rem.paymentNumber} saved — ${rem.items.length} invoices reconciled.`,
    );
  };

  const del = async (id) => {
    const rem = remittances.find((r) => r.id === id);
    if (!rem) return;
    const affectedInvoices = applyRemittance(invoices, rem, -1).filter(
      (inv, i) => inv !== invoices[i],
    );
    const message =
      affectedInvoices.length > 0
        ? `What it paid will be taken off ${affectedInvoices.length} invoice${affectedInvoices.length !== 1 ? "s" : ""}.`
        : "This remittance will be permanently removed.";
    const confirmed = await showConfirm({
      title: `Delete remittance #${rem.paymentNumber}?`,
      message,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    setRemittances(remittances.filter((r) => r.id !== id));
    if (affectedInvoices.length > 0)
      setInvoices(applyRemittance(invoices, rem, -1));
    toast.success(`Remittance #${rem.paymentNumber} deleted.`);
  };

  const sorted = [...remittances].sort((a, b) => b.createdAt - a.createdAt);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Remittances"
        subtitle={`Upload ${clientLabel} payment advice PDFs to auto-reconcile invoices`}
      />

      <div className="page-body">
        {!preview && (
          <>
            <DropZone
              multiple={false}
              onFiles={handleFile}
              label={
                parsing
                  ? "Parsing remittance PDF…"
                  : `Drop ${clientLabel} remittance advice PDF here`
              }
              sublabel="One remittance at a time"
            />
            {parseErr && (
              <div className="alert-danger text-sm text-red-700 dark:text-red-400">
                {parseErr}
              </div>
            )}
          </>
        )}

        {preview && (
          <div className="card overflow-hidden border-blue-200 dark:border-blue-800">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-5 py-3 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-100 dark:border-blue-800">
              <div>
                <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">
                  PDF parsed — Payment #{preview.paymentNumber}
                </p>
                <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                  {preview.items.length} invoices · {fmt(preview.total)} · due{" "}
                  {fmtD(preview.paymentDate)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  className="btn-secondary text-xs"
                  onClick={() => setPreview(null)}
                >
                  Cancel
                </button>
                <button className="btn-primary text-xs" onClick={confirmSave}>
                  ✓ Save &amp; reconcile invoices
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="thead-row">
                    <th className="th">Invoice #</th>
                    <th className="th-r">Amount</th>
                    <th className="th">Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {preview.items.map((it, i) => {
                    const inv = invoices.find(
                      (x) =>
                        normalizeInvoiceNum(x.invoiceNumber) ===
                        normalizeInvoiceNum(it.invoiceNumber),
                    );
                    return (
                      <tr
                        key={i}
                        className="hover:bg-gray-50 dark:hover:bg-gray-700/30"
                      >
                        <td className="td font-mono font-semibold">
                          #{it.invoiceNumber}
                        </td>
                        <td className="td-r font-medium">{fmt(it.amount)}</td>
                        <td className="td">
                          {inv ? (
                            <span className="chip-green">
                              ✓{" "}
                              {inv.routeName ||
                                `Route ${String(inv.routeNumber || "")
                                  .replace(/^route\s+/i, "")
                                  .trim()}`}
                            </span>
                          ) : (
                            <span className="chip-amber">
                              ⚠ no invoice on file
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="tfoot-row">
                    <td className="td font-semibold">Total</td>
                    <td className="td-r font-semibold text-green-700 dark:text-green-400">
                      {fmt(preview.total)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {sorted.length === 0 ? (
          <EmptyState
            icon="💳"
            title="No remittances yet"
            description={`Upload your first ${clientLabel} remittance advice PDF above.`}
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="card-section">
              <h3 className="section-title">
                All remittances ({remittances.length})
              </h3>
            </div>
            {/* Phones: one row per remittance — tap to see its invoices */}
            <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-700">
              {sorted.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer active:bg-gray-50 dark:active:bg-gray-800"
                  onClick={() => setDetail(r)}
                >
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                      #{r.paymentNumber}
                    </p>
                    <p className="muted">
                      {fmtD(r.paymentDate)} · {r.items?.length} invoices
                    </p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <span className="text-sm font-semibold text-green-700 dark:text-green-400">
                      {fmt(r.total)}
                    </span>
                    <button
                      className="btn-ghost text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                      onClick={(e) => {
                        e.stopPropagation();
                        del(r.id);
                      }}
                    >
                      Del
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Tablets and desktop: table */}
            <table className="hidden md:table min-w-full">
              <thead>
                <tr className="thead-row">
                  <th className="th">Payment #</th>
                  <th className="th">File</th>
                  <th className="th">Invoices</th>
                  <th className="th">Payment date</th>
                  <th className="th-r">Total</th>
                  <th className="th"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {sorted.map((r) => (
                  <tr
                    key={r.id}
                    className="tr cursor-pointer"
                    onClick={() => setDetail(r)}
                  >
                    <td className="td font-mono font-semibold text-gray-900 dark:text-gray-100">
                      #{r.paymentNumber}
                    </td>
                    <td className="td text-xs text-gray-500 dark:text-gray-400">
                      {r.fileName}
                    </td>
                    <td className="td text-gray-600 dark:text-gray-400">
                      {r.items?.length} invoices
                    </td>
                    <td className="td text-gray-600 dark:text-gray-400">
                      {fmtD(r.paymentDate)}
                    </td>
                    <td className="td-r font-semibold text-green-700 dark:text-green-400">
                      {fmt(r.total)}
                    </td>
                    <td className="td" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn-ghost text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                        onClick={() => del(r.id)}
                      >
                        Del
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detail && (
        <Modal
          title={`Remittance — Payment #${detail.paymentNumber}`}
          onClose={() => setDetail(null)}
        >
          <div className="grid grid-cols-2 gap-3 mb-5">
            <div className="metric">
              <p className="muted mb-1">Payment date</p>
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                {fmtD(detail.paymentDate)}
              </p>
            </div>
            <div className="metric">
              <p className="muted mb-1">Total paid</p>
              <p className="text-sm font-semibold text-green-700 dark:text-green-400">
                {fmt(detail.total)}
              </p>
            </div>
          </div>
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700">
                <th className="th">Invoice #</th>
                <th className="th-r">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {detail.items?.map((it, i) => (
                <tr key={i}>
                  <td className="td font-mono">#{it.invoiceNumber}</td>
                  <td className="td-r font-medium">{fmt(it.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="tfoot-row">
                <td className="td font-semibold">Total</td>
                <td className="td-r font-semibold text-green-700 dark:text-green-400">
                  {fmt(detail.total)}
                </td>
              </tr>
            </tfoot>
          </table>
          <ModalFooter>
            <button className="btn-secondary" onClick={() => setDetail(null)}>
              Close
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}
