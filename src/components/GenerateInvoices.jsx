import { useMemo, useState } from "react";
import JSZip from "jszip";
import { toast } from "sonner";
import { useApp } from "../context/AppContext";
import { useConfirm } from "../context/ConfirmContext";
import {
  MONTHS,
  cleanNum,
  currentMonth,
  currentYear,
  fmt,
  invoiceKey,
  uid,
  vatRateOf,
} from "../lib/utils";
import {
  extraBands,
  handBands,
  monthPlan,
  priceInvoice,
  withCoverDays,
} from "../lib/invoiceBuild";
import { nextMonthOf, withCovers } from "../lib/invoiceCheck";
import { holdReasonLabel } from "../lib/invoiceGaps";
import { generateInvoicePDFBlob } from "../lib/invoicePDFBlob";
import { withWaitingPayments } from "../lib/remittances";
import { makeLink } from "../lib/notes";
import { schoolOf } from "../lib/invoiceSchools";
import Modal, { FormField, FormGrid, ModalFooter } from "./Modal";
import MonthPicker from "./MonthPicker";
import NotesBanner from "./NotesBanner";

const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const dayMonth = (d) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
const numOr = (v, other) => (v === "" || v == null ? other : Number(v) || 0);
const safeName = (s) => s.replace(/[\\/:*?"<>|]/g, "-").trim();

/** Early in a month, it's last month that needs invoicing */
const usualMonth = () =>
  new Date().getDate() > 10
    ? { month: currentMonth(), year: currentYear() }
    : {
        month: (currentMonth() + 11) % 12,
        year: currentYear() - (currentMonth() === 0 ? 1 : 0),
      };

/**
 * Invoices for a month from attendance: what's ready, what's already in the
 * system and whether it matches, what's on hold.
 * start: { routeId, month, year } = one route only (from Not invoiced).
 */
export default function GenerateInvoices({ start, onClose, onViewInvoice }) {
  const {
    invoices,
    setInvoices,
    routes,
    attendance,
    holidays = [],
    invoiceHolds = [],
    setInvoiceHolds,
    billingRecipients = [],
    setBillingRecipients,
    remittances = [],
    settings,
  } = useApp();
  const showConfirm = useConfirm();
  const first = start || usualMonth();
  const [month, setMonth] = useState(first.month);
  const [year, setYear] = useState(first.year);
  const [onlyId, setOnlyId] = useState(start?.routeId || null);
  const [date, setDate] = useState(() =>
    new Date().toLocaleDateString("en-CA"),
  );
  const [startNum, setStartNum] = useState(null); // null = the next free one
  const [edits, setEdits] = useState({}); // { routeId: what was changed }
  const [open, setOpen] = useState(onlyId);
  const [showMatches, setShowMatches] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bySchool, setBySchool] = useState(
    () => localStorage.getItem("gen_by_school") !== "no",
  );

  const clients = billingRecipients.filter((r) => r.active);
  const mainClient = clients.find((r) => r.isDefault) || clients[0] || null;
  const vatRate = vatRateOf(settings);
  const nx = nextMonthOf(month, year);

  const plan = useMemo(
    () =>
      monthPlan({
        routes,
        invoices,
        invoiceHolds,
        attendance,
        holidays,
        month,
        year,
      }),
    [routes, invoices, invoiceHolds, attendance, holidays, month, year],
  );
  const edit = (id, more) =>
    setEdits((p) => ({ ...p, [id]: { ...(p[id] || {}), ...more } }));

  // A route with anything typed over the worked-out figures
  const build = (row) => {
    const e = edits[row.route.id] || {};
    // A month on hold uses the rate saved with the hold
    const route = {
      ...row.route,
      dailyRate: numOr(e.rate, row.hold?.dayRate ?? row.route.dailyRate),
      paDailyRate: numOr(
        e.paRate,
        row.hold?.paDayRate ?? row.route.paDailyRate,
      ),
    };
    const typed = Object.fromEntries(
      Object.entries({ ...row.days, ...(e.days || {}) }).map(([k, v]) => [
        k,
        Number(v) || 0,
      ]),
    );
    const cover = e.cover ? row.coverDays : 0;
    const note = [
      e.note?.trim(),
      cover ? `including 1 to ${dayMonth(route.lastRunDay)}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const inv = priceInvoice({
      route,
      days: withCoverDays(route, typed, cover),
      note,
      month,
      year,
      vatRate,
    });
    const client =
      clients.find((c) => c.id === (e.clientId || route.clientId)) ||
      mainClient;
    // Extras on top aren't in the register, so nothing can work them out
    const noExtra = extraBands(route).filter(
      (b) => (e.days?.[b.id] ?? "") === "",
    );
    return {
      ...row,
      route,
      inv,
      client,
      cover,
      warnings: [
        ...row.warnings.filter(
          (w) =>
            !handBands(route).some(
              (b) =>
                Number(typed[b.id]) > 0 && w.startsWith(`"${b.description}`),
            ),
        ),
        ...noExtra.map(
          (b) =>
            `Extra charge "${b.description || "Extra"}": type its days, or 0 if there were none`,
        ),
        ...(e.days && inv.daysWorked - cover !== row.run
          ? [
              `Invoice has ${inv.daysWorked - cover} days, attendance has ${row.run}`,
            ]
          : []),
      ],
      on: (e.on ?? true) && inv.netTotal > 0,
    };
  };

  const only = onlyId
    ? [...plan.ready, ...plan.noDays, ...plan.held].filter(
        (x) => x.route.id === onlyId,
      )
    : null;
  const onlyRoute = onlyId ? routes.find((r) => r.id === onlyId) : null;
  const ready = (only || plan.ready).map(build);
  const noDays = only ? [] : plan.noDays.map(build);
  const chosen = [...ready, ...noDays].filter((x) => x.on);
  const checks = onlyRoute
    ? plan.checks.filter((c) => c.routes.some((r) => r.id === onlyId))
    : plan.checks;
  const good = checks.filter((c) => ["match", "accepted"].includes(c.status));
  const bad = checks.filter((c) => !good.includes(c));
  const early = onlyId
    ? plan.early.filter((x) => x.route.id === onlyId)
    : plan.early;

  // One numbering sequence for the company; a client's number in Settings is
  // the lowest it can start from
  const used = new Set(invoices.map((x) => invoiceKey(x.invoiceNumber)));
  const highest = Math.max(
    Number((onlyId ? ready[0]?.client : mainClient)?.lastInvoiceNumber) || 0,
    ...invoices
      .map((x) => parseInt(x.invoiceNumber))
      .filter((n) => Number.isFinite(n)),
  );
  const firstNum = startNum ?? (highest > 0 ? String(highest + 1) : "");
  const numbers = [];
  for (let n = parseInt(firstNum); n > 0 && numbers.length < chosen.length; n++)
    if (!used.has(invoiceKey(String(n)))) numbers.push(String(n));
  const total = chosen.reduce((s, x) => s + x.inv.total, 0);

  const changeMonth = (m, y) => {
    setMonth(m);
    setYear(y);
    setEdits({});
    setShowMatches(false);
  };

  const generate = async () => {
    if (busy) return;
    if (!chosen.length) return toast.error("No invoices are ticked.");
    if (!date) return toast.error("Choose the invoice date.");
    if (numbers.length !== chosen.length)
      return toast.error("Enter the first invoice number.");
    const toCheck = chosen.filter((x) => x.warnings.length);
    if (toCheck.length) {
      const ok = await showConfirm({
        title: `${count(toCheck.length, "route")} to check first`,
        message: `${toCheck
          .slice(0, 6)
          .map((x) => `Route ${cleanNum(x.route.number)}: ${x.warnings[0]}`)
          .join(
            ". ",
          )}${toCheck.length > 6 ? `. And ${toCheck.length - 6} more` : ""}. Generate anyway?`,
        type: "warning",
        confirmLabel: "Generate anyway",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const made = chosen.map((x, i) => {
        const note = edits[x.route.id]?.note?.trim() || "";
        return {
          id: uid(),
          invoiceNumber: numbers[i],
          poNumber: x.route.poNumber || "",
          invoiceDate: date,
          month,
          year,
          routeNumber: x.route.number,
          routeName: x.route.name,
          ...x.inv,
          status: "unpaid",
          paidAmount: 0,
          fileName: "",
          notes: x.cover ? withCovers(note, nx) : note,
          isRevised: false,
          revisedBy: null,
          revisionNote: "",
          originalInvoiceId: null,
          remittanceId: null,
          clientId: x.client?.id || null,
          createdAt: Date.now(),
        };
      });
      const title = `Invoices-${MONTHS[month]}-${year}`;
      const zip = new JSZip();
      made.forEach((inv, i) => {
        const x = chosen[i];
        const school = safeName(schoolOf(inv, routes));
        zip.file(
          `${title}/${bySchool && !onlyId ? `${school}/` : ""}INV-${inv.invoiceNumber}-R${safeName(cleanNum(inv.routeNumber))}-${year}-${String(month + 1).padStart(2, "0")}.pdf`,
          generateInvoicePDFBlob({ inv, settings, recipient: x.client }),
        );
      });
      const blob = await zip.generateAsync({ type: "blob" });

      // Saved first: no PDF can go out without its invoice in the system.
      // Payments that arrived before the invoice count now
      const saved = await setInvoices([
        ...invoices,
        ...withWaitingPayments(made, invoices, remittances).invoices,
      ]);
      if (!saved) return; // message shown; nothing was downloaded
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${title}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);

      const released = invoiceHolds.filter((h) =>
        chosen.some((x) => x.hold?.id === h.id),
      );
      if (released.length)
        await setInvoiceHolds(
          invoiceHolds.map((h) =>
            released.includes(h)
              ? {
                  ...h,
                  status: "released",
                  releasedAt: Date.now(),
                  invoiceId:
                    made[chosen.findIndex((x) => x.hold?.id === h.id)].id,
                }
              : h,
          ),
          {
            action: "update",
            id: released[0].id,
            label: `Hold released, invoiced: ${released.map((h) => `Route ${cleanNum(h.routeNumber)}`).join(", ")} ${MONTHS[month]} ${year}`,
          },
        );
      const last = {};
      made.forEach((inv) => {
        if (inv.clientId)
          last[inv.clientId] = Math.max(
            last[inv.clientId] || 0,
            parseInt(inv.invoiceNumber),
          );
      });
      if (Object.keys(last).length)
        await setBillingRecipients(
          billingRecipients.map((r) =>
            last[r.id]
              ? {
                  ...r,
                  lastInvoiceNumber: Math.max(
                    Number(r.lastInvoiceNumber) || 0,
                    last[r.id],
                  ),
                }
              : r,
          ),
        );
      toast.success(`${count(made.length, "invoice")} saved. ZIP downloading.`);
      onClose();
    } catch (e) {
      console.error(e);
      toast.error("The invoices couldn't be made. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const routeProps = (x) => ({
    x,
    e: edits[x.route.id] || {},
    edit: (more) => edit(x.route.id, more),
    open: open === x.route.id,
    onOpen: () => setOpen(open === x.route.id ? null : x.route.id),
    clients,
    nx,
    single: !!onlyId,
  });

  return (
    <Modal
      title={
        onlyRoute
          ? `Generate invoice, route ${cleanNum(onlyRoute.number)}`
          : "Generate invoices"
      }
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-5">
        <FormGrid cols={3}>
          <FormField label="Month">
            <MonthPicker month={month} year={year} onChange={changeMonth} />
          </FormField>
          <FormField label="Invoice date">
            <input
              className="input"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </FormField>
          <FormField label="First invoice number">
            <input
              className="input font-mono"
              inputMode="numeric"
              value={firstNum}
              onChange={(e) => setStartNum(e.target.value)}
              placeholder="1433"
            />
          </FormField>
        </FormGrid>

        {onlyId && (
          <button
            type="button"
            className="btn-ghost -ml-2"
            onClick={() => {
              setOnlyId(null);
              setOpen(null);
            }}
          >
            ‹ Show all routes
          </button>
        )}

        <NotesBanner
          month={month}
          year={year}
          items={[...ready, ...noDays].map((x) => ({
            type: "route",
            id: x.route.id,
          }))}
          categories={["invoicing", "route"]}
          addLink={onlyRoute ? makeLink("route", onlyRoute) : null}
        />

        {checks.length > 0 && (
          <Section
            title={`Already invoiced (${checks.length})`}
            text={
              bad.length
                ? `${good.length} match attendance. ${bad.length} to look at.`
                : "All match attendance."
            }
          >
            {bad.map((c) => (
              <Check key={c.key} c={c} onViewInvoice={onViewInvoice} />
            ))}
            {good.length > 0 && (
              <button
                type="button"
                className="btn-ghost -ml-2"
                aria-expanded={showMatches}
                onClick={() => setShowMatches((s) => !s)}
              >
                {showMatches
                  ? "Hide the ones that match"
                  : `Show the ${good.length} that match`}
              </button>
            )}
            {showMatches &&
              good.map((c) => (
                <Check key={c.key} c={c} onViewInvoice={onViewInvoice} />
              ))}
          </Section>
        )}

        {early.length > 0 && (
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Already billed on the month before&apos;s invoice:{" "}
            {early
              .map(
                (x) =>
                  `route ${cleanNum(x.route.number)} (#${x.invoice.invoiceNumber})`,
              )
              .join(", ")}
            .
          </p>
        )}

        {ready.length > 0 && (
          <Section
            title={onlyId ? "This invoice" : `To invoice (${ready.length})`}
            text={
              onlyId
                ? ""
                : "Days come from attendance. Press a route to change it."
            }
          >
            {ready.map((x) => (
              <RouteRow key={x.route.id} {...routeProps(x)} />
            ))}
          </Section>
        )}

        {!onlyId && plan.held.length > 0 && (
          <Section
            title={`On hold (${plan.held.length})`}
            text="Left out until you're ready."
          >
            {plan.held.map((x) => (
              <div
                key={x.route.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2"
              >
                <RouteName
                  route={x.route}
                  text={`${holdReasonLabel(x.hold.reason, mainClient?.shortName || mainClient?.name)}. Ran ${count(x.run, "day")}`}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setOnlyId(x.route.id);
                    setOpen(x.route.id);
                  }}
                >
                  Invoice it now
                </button>
              </div>
            ))}
          </Section>
        )}

        {noDays.length > 0 && (
          <Section
            title={`No days in attendance (${noDays.length})`}
            text="Mark attendance first if these ran. They aren't invoiced."
          >
            {noDays.map((x) => (
              <RouteRow key={x.route.id} {...routeProps(x)} />
            ))}
          </Section>
        )}

        {!ready.length && !chosen.length && (
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {onlyId && checks.length
              ? "This route is already invoiced for this month."
              : `Nothing to invoice for ${MONTHS[month]} ${year}.`}
          </p>
        )}
        {!onlyId && chosen.length > 0 && (
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 py-1">
            <input
              type="checkbox"
              className="w-4 h-4"
              checked={bySchool}
              onChange={(e) => {
                setBySchool(e.target.checked);
                localStorage.setItem(
                  "gen_by_school",
                  e.target.checked ? "yes" : "no",
                );
              }}
            />
            A folder for each school in the ZIP
          </label>
        )}
      </div>
      <ModalFooter>
        <button
          type="button"
          className="btn-secondary"
          onClick={onClose}
          disabled={busy}
        >
          {chosen.length ? "Cancel" : "Close"}
        </button>
        {chosen.length > 0 && (
          <button
            type="button"
            className="btn-primary"
            onClick={generate}
            disabled={busy}
          >
            {busy
              ? "Generating…"
              : `Generate ${count(chosen.length, "invoice")}, ${fmt(total)}`}
          </button>
        )}
      </ModalFooter>
    </Modal>
  );
}

