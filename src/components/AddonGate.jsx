import { useFeature, useLicence } from "../context/LicenceContext";
import PageHeader from "./PageHeader";

// What each paid add-on includes — shown on the locked page.
// Edit these lines as the add-on grows.
export const ADDON_INFO = {
  accounts: {
    label: "Company Accounts",
    icon: "📒",
    intro:
      "Run your company's own books inside the same system you already use for routes, invoices and staff pay.",
    includes: [
      [
        "🧾",
        "Expenses",
        "Record every business cost, with a photo of the receipt kept safely.",
      ],
      [
        "💷",
        "VAT",
        "Your VAT figures for each quarter worked out from invoices and expenses.",
      ],
      [
        "👤",
        "Director's loan",
        "See exactly what the company owes you, or you owe it.",
      ],
      [
        "📅",
        "Deadlines",
        "VAT, payroll and year-end dates, with reminders before they're due.",
      ],
      [
        "📦",
        "Accountant pack",
        "One download at year end with everything your accountant needs.",
      ],
    ],
  },
};

// Small "Add-on" pill. Shown to clients who have the add-on, so they know
// it's an extra — not shown on the platform owner's own site.
export function AddonBadge({ className = "" }) {
  const plan = useLicence()?.client?.plan;
  if (!plan || plan === "owner") return null;
  return (
    <span
      className={`inline-flex items-center rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 ${className}`}
    >
      Add-on
    </span>
  );
}

// Page shown instead of an add-on page when the add-on isn't switched on
export function AddonLocked({ feature }) {
  const info = ADDON_INFO[feature];
  if (!info) return null;
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title={info.label} subtitle="Optional add-on" />
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-4">
          <div className="card p-5 sm:p-6 text-center space-y-3">
            <div className="text-4xl">{info.icon}</div>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                {info.label}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                🔒 Not included in your plan
              </span>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {info.intro}
            </p>
          </div>

          <div className="card divide-y divide-gray-100 dark:divide-gray-800">
            {info.includes.map(([icon, title, text]) => (
              <div key={title} className="flex items-start gap-3 p-4">
                <span className="text-xl leading-none mt-0.5">{icon}</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    {title}
                  </p>
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
                    {text}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <p className="text-xs sm:text-sm text-center text-gray-500 dark:text-gray-400 px-2">
            This is an optional extra. To add it, speak to your system provider.
            Nothing else in your system changes.
          </p>
        </div>
      </div>
    </div>
  );
}

// Wrap an add-on page: shows the page when switched on, the locked page when not.
// Usage: <AddonGate feature="accounts"><Expenses /></AddonGate>
export default function AddonGate({ feature, children }) {
  const on = useFeature(feature);
  return on ? children : <AddonLocked feature={feature} />;
}
