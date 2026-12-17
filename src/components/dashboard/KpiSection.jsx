import MetricCard from "../MetricCard";
import { fmt } from "../../lib/utils";

export default function KpiSection({ ctx }) {
  const { money, clientLabel } = ctx;
  const fmtShort = (d) =>
    d?.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <MetricCard
          label="Invoiced"
          value={fmt(money.invoicedGross)}
          color="blue"
          sub={`incl. VAT · ${money.invoiceCount} invoice${money.invoiceCount === 1 ? "" : "s"}${money.creditTotal > 0 ? ` · −${fmt(money.creditTotal)} credit` : ""}`}
        />
        <MetricCard
          label={`Received (${clientLabel})`}
          value={fmt(money.received)}
          color="green"
          sub={
            money.invoicedGross > 0
              ? `${Math.round((money.received / money.invoicedGross) * 100)}% of invoiced`
              : undefined
          }
        />
        <MetricCard
          label="Still to come"
          value={fmt(money.stillToCome)}
          color={
            money.stillToCome <= 0.01 ? "gray" : money.overdue ? "red" : "amber"
          }
          sub={
            money.stillToCome <= 0.01
              ? "All received"
              : money.expectedBy
                ? money.overdue
                  ? `Overdue — expected by ${fmtShort(money.expectedBy)}`
                  : `Expected by about ${fmtShort(money.expectedBy)}`
                : undefined
          }
        />
        <MetricCard
          label="Staff cost earned"
          value={fmt(money.staffCost)}
          sub={`Paid ${fmt(money.staffPaid)} · owed ${fmt(money.staffStillOwed)}`}
        />
        <MetricCard
          label="Earned profit"
          value={fmt(money.earnedProfit)}
          color={money.earnedProfit >= 0 ? "green" : "red"}
          sub={`${money.margin != null ? `${money.margin}% · ` : ""}ex-VAT, after staff`}
        />
        <MetricCard
          label="VAT invoiced"
          value={fmt(money.vatInvoiced)}
          color="blue"
          sub={`Due to HMRC when ${clientLabel} pays`}
        />
      </div>
    </>
  );
}
