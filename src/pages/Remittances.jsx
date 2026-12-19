import { useState } from "react";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { ModalFooter } from "../components/Modal";
import EmptyState from "../components/EmptyState";
import DropZone from "../components/DropZone";
import RemittanceEditor from "../components/RemittanceEditor";
import { parseRemittancePDF } from "../lib/pdfParser";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import { uid, fmt, fmtD, clientLabelOf } from "../lib/utils";
import {
  applyRemittance,
  waitingLines,
  findSimilarRemittance,
} from "../lib/remittances";
import { remittancesPDFBlob, remittanceFileName } from "../lib/remittancePDF";

export default function Remittances() {
  const {
    remittances,
    setRemittances,
    invoices,
    setInvoices,
    billingRecipients,
    routes = [],
    settings = {},
  } = useApp();
  const clientLabel = clientLabelOf(billingRecipients);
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
      const r = await parseRemittancePDF(files[0], {
        // your invoice numbers, so a layout we don't know can still be read
        knownInvoices: invoices.map((i) => i.invoiceNumber),
      });
      if (r.items.length === 0) {
        // Can't read its lines — open it for entering by hand, with
        // whatever was read (payment number, date, total)
        setParseErr(
          "Couldn't find the invoice lines in this PDF — enter them below (tick the invoices it paid).",
        );
        setPreview({ ...r, source: "manual" });
      } else setPreview({ ...r, source: "pdf" });
    } catch (e) {
      setParseErr("Parse failed: " + e.message);
    }
    setParsing(false);
  };

  // Saved from the editor — checked (or entered) by you
  const confirmSave = async (checked) => {
    if (!preview) return;
    // Same payment number = the same remittance (a blank number never matches)
    let duplicate =
      checked.paymentNumber &&
      remittances.find((r) => r.paymentNumber === checked.paymentNumber);
    if (duplicate) {
      const confirmed = await showConfirm({
        title: `Payment #${checked.paymentNumber} already imported`,
        message:
          "This remittance has already been saved. Replace it with this one?",
        type: "warning",
        confirmLabel: "Replace it",
      });
      if (!confirmed) return;
    } else {
      // A different (or no) number but the same contents — saved twice would
      // count the money twice
      const similar = findSimilarRemittance(checked, remittances);
      if (similar) {
        const r = similar.rem;
        const replace = await showConfirm({
          title: "This looks like a remittance you've already saved",
          message: `${r.paymentNumber ? `#${r.paymentNumber}` : "No ref"}, paid ${fmtD(r.paymentDate)}, ${fmt(r.total)} — ${similar.why}. Replace it with this one?`,
          type: "warning",
          confirmLabel: "Replace it",
        });
        if (replace) duplicate = r;
        else {
          const separate = await showConfirm({
            title: "Save it as a separate payment?",
            message: `Only if ${clientLabel} really paid these invoices twice — the money would be counted again.`,
            type: "warning",
            confirmLabel: "Save as separate",
          });
          if (!separate) return;
        }
      }
    }
    const rem = {
      id: uid(),
      ...checked,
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
    setParseErr("");
    toast.success(
      `Remittance ${rem.paymentNumber ? `#${rem.paymentNumber} ` : ""}saved — ${rem.items.length} invoice${rem.items.length === 1 ? "" : "s"} reconciled.`,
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
      title: `Delete remittance${rem.paymentNumber ? ` #${rem.paymentNumber}` : ""}?`,
      message,
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    setRemittances(remittances.filter((r) => r.id !== id));
    if (affectedInvoices.length > 0)
      setInvoices(applyRemittance(invoices, rem, -1));
    toast.success("Remittance deleted.");
  };

  // The app's record of a remittance, as a PDF — e.g. for the accountant
  const downloadPDF = (rem) => {
    const blob = remittancesPDFBlob([rem], {
      invoices,
      routes,
      settings,
      client: clientLabel,
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = remittanceFileName(rem);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
            <div className="flex justify-end">
              <button
                className="btn-secondary text-sm"
                onClick={() => {
                  setParseErr("");
                  setPreview({ source: "manual", items: [] });
                }}
              >
                + Enter remittance by hand
              </button>
            </div>
            {parseErr && (
              <div className="alert-danger text-sm text-red-700 dark:text-red-400">
                {parseErr}
              </div>
            )}
          </>
        )}

        {/* {preview && (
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
                    const inv = liveInvoiceFor(invoices, it.invoiceNumber);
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
                              ✓ Route {cleanNum(inv.routeNumber)}
                              {(routeForNumber(routes, inv.routeNumber)?.name ||
                                inv.routeName) &&
                                ` — ${routeForNumber(routes, inv.routeNumber)?.name || inv.routeName}`}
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
        )} */}

        {preview && (
          <>
            {parseErr && <div className="alert-warn text-sm">{parseErr}</div>}
            <RemittanceEditor
              initial={preview}
              remittances={remittances}
              invoices={invoices}
              routes={routes}
              clientLabel={clientLabel}
              onCancel={() => {
                setPreview(null);
                setParseErr("");
              }}
              onSave={confirmSave}
            />
          </>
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
                      {r.paymentNumber ? `#${r.paymentNumber}` : "No ref"}
                    </p>
                    <p className="muted">
                      {fmtD(r.paymentDate)} · {r.items?.length} invoices
                    </p>
                    <WaitingNote rem={r} invoices={invoices} />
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
                      {r.paymentNumber ? `#${r.paymentNumber}` : "No ref"}
                    </td>
                    <td className="td text-xs text-gray-500 dark:text-gray-400">
                      {r.fileName}
                    </td>
                    <td className="td text-gray-600 dark:text-gray-400">
                      {r.items?.length} invoices
                      <WaitingNote rem={r} invoices={invoices} />
                    </td>
                    <td className="td text-gray-600 dark:text-gray-400">
                      {fmtD(r.paymentDate)}
                    </td>
                    <td className="td-r font-semibold text-green-700 dark:text-green-400">
                      {fmt(r.total)}
                    </td>
                    <td
                      className="td whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        className="btn-ghost text-blue-600 dark:text-blue-400"
                        title="Download the remittance record as a PDF"
                        onClick={() => downloadPDF(r)}
                      >
                        PDF
                      </button>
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
          title={`Remittance${detail.paymentNumber ? ` — Payment #${detail.paymentNumber}` : ""}`}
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
                  <td className="td font-mono">
                    #{it.invoiceNumber}
                    {waitingLines({ items: [it] }, invoices).length > 0 && (
                      <span className="block font-sans text-xs text-amber-700 dark:text-amber-400">
                        ⏳ Invoice not imported yet — paid when it is
                      </span>
                    )}
                  </td>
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
            <button className="btn-primary" onClick={() => downloadPDF(detail)}>
              ↓ Download PDF
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}

// "2 payments waiting for invoices: #1563, #1580" — lines for invoices not in
// the app yet; they're applied when those invoices are imported
function WaitingNote({ rem, invoices }) {
  const waiting = waitingLines(rem, invoices);
  if (!waiting.length) return null;
  return (
    <span className="block text-xs text-amber-700 dark:text-amber-400">
      ⏳ {waiting.length} payment{waiting.length === 1 ? "" : "s"} waiting for
      invoice{waiting.length === 1 ? "" : "s"}:{" "}
      {waiting.map((w) => `#${w.invoiceNumber}`).join(", ")}
    </span>
  );
}
