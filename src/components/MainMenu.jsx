import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useFeature } from "../context/LicenceContext";
import { AddonBadge } from "./AddonGate";

// The pages in the side menu, in the order a month is worked through
const GROUPS = [
  {
    name: "Overview",
    icon: "M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6",
    pages: [
      ["/dashboard", "Dashboard"],
      ["/month-close", "Month Close"],
      ["/reports", "Reports"],
      ["/notes", "Notes"],
      ["/deadlines", "Deadlines"],
    ],
  },
  {
    name: "Operations",
    icon: "M4 17V8l2-4h12l2 4v9M4 17h16M4 17v3h3v-3M17 17v3h3v-3M4 10h16M7.5 13.5h.01M16.5 13.5h.01",
    pages: [
      ["/attendance", "Attendance"],
      ["/routes", "Routes"],
      ["/holidays", "Holiday Calendar"],
      ["/booking-records", "Booking records"],
    ],
  },
  {
    name: "Billing",
    icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
    pages: [
      ["/invoices", "Invoices"],
      ["/remittances", "Remittances"],
    ],
  },
  {
    name: "Staff pay",
    icon: "M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 12h.01M18 12h.01",
    pages: [
      ["/invoice-submissions", "Invoice Submissions"],
      ["/allocations", "Allocations"],
      ["/payments", "Staff Payments"],
      ["/staff-ledger", "Staff Ledger"],
    ],
  },
  {
    name: "People",
    icon: "M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 4.2a4 4 0 0 1 0 7.6M22 21v-2a4 4 0 0 0-3-3.9",
    pages: [
      ["/staff", "Staff"],
      ["/compliance", "Compliance"],
      ["/staff-pool", "Staff pool"],
      ["/applications", "Applications"],
    ],
  },
  {
    name: "Company accounts",
    icon: "M5 3h14v18H5zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01",
    addon: "accounts",
    pages: [
      ["/expenses", "Expenses"],
      ["/vat", "VAT"],
      ["/payroll", "Payroll & HMRC"],
      ["/home-mileage", "Home & mileage"],
      ["/accountant-pack", "Accountant pack"],
    ],
  },
];

export const menuLinkClass = ({ isActive }) =>
  `flex items-center justify-between px-3 py-2.5 lg:py-2 rounded-lg text-sm transition-colors ${
    isActive
      ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 font-medium"
      : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-gray-200"
  }`;

const KEY = "menu_open";
const readOpen = () => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

/**
 * The side menu. `counts` are the numbers waiting on a page:
 *   { "/notes": [{ n, tone: "red" | "amber", title }] }
 */
export default function MainMenu({ counts = {} }) {
  const { pathname } = useLocation();
  const accountsOn = useFeature("accounts");
  // The groups left open, remembered on this device
  const [open, setOpen] = useState(readOpen);
  // The group you're in opens by itself, until you close it
  const [shut, setShut] = useState(false);
  const active = GROUPS.find((g) =>
    g.pages.some(([to]) => pathname === to || pathname.startsWith(`${to}/`)),
  )?.name;
  useEffect(() => setShut(false), [active]);

  const isOpen = (name) => open.includes(name) || (name === active && !shut);
  const toggle = (name) => {
    const next = isOpen(name)
      ? open.filter((n) => n !== name)
      : [...open, name];
    if (name === active) setShut(isOpen(name));
    setOpen(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private browsing: it just isn't remembered
    }
  };

  return (
    <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
      {GROUPS.map((g) => {
        // An add-on this client doesn't have: one locked item
        if (g.addon && !accountsOn)
          return (
            <NavLink key={g.name} to={g.pages[0][0]} className={menuLinkClass}>
              <span className="flex items-center gap-2.5">
                <span aria-hidden="true">🔒</span>
                {g.name}
              </span>
              <AddonBadge />
            </NavLink>
          );

        const shown = isOpen(g.name);
        const id = `menu-${g.name.replace(/\s/g, "-")}`;
        // A closed group shows its pages' numbers added up, red and amber apart
        const all = g.pages
          .flatMap(([to]) => counts[to] || [])
          .filter((c) => c.n > 0);
        const waiting = ["red", "amber"].map((tone) => {
          const some = all.filter((c) => (c.tone || "red") === tone);
          return {
            tone,
            n: some.reduce((sum, c) => sum + c.n, 0),
            title: some.map((c) => c.title).join(", "),
          };
        });
        return (
          <div key={g.name}>
            <button
              type="button"
              aria-expanded={shown}
              aria-controls={id}
              onClick={() => toggle(g.name)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 lg:py-2 rounded-lg text-sm font-medium text-left transition-colors hover:bg-gray-100 dark:hover:bg-gray-800 ${
                g.name === active && !shown
                  ? "text-blue-700 dark:text-blue-400"
                  : "text-gray-900 dark:text-gray-100"
              }`}
            >
              <Icon d={g.icon} size={18} />
              <span className="flex-1 flex items-center gap-1.5">
                {g.name}
                {g.addon && <AddonBadge />}
              </span>
              {!shown && <Counts list={waiting} />}
              <Icon d={shown ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} size={14} />
            </button>
            {shown && (
              <div
                id={id}
                className="mt-0.5 mb-1 ml-5 pl-2 space-y-0.5 border-l border-gray-200 dark:border-gray-700"
              >
                {g.pages.map(([to, label]) => (
                  <NavLink key={to} to={to} className={menuLinkClass}>
                    <span>{label}</span>
                    <Counts list={counts[to]} />
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function Counts({ list = [] }) {
  const some = list.filter((c) => c.n > 0);
  if (!some.length) return null;
  return (
    <span className="ml-1 flex items-center gap-1">
      {some.map((c) => (
        <span
          key={`${c.tone} ${c.title}`}
          title={c.title}
          className={`${c.tone === "amber" ? "bg-amber-500" : "bg-red-500"} text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center`}
        >
          {c.n}
        </span>
      ))}
    </span>
  );
}

function Icon({ d, size }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-shrink-0 text-gray-400 dark:text-gray-500"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
