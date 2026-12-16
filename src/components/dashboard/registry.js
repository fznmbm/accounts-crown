// ── Dashboard sections (P4-11) ───────────────────────────────────────────────
// The Dashboard draws these in the user's order, skipping hidden ones.
//   kind:  "alert" — something needs doing; if hidden, still flagged in a
//                    one-line strip when urgent() returns text
//          "figures" / "list" — can be hidden completely
//   half:  sits in the two-column grid with its half-width neighbours
//   addon: only shown when that add-on is on
//   roles: who it suits (for user roles later); omitted = everyone
// To add a section: make a component taking { ctx }, add one line here.

import DeadlinesSection, {
  urgent as deadlinesUrgent,
} from "./DeadlinesSection";
import KpiSection from "./KpiSection";
import KeptSection from "./KeptSection";
import NotInvoicedSection, {
  urgent as notInvoicedUrgent,
} from "./NotInvoicedSection";
import UnpaidSection, { urgent as unpaidUrgent } from "./UnpaidSection";
import InvoiceCheckSection, {
  urgent as invoiceCheckUrgent,
} from "./InvoiceCheckSection";
import NoAllocationSection, {
  urgent as noAllocationUrgent,
} from "./NoAllocationSection";
import ClaimsOverdueSection, {
  urgent as claimsOverdueUrgent,
} from "./ClaimsOverdueSection";
import SubmissionsSection, {
  urgent as submissionsUrgent,
} from "./SubmissionsSection";
import ComplianceSection, {
  urgent as complianceUrgent,
} from "./ComplianceSection";
import RemittancesSection from "./RemittancesSection";
import StaffBalancesSection from "./StaffBalancesSection";
import ActiveRoutesSection from "./ActiveRoutesSection";
import MonthInvoicesSection from "./MonthInvoicesSection";
import CashFlowSection from "./CashFlowSection";

export const SECTIONS = [
  {
    id: "deadlines",
    label: "Deadlines",
    kind: "alert",
    Component: DeadlinesSection,
    urgent: deadlinesUrgent,
  },
  {
    id: "kpis",
    label: "Month figures",
    kind: "figures",
    Component: KpiSection,
  },
  {
    id: "kept",
    label: "Kept so far and bank movement",
    kind: "figures",
    Component: KeptSection,
  },
  {
    id: "notInvoiced",
    label: "Not invoiced / on hold",
    kind: "alert",
    Component: NotInvoicedSection,
    urgent: notInvoicedUrgent,
  },
  {
    id: "unpaid",
    label: "Invoices to chase",
    kind: "alert",
    Component: UnpaidSection,
    urgent: unpaidUrgent,
  },
  {
    id: "invoiceCheck",
    label: "Invoices to revise",
    kind: "alert",
    Component: InvoiceCheckSection,
    urgent: invoiceCheckUrgent,
  },
  {
    id: "noAllocation",
    label: "Invoices with no allocation",
    kind: "alert",
    Component: NoAllocationSection,
    urgent: noAllocationUrgent,
  },
  {
    id: "submissions",
    label: "Staff invoices to review",
    kind: "alert",
    Component: SubmissionsSection,
    urgent: submissionsUrgent,
  },
  {
    id: "claimsOverdue",
    label: "Staff claims overdue",
    kind: "alert",
    Component: ClaimsOverdueSection,
    urgent: claimsOverdueUrgent,
  },
  {
    id: "compliance",
    label: "Compliance alerts",
    kind: "alert",
    Component: ComplianceSection,
    urgent: complianceUrgent,
  },
  {
    id: "remittances",
    label: "Recent remittances",
    kind: "list",
    half: true,
    Component: RemittancesSection,
  },
  {
    id: "staffBalances",
    label: "Staff balances",
    kind: "list",
    half: true,
    Component: StaffBalancesSection,
  },
  {
    id: "activeRoutes",
    label: "Active routes",
    kind: "list",
    half: true,
    Component: ActiveRoutesSection,
  },
  {
    id: "monthInvoices",
    label: "This month's invoices",
    kind: "list",
    half: true,
    Component: MonthInvoicesSection,
  },
  {
    id: "cashFlow",
    label: "Cash flow",
    kind: "figures",
    Component: CashFlowSection,
  },
];

export const DEFAULT_ORDER = SECTIONS.map((s) => s.id);