function Section({ title, text, children }) {
  return (
    <section className="space-y-2">
      <div>
        <h3 className="section-title">{title}</h3>
        {text && (
          <p className="text-sm text-gray-500 dark:text-gray-400">{text}</p>
        )}
      </div>
      {children}
    </section>
  );
}

function RouteName({ route, text }) {
  return (
    <div className="min-w-0 flex-1 basis-40">
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
        {cleanNum(route.number)}{" "}
        <span className="font-normal">{route.name}</span>
      </p>
      {text && (
        <p className="text-sm text-gray-500 dark:text-gray-400">{text}</p>
      )}
    </div>
  );
}

/** An invoice already in the system, against what attendance works out */
function Check({ c, onViewInvoice }) {
  const { invoiced, worked, status } = c;
  const nos = c.invoices.map((i) => `#${i.invoiceNumber}`).join(" + ");
  const diff = Math.round((invoiced.net - worked.net) * 100) / 100;
  const amount = diff
    ? ` It's ${fmt(Math.abs(diff))} + VAT ${diff > 0 ? "more" : "less"} than attendance works out.`
    : "";
  const text = {
    match: "Matches attendance",
    accepted: "Days differ, but you've marked it as checked",
    days: `Invoice has ${count(invoiced.days, "day")}, attendance has ${worked.days}.${amount}`,
    price: `Days match.${amount} Check the rate, PA and price changes.`,
    no_register: "No attendance this month, so it can't be checked",
    no_route: "No route with this number in Routes",
  }[status];
  const ok = status === "match" || status === "accepted";
  return (
    <div
      className={`rounded-lg border px-3 py-2 ${
        ok
          ? "border-gray-200 dark:border-gray-700"
          : "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {nos}{" "}
            <span className="font-normal">
              Route {c.routeNumbers.join(" + ")}
              {c.routes[0]?.name ? `, ${c.routes[0].name}` : ""}
            </span>
          </p>
          <p
            className={`text-sm ${ok ? "text-green-700 dark:text-green-400" : "text-amber-800 dark:text-amber-300"}`}
          >
            {text}
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => onViewInvoice(c.invoices[0])}
        >
          Open invoice
        </button>
      </div>
      {(status === "days" || status === "price") && (
        <dl className="mt-1 text-sm text-gray-700 dark:text-gray-200 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt>Invoice</dt>
          <dd>
            {count(invoiced.days, "day")}, {fmt(invoiced.net)}
          </dd>
          <dt>Attendance</dt>
          <dd>
            {count(worked.days, "day")}, {fmt(worked.net)}
            {worked.lines.length > 0 &&
              ` (${worked.lines.map((l) => `${l.kind === "pa" ? "PA " : ""}${l.qty} × ${fmt(l.unitPrice)}`).join(" + ")})`}
          </dd>
        </dl>
      )}
      {c.notes.map((n, i) => (
        <p key={i} className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          {n.extra
            ? `Plus ${fmt(n.extra)} of extra charges, not checked here.`
            : n.credited
              ? `After a credit note of ${fmt(n.credited)}.`
              : `PO on the invoice is ${n.po[0]}. The route has ${n.po[1]}.`}
        </p>
      ))}
    </div>
  );
}

/** A route to invoice: one line, opens to change days, price or note */
function RouteRow({ x, e, edit, open, onOpen, clients, nx, single }) {
  const { route, inv, warnings } = x;
  const id = `gen-${route.id}`;
  const prices = [
    { id: "std", label: "Usual price", rate: Number(route.dailyRate) || 0 },
    ...(route.rateBands || [])
      .filter((b) => Number(b.wsccRate) > 0 || Number(b.wsccPaRate) > 0)
      .map((b) => ({
        id: b.id,
        label: `${b.isAdditive ? "Extra: " : ""}${b.description || "Other price"}${b.effectiveFrom ? `, from ${dayMonth(b.effectiveFrom)}` : ""}`,
        rate: Number(b.wsccRate) || Number(route.dailyRate) || 0,
      })),
  ];
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700">
      <div className="flex items-start gap-3 px-3 py-2">
        {!single && (
          <input
            type="checkbox"
            className="w-5 h-5 sm:w-4 sm:h-4 mt-0.5 flex-shrink-0"
            aria-label={`Invoice route ${cleanNum(route.number)}`}
            checked={x.on}
            onChange={(ev) => {
              edit({ on: ev.target.checked });
              // Nothing to invoice yet: open it to type the days
              if (ev.target.checked && !inv.netTotal && !open) onOpen();
            }}
          />
        )}
        <button
          type="button"
          className="flex flex-1 flex-wrap items-start justify-between gap-x-3 text-left min-w-0"
          aria-expanded={open}
          aria-controls={id}
          onClick={onOpen}
        >
          <RouteName
            route={route}
            text={[
              `PO ${route.poNumber || "missing"}`,
              clients.length > 1 && x.client
                ? `bill to ${x.client.shortName || x.client.name}`
                : "",
              x.hold ? "on hold, released when invoiced" : "",
            ]
              .filter(Boolean)
              .join(", ")}
          />
          <span className="text-sm text-gray-900 dark:text-gray-100 whitespace-nowrap">
            {count(inv.daysWorked, "day")}, <b>{fmt(inv.netTotal)}</b>
            <span
              aria-hidden="true"
              className="ml-2 text-gray-500 dark:text-gray-400"
            >
              {open ? "▴" : "▾"}
            </span>
          </span>
        </button>
      </div>
      {warnings.length > 0 && (x.run > 0 || x.on || single) && (
        <ul className="px-3 pb-2 text-sm text-amber-700 dark:text-amber-400 space-y-0.5">
          {warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}
      {open && (
        <div
          id={id}
          className="border-t border-gray-200 dark:border-gray-700 p-3 space-y-3"
        >
          <FormGrid cols={2}>
            {prices.map((p) => (
              <FormField key={p.id} label={`${p.label} (${fmt(p.rate)} a day)`}>
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  placeholder="Days"
                  value={e.days?.[p.id] ?? x.days[p.id] ?? ""}
                  onChange={(ev) =>
                    edit({
                      days: { ...(e.days || {}), [p.id]: ev.target.value },
                    })
                  }
                />
              </FormField>
            ))}
            {single && (
              <FormField
                label="Usual price for this invoice (£ a day)"
                hint={x.hold?.dayRate != null ? "From the hold" : undefined}
              >
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={e.rate ?? route.dailyRate}
                  onChange={(ev) => edit({ rate: ev.target.value })}
                />
              </FormField>
            )}
            {single && route.primaryPAId && (
              <FormField label="PA price for this invoice (£ a day)">
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={e.paRate ?? route.paDailyRate}
                  onChange={(ev) => edit({ paRate: ev.target.value })}
                />
              </FormField>
            )}
            {clients.length > 1 && (
              <FormField label="Bill to">
                <select
                  className="input"
                  value={x.client?.id || ""}
                  onChange={(ev) => edit({ clientId: ev.target.value })}
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
          </FormGrid>
          {x.coverDays > 0 && (
            <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
              <input
                type="checkbox"
                className="w-4 h-4 mt-0.5"
                checked={!!e.cover}
                onChange={(ev) => edit({ cover: ev.target.checked })}
              />
              <span>
                The route ends on {dayMonth(route.lastRunDay)}. Add its{" "}
                {count(x.coverDays, "day")} in {MONTHS[nx.month]} to this
                invoice.
              </span>
            </label>
          )}
          <FormField label="Note on the invoice (optional)">
            <input
              className="input"
              value={e.note || ""}
              onChange={(ev) => edit({ note: ev.target.value })}
              placeholder="e.g. Route cancelled from 15th"
            />
          </FormField>
          <ul className="text-sm text-gray-600 dark:text-gray-300 space-y-0.5">
            {inv.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>
                  {l.description}: {l.qty} × {fmt(l.unitPrice)}
                </span>
                <span className="whitespace-nowrap">{fmt(l.amount)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-3 font-medium text-gray-900 dark:text-gray-100">
              <span>Total with VAT</span>
              <span>{fmt(inv.total)}</span>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
