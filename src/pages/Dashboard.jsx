import { useState } from "react";
import { useApp } from "../context/AppContext";
import { useFeature } from "../context/LicenceContext";
import PageHeader from "../components/PageHeader";
import CustomiseDashboard from "../components/dashboard/CustomiseDashboard";
import { SECTIONS } from "../components/dashboard/registry";
import { useDashboardLayout } from "../lib/dashboardLayout";
import {
  MONTHS,
  YEARS,
  currentMonth,
  currentYear,
  isBeforeBooks,
  booksStartLabel,
} from "../lib/utils";
import { getMonthMoney } from "../lib/money";

// The Dashboard draws its sections from components/dashboard/registry.js in
// the user's own order, skipping hidden ones (P4-11). Each section is its own
// small file. Shared figures for the chosen month are worked out here once.

export default function Dashboard() {
  const app = useApp();
  const {
    invoices,
    payments,
    remittances,
    settings,
    allocations,
    billingRecipients,
  } = app;
  const showTax = useFeature("accounts");
  const layout = useDashboardLayout();
  const [customising, setCustomising] = useState(false);

  const [month, setMonth] = useState(() => {
    const s = localStorage.getItem("dash_month");
    return s !== null ? parseInt(s) : currentMonth();
  });
  const [year, setYear] = useState(() => {
    const s = localStorage.getItem("dash_year");
    return s !== null ? parseInt(s) : currentYear();
  });

  const defaultRecipient =
    billingRecipients?.find((r) => r.isDefault) ||
    billingRecipients?.[0] ||
    null;
  const clientLabel =
    defaultRecipient?.shortName || defaultRecipient?.name || "Client";

  // The month's money — same calculation as Reports and Month Close
  const money = getMonthMoney({
    month,
    year,
    invoices,
    remittances,
    allocations,
    payments,
  });

  // Everything a section may need
  const ctx = {
    ...app,
    staffCharges: app.staffCharges || [],
    attendance: app.attendance || [],
    invoiceHolds: app.invoiceHolds || [],
    vatReturns: app.vatReturns || [],
    hmrcPayments: app.hmrcPayments || [],
    payrollRuns: app.payrollRuns || [],
    showTax,
    month,
    year,
    money,
    clientLabel,
    divider: "border-b border-gray-100 dark:border-gray-700",
  };

  // Sections this client can have (add-ons), in the user's order
  const available = (s) => !s.addon || (s.addon === "accounts" && showTax);
  const ordered = layout.layout.order
    .map((id) => SECTIONS.find((s) => s.id === id))
    .filter((s) => s && available(s));
  const visible = ordered.filter((s) => !layout.layout.hidden.includes(s.id));

  // Hidden alert sections that have something urgent — never silent
  const hiddenUrgent = ordered
    .filter((s) => s.kind === "alert" && layout.layout.hidden.includes(s.id))
    .map((s) => ({ s, text: s.urgent?.(ctx) }))
    .filter((x) => x.text);

  // Half-width sections next to each other share a two-column grid
  const blocks = [];
  visible.forEach((s) => {
    const last = blocks[blocks.length - 1];
    if (s.half && last?.half) last.items.push(s);
    else blocks.push({ half: !!s.half, items: [s] });
  });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Dashboard"
        subtitle={
          settings?.companyName
            ? `${settings.companyName} — Account overview`
            : "Account overview"
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <select
              className="input w-36"
              value={month}
              onChange={(e) => {
                const v = Number(e.target.value);
                setMonth(v);
                localStorage.setItem("dash_month", v);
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
              value={year}
              onChange={(e) => {
                const v = Number(e.target.value);
                setYear(v);
                localStorage.setItem("dash_year", v);
              }}
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              className="btn-ghost text-sm"
              onClick={() => setCustomising(true)}
              title="Choose which sections show, and their order"
            >
              Customise
            </button>
          </div>
        }
      />

      <div className="page-body">
        {isBeforeBooks(settings, month, year) && (
          <div className="alert-info text-sm">
            ℹ {MONTHS[month]} {year} is before your books start (
            {booksStartLabel(settings)}). Only invoices still to be paid were
            brought forward from then, so profit and staff figures for this
            month aren't complete.
          </div>
        )}

        {hiddenUrgent.map(({ s, text }) => (
          <div
            key={s.id}
            className="alert-warn flex flex-wrap items-center gap-2 text-sm"
          >
            <span className="flex-1">
              ⚠ {text}{" "}
              <span className="text-xs opacity-75">(hidden section)</span>
            </span>
            <button
              className="text-xs font-medium underline"
              onClick={() => layout.show(s.id)}
            >
              Show
            </button>
          </div>
        ))}

        {blocks.map((b) =>
          b.half ? (
            <div
              key={b.items[0].id}
              className="grid grid-cols-1 md:grid-cols-2 gap-5"
            >
              {b.items.map((s) => (
                <s.Component key={s.id} ctx={ctx} />
              ))}
            </div>
          ) : (
            (() => {
              const S = b.items[0];
              return <S.Component key={S.id} ctx={ctx} />;
            })()
          ),
        )}

        {visible.length === 0 && (
          <div className="card p-6 text-center text-sm text-gray-500 dark:text-gray-400">
            Every section is hidden.{" "}
            <button
              className="text-blue-600 dark:text-blue-400"
              onClick={layout.reset}
            >
              Show all
            </button>
          </div>
        )}
      </div>

      {customising && (
        <CustomiseDashboard
          layout={layout}
          available={available}
          onClose={() => setCustomising(false)}
        />
      )}
    </div>
  );
}
