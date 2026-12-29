import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { CONFIG } from "../config";
//import { getOwnerUserId } from "../lib/getOwnerUserId";

const uid = () => `${Date.now()}_${Math.random().toString(36).substr(2, 7)}`;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
// The month a claim is most likely for: up to the 10th it's last month
// (claims come in after the month ends), from the 11th this month
const claimMonth = () => {
  const d = new Date();
  if (d.getDate() <= 10) d.setMonth(d.getMonth() - 1, 1);
  return { month: d.getMonth(), year: d.getFullYear() };
};
const monthKey = (m, y) => `${y}-${String(m + 1).padStart(2, "0")}`;
const shortDate = (k) =>
  new Date(k.replace(/-/g, "/")).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });

// Get Mon-Fri dates for a month
function getMonthDays(month, year) {
  const days = [];
  const d = new Date(year, month, 1);
  while (d.getMonth() === month) {
    const dow = d.getDay();
    if (dow >= 1 && dow <= 5) {
      days.push({
        date: `${year}-${String(month + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
        label: d.toLocaleDateString("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
        }),
        week: Math.ceil(
          (d.getDate() + new Date(year, month, 1).getDay() - 1) / 7,
        ),
      });
    }
    d.setDate(d.getDate() + 1);
  }
  return days;
}

function fmt(n) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(n || 0);
}

// ── Input styles ──────────────────────────────────────────────────────────────
const inp =
  "w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-600 text-white placeholder-gray-500 text-base focus:outline-none focus:ring-2 focus:ring-blue-500";
const inpSm =
  "px-2 py-1.5 rounded-lg bg-gray-800 border border-gray-600 text-white placeholder-gray-500 text-base focus:outline-none focus:ring-2 focus:ring-blue-500 w-full";
const inpGrid =
  "px-2 py-1.5 rounded-lg bg-gray-800 border border-gray-600 text-white placeholder-gray-500 text-base focus:outline-none focus:ring-2 focus:ring-blue-500 w-full";

// ── Section header ────────────────────────────────────────────────────────────
function SectionTitle({ step, title, subtitle }) {
  return (
    <div className="mb-6">
      <div className="flex items-center gap-3 mb-1">
        <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
          {step}
        </span>
        <h2 className="text-base font-bold text-white">{title}</h2>
      </div>
      {subtitle && <p className="text-sm text-gray-400 ml-10">{subtitle}</p>}
    </div>
  );
}

export default function StaffPortal() {
  const { token } = useParams();

  // ── Token + staff lookup ──────────────────────────────────────────────────
  const [loading, setLoading] = useState(true);
  const [tokenData, setTokenData] = useState(null);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  //const [ownerId, setOwnerId] = useState(null);
  const [staffData, setStaffData] = useState(null);

  const formatRole = (type) => {
    if (type === "driver") return "Driver";
    if (type === "pa") return "Personal Assistant";
    if (type === "driver_pa") return "Driver / PA";
    return type || "—";
  };

  // ── Form state ────────────────────────────────────────────────────────────
  const [month, setMonth] = useState(() => claimMonth().month);
  const [year, setYear] = useState(() => claimMonth().year);
  // A month change waiting for the person to agree to clear other-month days
  const [pendingMonth, setPendingMonth] = useState(null);
  // Days taken off a sent-back claim because they weren't in its month
  const [droppedDays, setDroppedDays] = useState([]);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [existingSubmission, setExistingSubmission] = useState(null);

  // Route entries: [{ id, routeName, dayEntries: [{ date, amount }], weekendEntries: [{ date, amount }] }]
  const [routeEntries, setRouteEntries] = useState([
    { id: uid(), routeName: "", dayEntries: {}, weekendEntries: [] },
  ]);

  // Cover entries: [{ id, date, description, amount }]
  const [coverEntries, setCoverEntries] = useState([]);

  // Declaration
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  // Once they type a period themselves, it's no longer filled in for them
  const [periodTouched, setPeriodTouched] = useState(false);
  const [signatureName, setSignatureName] = useState("");
  const [signatureDate, setSignatureDate] = useState(
    new Date().toISOString().split("T")[0],
  );
  const [declarationAgreed, setDeclarationAgreed] = useState(false);

  // Review screen
  const [showReview, setShowReview] = useState(false);

  // ── Fetch owner ID ────────────────────────────────────────────────────────
  // useEffect(() => {
  //   getOwnerUserId().then(setOwnerId);
  // }, []);

  // ── Fetch staff details for Your Details section ──────────────────────────
  useEffect(() => {
    if (!tokenData) return;
    async function loadStaff() {
      const { data, error } = await supabase.rpc("get_staff_info_for_portal", {
        p_staff_id: tokenData.staff_id,
        p_token: token,
      });

      setStaffData(data?.[0] || null);
    }
    loadStaff();
  }, [tokenData]);

  // ── Load token ────────────────────────────────────────────────────────────
  useEffect(() => {
    async function loadToken() {
      // Looked up through a database function — the portal can't list tokens
      const { data: rows, error } = await supabase.rpc("portal_get_token", {
        p_token: token,
      });
      const data = rows?.[0];
      if (error || !data) {
        setError(
          "This link is invalid or has been deactivated. Please contact your manager.",
        );
      } else {
        setTokenData(data);
      }
      setLoading(false);
    }
    loadToken();
  }, [token]);

  // Check if already submitted for selected month/year
  useEffect(() => {
    if (!tokenData) return;
    async function checkSubmission() {
      const { data: rows } = await supabase.rpc("portal_get_submission", {
        p_token: token,
        p_month: month,
        p_year: year,
      });
      const data = rows?.[0] || null;
      setExistingSubmission(data);
      setAlreadySubmitted(!!data && data.status !== "recalled");
      // Sent back: start from their own previous claim (not our records), so
      // they only change the disputed days
      setDroppedDays([]);
      if (data?.status === "recalled" && data.route_entries?.length) {
        // Days that aren't in this month can't be seen or changed on the
        // form, so they're taken off and the person is told which ones
        const inMonth = (d) => !d || d.startsWith(monthKey(month, year));
        const dropped = [
          ...data.route_entries.flatMap((r) => [
            ...(r.days || []),
            ...(r.weekendDays || []),
          ]),
          ...(data.cover_entries || []),
        ]
          .map((d) => d.date)
          .filter((d) => !inMonth(d))
          .sort();
        setDroppedDays(dropped);
        setRouteEntries(
          data.route_entries.map((r) => ({
            id: uid(),
            routeName: r.routeName || "",
            dayEntries: Object.fromEntries(
              (r.days || [])
                .filter((d) => inMonth(d.date))
                .map((d) => [d.date, String(d.amount)]),
            ),
            weekendEntries: (r.weekendDays || [])
              .filter((d) => inMonth(d.date))
              .map((d) => ({
                id: uid(),
                date: d.date,
                amount: String(d.amount),
              })),
          })),
        );
        setCoverEntries(
          (data.cover_entries || [])
            .filter((c) => inMonth(c.date))
            .map((c) => ({
              id: uid(),
              date: c.date,
              description: c.description || "",
              amount: String(c.amount),
            })),
        );
        if (data.period_from) setPeriodFrom(data.period_from);
        if (data.period_to) setPeriodTo(data.period_to);
        if (data.period_from || data.period_to) setPeriodTouched(true);
      }
    }
    checkSubmission();
  }, [tokenData, month, year]);

  // ── Month days ────────────────────────────────────────────────────────────
  const monthDays = getMonthDays(month, year);
  const weeks = [...new Set(monthDays.map((d) => d.week))];

  // ── Route entry helpers ───────────────────────────────────────────────────
  const addRoute = () =>
    setRouteEntries((p) => [
      ...p,
      { id: uid(), routeName: "", dayEntries: {}, weekendEntries: [] },
    ]);
  const removeRoute = (id) =>
    setRouteEntries((p) => p.filter((r) => r.id !== id));
  const updateRouteName = (id, name) =>
    setRouteEntries((p) =>
      p.map((r) => (r.id === id ? { ...r, routeName: name } : r)),
    );

  const updateDayEntry = (routeId, date, amount) => {
    setRouteEntries((p) =>
      p.map((r) => {
        if (r.id !== routeId) return r;
        const dayEntries = { ...r.dayEntries };
        if (amount === "" || amount === "0") {
          delete dayEntries[date];
        } else {
          dayEntries[date] = amount;
        }
        return { ...r, dayEntries };
      }),
    );
  };

  const addWeekendDay = (routeId) => {
    setRouteEntries((p) =>
      p.map((r) =>
        r.id === routeId
          ? {
              ...r,
              weekendEntries: [
                ...r.weekendEntries,
                { id: uid(), date: "", amount: "" },
              ],
            }
          : r,
      ),
    );
  };

  const updateWeekendEntry = (routeId, entryId, field, value) => {
    setRouteEntries((p) =>
      p.map((r) => {
        if (r.id !== routeId) return r;
        return {
          ...r,
          weekendEntries: r.weekendEntries.map((e) =>
            e.id === entryId ? { ...e, [field]: value } : e,
          ),
        };
      }),
    );
  };

  const removeWeekendEntry = (routeId, entryId) => {
    setRouteEntries((p) =>
      p.map((r) =>
        r.id === routeId
          ? {
              ...r,
              weekendEntries: r.weekendEntries.filter((e) => e.id !== entryId),
            }
          : r,
      ),
    );
  };

  // ── Cover entry helpers ───────────────────────────────────────────────────
  const addCover = () =>
    setCoverEntries((p) => [
      ...p,
      { id: uid(), date: "", description: "", amount: "" },
    ]);
  const removeCover = (id) =>
    setCoverEntries((p) => p.filter((c) => c.id !== id));
  const updateCover = (id, field, value) =>
    setCoverEntries((p) =>
      p.map((c) => (c.id === id ? { ...c, [field]: value } : c)),
    );

  // ── Totals ────────────────────────────────────────────────────────────────
  const routeTotal = (r) => {
    const weekday = Object.values(r.dayEntries).reduce(
      (s, v) => s + (parseFloat(v) || 0),
      0,
    );
    const weekend = r.weekendEntries.reduce(
      (s, e) => s + (parseFloat(e.amount) || 0),
      0,
    );
    return weekday + weekend;
  };
  const allRoutesTotal = routeEntries.reduce((s, r) => s + routeTotal(r), 0);
  const coverTotal = coverEntries.reduce(
    (s, c) => s + (parseFloat(c.amount) || 0),
    0,
  );
  const grandTotal = allRoutesTotal + coverTotal;

  // ── Dates entered ─────────────────────────────────────────────────────────
  // Every date on the claim: weekday grid, weekend/extra days and covers
  const enteredDates = [
    ...routeEntries.flatMap((r) => [
      ...Object.keys(r.dayEntries),
      ...r.weekendEntries.map((e) => e.date),
    ]),
    ...coverEntries.map((c) => c.date),
  ]
    .filter(Boolean)
    .sort();
  const notInMonth = (m, y) =>
    enteredDates.filter((d) => !d.startsWith(monthKey(m, y)));

  // The period of work follows the days entered until they change it
  const firstDay = enteredDates[0] || "";
  const lastDay = enteredDates[enteredDates.length - 1] || "";
  useEffect(() => {
    if (periodTouched) return;
    setPeriodFrom(firstDay);
    setPeriodTo(lastDay);
  }, [firstDay, lastDay, periodTouched]);

  // Changing month: days entered for another month would be sent hidden with
  // the claim, so they're cleared — after asking if there are any
  const changeMonth = (m, y) => {
    const others = notInMonth(m, y);
    if (others.length > 0) {
      setPendingMonth({ month: m, year: y, count: others.length });
      return;
    }
    applyMonth(m, y);
  };
  const applyMonth = (m, y) => {
    const key = monthKey(m, y);
    const keep = (d) => !d || d.startsWith(key);
    setRouteEntries((p) =>
      p.map((r) => ({
        ...r,
        dayEntries: Object.fromEntries(
          Object.entries(r.dayEntries).filter(([d]) => keep(d)),
        ),
        weekendEntries: r.weekendEntries.filter((e) => keep(e.date)),
      })),
    );
    setCoverEntries((p) => p.filter((c) => keep(c.date)));
    setPeriodTouched(false);
    setMonth(m);
    setYear(y);
    setAlreadySubmitted(false);
    setPendingMonth(null);
  };
  const enteredMonthName = (() => {
    const d = notInMonth(month, year)[0] || enteredDates[0];
    return d
      ? new Date(d.replace(/-/g, "/")).toLocaleDateString("en-GB", {
          month: "long",
          year: "numeric",
        })
      : "";
  })();

  // ── Validation ────────────────────────────────────────────────────────────
  const validate = () => {
    if (routeEntries.some((r) => !r.routeName?.trim()))
      return "Please enter a route name/number for each route.";
    if (
      routeEntries.every(
        (r) =>
          Object.keys(r.dayEntries).length === 0 &&
          r.weekendEntries.length === 0,
      )
    )
      return "Please enter at least one day worked.";
    if (
      coverEntries.some((c) => !c.date || !c.description?.trim() || !c.amount)
    )
      return "Please complete all cover/extra entries.";
    // An amount without its date would be in the total but on no day
    const half = routeEntries.find((r) =>
      r.weekendEntries.some((e) => !e.date !== !parseFloat(e.amount)),
    );
    if (half)
      return `${half.routeName}: a weekend / extra day needs both a date and an amount. Fill it in, or remove it with ✕.`;
    const wrong = notInMonth(month, year);
    if (wrong.length > 0)
      return `${wrong.map(shortDate).join(", ")} ${wrong.length === 1 ? "isn't" : "aren't"} in ${MONTHS[month]} ${year}. Remove ${wrong.length === 1 ? "it" : "them"}, or change the month you're claiming for.`;
    if (!periodFrom || !periodTo)
      return "Please enter the period of work dates.";
    if (periodTo < periodFrom)
      return "The period of work ends before it starts.";
    const outside = enteredDates.filter((d) => d < periodFrom || d > periodTo);
    if (outside.length > 0)
      return `${outside.map(shortDate).join(", ")} ${outside.length === 1 ? "is" : "are"} outside your period of work (${shortDate(periodFrom)} – ${shortDate(periodTo)}). Change the period or the days.`;
    if (!declarationAgreed) return "Please agree to the declaration.";
    if (!signatureName?.trim()) return "Please enter your name as signature.";
    return null;
  };

  // ── Submit ────────────────────────────────────────────────────────────────
  const submit = async () => {
    setSubmitting(true);
    try {
      const routePayload = routeEntries.map((r) => ({
        routeName: r.routeName,
        days: Object.entries(r.dayEntries).map(([date, amount]) => ({
          date,
          amount: parseFloat(amount) || 0,
        })),
        weekendDays: r.weekendEntries
          .filter((e) => e.date)
          .map((e) => ({
            date: e.date,
            amount: parseFloat(e.amount) || 0,
          })),
        total: routeTotal(r),
      }));
      const coverPayload = coverEntries.map((c) => ({
        date: c.date,
        description: c.description,
        amount: parseFloat(c.amount) || 0,
      }));

      // Saved through a database function: it checks the link, sets the
      // company and staff member itself, and blocks duplicate submissions
      const payload = {
        staff_name: staffData?.name || tokenData.staff_name,
        route_entries: routePayload,
        cover_entries: coverPayload,
        days_confirmed: routeEntries.reduce(
          (s, r) =>
            s +
            Object.keys(r.dayEntries).length +
            r.weekendEntries.filter((e) => e.date).length,
          0,
        ),
        invoice_amount: grandTotal,
        period_from: periodFrom,
        period_to: periodTo,
        signature_name: signatureName,
        signature_date: signatureDate,
      };

      const { error } = await supabase.rpc("portal_submit_invoice", {
        p_token: token,
        p_month: month,
        p_year: year,
        p_payload: payload,
      });
      if (error) throw error;
      setSubmitted(true);
    } catch (err) {
      const friendly = {
        invalid_link:
          "This link is invalid or has been deactivated. Please contact your manager.",
        already_submitted:
          "An invoice for this month has already been submitted.",
        invalid_amount:
          "The total doesn't look right. Please check the amounts.",
        invalid_period: "Please check the month and year.",
      }[err.message];
      toast.error(
        "Submission failed: " +
          (friendly || err.message || "Please try again."),
      );
    }
    setSubmitting(false);
  };

  // ── Loading / error screens ───────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <p className="text-gray-400 text-sm">Loading…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3">
          <div className="text-4xl">⚠️</div>
          <h1 className="text-lg font-bold text-white">Link Invalid</h1>
          <p className="text-gray-400 text-sm">{error}</p>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4">
          <div className="text-5xl">✅</div>
          <h1 className="text-2xl font-bold text-white">Invoice Submitted</h1>
          <p className="text-gray-400">
            Thank you {staffData?.name || tokenData.staff_name}. Your invoice
            for {MONTHS[month]} {year} has been submitted to{" "}
            {CONFIG.companyName}. You will be contacted once it has been
            reviewed.
          </p>
          <p className="text-sm text-gray-500">You can close this window.</p>
        </div>
      </div>
    );
  }

  // ── Review screen ─────────────────────────────────────────────────────────
  if (showReview) {
    return (
      <div className="min-h-screen bg-gray-950 py-6 sm:py-10 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="text-center">
            <h1 className="text-xl font-bold text-white">
              Review Your Invoice
            </h1>
            <p className="text-gray-400 text-sm mt-1">
              {MONTHS[month]} {year} — {staffData?.name || tokenData.staff_name}
            </p>
          </div>

          {/* Routes summary */}
          {routeEntries.map((r, i) => (
            <div
              key={r.id}
              className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-gray-700 flex items-center justify-between">
                <p className="text-sm font-semibold text-white">
                  Route {i + 1}: {r.routeName}
                </p>
                <p className="text-sm font-bold text-green-400">
                  {fmt(routeTotal(r))}
                </p>
              </div>
              <div className="p-4 space-y-1">
                {(() => {
                  const start = periodFrom
                    ? new Date(periodFrom.replace(/-/g, "/"))
                    : null;
                  const end = periodTo
                    ? new Date(periodTo.replace(/-/g, "/"))
                    : null;
                  if (!start || !end) {
                    return Object.entries(r.dayEntries)
                      .sort(([a], [b]) => a.localeCompare(b))
                      .map(([date, amount]) => (
                        <div
                          key={date}
                          className="flex justify-between text-xs text-gray-300"
                        >
                          <span>
                            {new Date(
                              date.replace(/-/g, "/"),
                            ).toLocaleDateString("en-GB", {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                            })}
                          </span>
                          <span className="font-mono">
                            {fmt(parseFloat(amount))}
                          </span>
                        </div>
                      ));
                  }
                  const rows = [];
                  const cur = new Date(start);
                  while (cur <= end) {
                    const dow = cur.getDay();
                    if (dow >= 1 && dow <= 5) {
                      rows.push(
                        `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`,
                      );
                    }
                    cur.setDate(cur.getDate() + 1);
                  }
                  return (
                    <>
                      {rows.map((key) => {
                        const amount = r.dayEntries[key];
                        return (
                          <div
                            key={key}
                            className={`flex justify-between text-xs ${amount ? "text-gray-300" : "text-gray-600"}`}
                          >
                            <span>
                              {new Date(
                                key.replace(/-/g, "/"),
                              ).toLocaleDateString("en-GB", {
                                weekday: "short",
                                day: "numeric",
                                month: "short",
                              })}
                            </span>
                            <span className={amount ? "font-mono" : ""}>
                              {amount ? fmt(parseFloat(amount)) : "—"}
                            </span>
                          </div>
                        );
                      })}
                      {r.weekendEntries
                        .filter((e) => e.date && e.amount)
                        .map((e) => (
                          <div
                            key={e.id}
                            className="flex justify-between text-xs text-gray-300"
                          >
                            <span>
                              {new Date(
                                e.date.replace(/-/g, "/"),
                              ).toLocaleDateString("en-GB", {
                                weekday: "short",
                                day: "numeric",
                                month: "short",
                              })}{" "}
                              (weekend)
                            </span>
                            <span className="font-mono">
                              {fmt(parseFloat(e.amount))}
                            </span>
                          </div>
                        ))}
                    </>
                  );
                })()}
              </div>
            </div>
          ))}

          {/* Cover summary */}
          {coverEntries.length > 0 && (
            <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-700 flex items-center justify-between">
                <p className="text-sm font-semibold text-white">
                  Cover / Extra work
                </p>
                <p className="text-sm font-bold text-green-400">
                  {fmt(coverTotal)}
                </p>
              </div>
              <div className="p-4 space-y-1">
                {coverEntries.map((c) => (
                  <div
                    key={c.id}
                    className="flex justify-between text-xs text-gray-300 gap-4"
                  >
                    <span>
                      {c.description} —{" "}
                      {new Date(c.date).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                    <span className="font-mono flex-shrink-0">
                      {fmt(parseFloat(c.amount))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grand total */}
          <div className="bg-blue-900/30 border border-blue-700 rounded-xl p-4 flex items-center justify-between">
            <p className="text-white font-semibold">Total Invoice Amount</p>
            <p className="text-xl font-bold text-green-400">
              {fmt(grandTotal)}
            </p>
          </div>

          {/* Declaration summary */}
          <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 space-y-2 text-xs text-gray-300">
            <p>
              <span className="text-gray-500">Period:</span>{" "}
              {new Date(periodFrom).toLocaleDateString("en-GB")} –{" "}
              {new Date(periodTo).toLocaleDateString("en-GB")}
            </p>
            <p>
              <span className="text-gray-500">Signed by:</span> {signatureName}
            </p>
            <p>
              <span className="text-gray-500">Date:</span>{" "}
              {new Date(signatureDate).toLocaleDateString("en-GB")}
            </p>
          </div>

          <div className="flex gap-3 pb-10">
            <button
              onClick={() => setShowReview(false)}
              className="flex-1 py-3 rounded-lg border border-gray-600 text-gray-300 text-sm font-medium hover:bg-gray-800 transition-colors"
            >
              ← Back & Edit
            </button>
            <button
              onClick={submit}
              disabled={submitting}
              className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-lg transition-colors text-sm"
            >
              {submitting ? "Submitting…" : "✓ Confirm & Submit"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Main form ─────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-950 py-6 sm:py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-10">
        {/* Header */}
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white">
            {CONFIG.companyName}
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Invoice Submission Portal
          </p>
        </div>

        {/* Month selector */}
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
            Submitting invoice for
          </p>
          <div className="flex gap-3">
            <select
              className={inp}
              value={month}
              onChange={(e) => changeMonth(Number(e.target.value), year)}
            >
              {MONTHS.map((m, i) => (
                <option key={i} value={i}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className={inp}
              value={year}
              onChange={(e) => changeMonth(month, Number(e.target.value))}
            >
              {[2024, 2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          {pendingMonth && (
            <div className="mt-3 p-3 bg-amber-900/30 border border-amber-700 rounded-lg text-sm text-amber-300">
              <p>
                You&apos;ve entered {pendingMonth.count} day
                {pendingMonth.count !== 1 ? "s" : ""} in {enteredMonthName}.
                Changing to {MONTHS[pendingMonth.month]} {pendingMonth.year}{" "}
                clears {pendingMonth.count !== 1 ? "them" : "it"}.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button
                  type="button"
                  onClick={() =>
                    applyMonth(pendingMonth.month, pendingMonth.year)
                  }
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium"
                >
                  Change and clear
                </button>
                <button
                  type="button"
                  onClick={() => setPendingMonth(null)}
                  className="px-3 py-1.5 rounded-lg border border-gray-600 text-gray-300 hover:bg-gray-700 text-sm"
                >
                  Keep {MONTHS[month]}
                </button>
              </div>
            </div>
          )}
          {droppedDays.length > 0 && (
            <div className="mt-3 p-3 bg-amber-900/30 border border-amber-700 rounded-lg text-sm text-amber-300">
              {droppedDays.length} day{droppedDays.length !== 1 ? "s" : ""} on
              your claim {droppedDays.length !== 1 ? "weren't" : "wasn't"} in{" "}
              {MONTHS[month]} {year} ({droppedDays.map(shortDate).join(", ")})
              and {droppedDays.length !== 1 ? "have" : "has"} been taken off.
              Please enter the days you worked in {MONTHS[month]} below.
            </div>
          )}
          {alreadySubmitted && (
            <div className="mt-3 p-3 bg-amber-900/30 border border-amber-700 rounded-lg text-sm text-amber-400">
              ⚠ You have already submitted an invoice for {MONTHS[month]} {year}
              . Please contact your manager if you need to make changes.
            </div>
          )}
          {existingSubmission?.status === "recalled" && (
            <div className="mt-3 p-3 bg-purple-900/30 border border-purple-700 rounded-lg text-sm text-purple-400">
              ↩ Your {MONTHS[month]} {year} submission has been recalled by your
              manager. Please review and resubmit below.
              {existingSubmission.review_notes?.length > 0 && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs font-semibold text-purple-300">
                    Days to check:
                  </p>
                  {existingSubmission.review_notes.map((n) => (
                    <div
                      key={n.date}
                      className="rounded-md bg-gray-900/60 border border-purple-800 p-2 text-xs"
                    >
                      <div className="flex justify-between gap-2 text-white">
                        <span className="font-medium">
                          {n.date
                            ? new Date(n.date).toLocaleDateString("en-GB", {
                                weekday: "short",
                                day: "numeric",
                                month: "short",
                              })
                            : "No date given"}
                        </span>
                        <span className="text-gray-300">
                          You claimed{" "}
                          {n.claimed ? `£${Number(n.claimed).toFixed(2)}` : "—"}{" "}
                          · Our record{" "}
                          {n.recorded
                            ? `£${Number(n.recorded).toFixed(2)}`
                            : "—"}
                        </span>
                      </div>
                      {n.reason && (
                        <p className="text-purple-300 mt-1">{n.reason}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {!alreadySubmitted && (
          <>
            {/* Step 1 — Personal info */}
            <div>
              <SectionTitle
                step="1"
                title="Your Details"
                subtitle="Please confirm your information is correct"
              />
              <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
                <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                  <div>
                    <p className="text-xs text-gray-500 mb-0.5">Name</p>
                    <p className="text-sm font-medium text-white">
                      {staffData?.name || tokenData.staff_name}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-0.5">Role</p>
                    <p className="text-sm font-medium text-white">
                      {staffData ? formatRole(staffData.staff_type) : "—"}
                    </p>
                  </div>
                  {staffData?.phone && (
                    <div>
                      <p className="text-xs text-gray-500 mb-0.5">Phone</p>
                      <p className="text-sm font-medium text-white">
                        {staffData.phone}
                      </p>
                    </div>
                  )}
                  {staffData?.address && (
                    <div>
                      <p className="text-xs text-gray-500 mb-0.5">Address</p>
                      <p className="text-sm font-medium text-white">
                        {staffData.address}
                      </p>
                    </div>
                  )}
                </div>
                <p className="text-xs text-gray-500 border-t border-gray-700 pt-2 mt-3">
                  If any details are incorrect, please contact your manager
                  before submitting.
                </p>
              </div>
            </div>

            {/* Step 2 — Regular routes */}
            <div>
              <SectionTitle
                step="2"
                title="Regular Routes"
                subtitle="Enter each route you worked on. Click a day to enter your fare for that day — leave blank if you didn't work."
              />

              <div className="space-y-6">
                {routeEntries.map((route, routeIdx) => (
                  <div
                    key={route.id}
                    className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden"
                  >
                    {/* Route header */}
                    <div className="px-4 py-3 border-b border-gray-700 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-1">
                        <span className="text-xs text-gray-400 flex-shrink-0">
                          Route {routeIdx + 1}
                        </span>
                        <input
                          className={inpSm}
                          value={route.routeName}
                          onChange={(e) =>
                            updateRouteName(route.id, e.target.value)
                          }
                          placeholder="Route name or number e.g. Philpots Manor / 50540"
                        />
                      </div>
                      {routeEntries.length > 1 && (
                        <button
                          onClick={() => removeRoute(route.id)}
                          className="px-2 py-2 -my-2 text-xs text-red-400 hover:text-red-300 flex-shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    {/* Day grid by week */}
                    <div className="p-4 space-y-4">
                      {weeks.map((week) => {
                        const weekDays = monthDays.filter(
                          (d) => d.week === week,
                        );
                        return (
                          <div key={week}>
                            <p className="text-xs text-gray-500 mb-2">
                              Week {week}
                            </p>
                            <div className="grid grid-cols-5 gap-1">
                              {weekDays.map((day) => {
                                const val = route.dayEntries[day.date] || "";
                                return (
                                  <div
                                    key={day.date}
                                    className="space-y-1 min-w-0"
                                  >
                                    <p className="text-[10px] text-gray-400 text-center">
                                      {day.label
                                        .split(" ")
                                        .slice(0, 2)
                                        .join(" ")}
                                    </p>
                                    <div className="relative">
                                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500 text-xs">
                                        £
                                      </span>
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        step="0.01"
                                        className={`${inpSm} pl-5 text-center ${val ? "border-green-600 bg-green-900/10" : ""}`}
                                        value={val}
                                        onChange={(e) =>
                                          updateDayEntry(
                                            route.id,
                                            day.date,
                                            e.target.value,
                                          )
                                        }
                                        placeholder="0"
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}

                      {/* Weekend entries */}
                      {route.weekendEntries.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs text-gray-500">
                            Weekend / extra days
                          </p>
                          {route.weekendEntries.map((entry) => (
                            <div
                              key={entry.id}
                              className="flex items-center gap-2"
                            >
                              <input
                                type="date"
                                className={`${inpSm} flex-1`}
                                min={`${monthKey(month, year)}-01`}
                                max={`${monthKey(month, year)}-${new Date(year, month + 1, 0).getDate()}`}
                                value={entry.date}
                                onChange={(e) =>
                                  updateWeekendEntry(
                                    route.id,
                                    entry.id,
                                    "date",
                                    e.target.value,
                                  )
                                }
                              />
                              <div className="relative flex-1">
                                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500 text-xs">
                                  £
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="0.01"
                                  className={`${inpSm} pl-5`}
                                  value={entry.amount}
                                  onChange={(e) =>
                                    updateWeekendEntry(
                                      route.id,
                                      entry.id,
                                      "amount",
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Amount"
                                />
                              </div>
                              <button
                                onClick={() =>
                                  removeWeekendEntry(route.id, entry.id)
                                }
                                className="px-2 py-2 -my-2 text-xs text-red-400 hover:text-red-300 flex-shrink-0"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Route footer */}
                      <div className="flex items-center justify-between pt-2 border-t border-gray-700">
                        <button
                          onClick={() => addWeekendDay(route.id)}
                          className="py-2 -my-2 text-xs text-blue-400 hover:text-blue-300"
                        >
                          + Add weekend / extra day
                        </button>
                        <p className="text-sm font-semibold text-green-400">
                          Route total: {fmt(routeTotal(route))}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}

                <button
                  onClick={addRoute}
                  className="w-full py-3 border-2 border-dashed border-gray-600 rounded-xl text-sm text-gray-400 hover:border-blue-500 hover:text-blue-400 transition-colors"
                >
                  + Add another route
                </button>
              </div>
            </div>

            {/* Step 3 — Cover / extra work */}
            <div>
              <SectionTitle
                step="3"
                title="Cover & Extra Work"
                subtitle="Add any covering or extra jobs you did this month. Leave blank if none."
              />
              <div className="space-y-3">
                {coverEntries.map((c) => (
                  <div
                    key={c.id}
                    className="bg-gray-800/50 rounded-xl border border-gray-700 p-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                      <div>
                        <p className="text-xs text-gray-400 mb-1">Date</p>
                        <input
                          type="date"
                          className={inpSm}
                          min={`${monthKey(month, year)}-01`}
                          max={`${monthKey(month, year)}-${new Date(year, month + 1, 0).getDate()}`}
                          value={c.date}
                          onChange={(e) =>
                            updateCover(c.id, "date", e.target.value)
                          }
                        />
                      </div>
                      <div className="col-span-2">
                        <p className="text-xs text-gray-400 mb-1">
                          Description
                        </p>
                        <input
                          className={inpSm}
                          value={c.description}
                          onChange={(e) =>
                            updateCover(c.id, "description", e.target.value)
                          }
                          placeholder="e.g. Covered Route 50625 AM, Philpots Manor"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="relative flex-1 max-w-[140px]">
                        <p className="text-xs text-gray-400 mb-1">Amount</p>
                        <div className="relative">
                          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500 text-xs">
                            £
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            className={`${inpSm} pl-5`}
                            value={c.amount}
                            onChange={(e) =>
                              updateCover(c.id, "amount", e.target.value)
                            }
                            placeholder="0.00"
                          />
                        </div>
                      </div>
                      <button
                        onClick={() => removeCover(c.id)}
                        className="px-2 py-2 -my-2 text-xs text-red-400 hover:text-red-300 mt-4"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  onClick={addCover}
                  className="w-full py-3 border-2 border-dashed border-gray-600 rounded-xl text-sm text-gray-400 hover:border-blue-500 hover:text-blue-400 transition-colors"
                >
                  + Add cover / extra work entry
                </button>
              </div>
            </div>

            {/* Step 4 — Totals summary */}
            <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 space-y-2">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                Invoice summary
              </p>
              {routeEntries.map((r, i) => (
                <div
                  key={r.id}
                  className="flex justify-between text-sm text-gray-300"
                >
                  <span>
                    Route {i + 1}
                    {r.routeName ? ` — ${r.routeName}` : ""}
                  </span>
                  <span className="font-mono">{fmt(routeTotal(r))}</span>
                </div>
              ))}
              {coverEntries.length > 0 && (
                <div className="flex justify-between text-sm text-gray-300">
                  <span>Cover / extra work</span>
                  <span className="font-mono">{fmt(coverTotal)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-white border-t border-gray-600 pt-2 mt-2">
                <span>Total</span>
                <span className="text-green-400">{fmt(grandTotal)}</span>
              </div>
            </div>

            {/* Step 5 — Declaration */}
            <div>
              <SectionTitle step="4" title="Declaration" />
              <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 space-y-4">
                <div className="p-3 bg-gray-700/50 rounded-lg text-sm text-gray-300 leading-relaxed">
                  I confirm that the work I done for {CONFIG.companyName} is
                  self employment work/job and confirm that I am responsible to
                  pay my own tax and N.I contribution.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-gray-400 mb-1">
                      Period of work From{" "}
                      <span className="text-red-400">*</span>
                    </p>
                    <input
                      type="date"
                      className={inp}
                      value={periodFrom}
                      onChange={(e) => {
                        setPeriodTouched(true);
                        setPeriodFrom(e.target.value);
                      }}
                    />
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 mb-1">
                      To <span className="text-red-400">*</span>
                    </p>
                    <input
                      type="date"
                      className={inp}
                      value={periodTo}
                      onChange={(e) => {
                        setPeriodTouched(true);
                        setPeriodTo(e.target.value);
                      }}
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs text-gray-400 mb-1">Total Pay (£)</p>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-700 border border-gray-600 text-green-400 font-bold text-sm">
                    {fmt(grandTotal)}
                  </div>
                </div>

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={declarationAgreed}
                    onChange={(e) => setDeclarationAgreed(e.target.checked)}
                    className="w-5 h-5 mt-0.5 rounded accent-blue-500 flex-shrink-0"
                  />
                  <span className="text-sm text-gray-300">
                    I agree to the above declaration
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-gray-400 mb-1">
                      Print Name / Signature{" "}
                      <span className="text-red-400">*</span>
                    </p>
                    <input
                      className={inp}
                      value={signatureName}
                      onChange={(e) => setSignatureName(e.target.value)}
                      placeholder="Enter your name as signature"
                    />
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 mb-1">
                      Date <span className="text-red-400">*</span>
                    </p>
                    <input
                      type="date"
                      className={inp}
                      value={signatureDate}
                      onChange={(e) => setSignatureDate(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Review button */}
            <div className="flex flex-wrap justify-between items-center gap-3 pb-10">
              <p className="text-sm text-gray-400">
                Total:{" "}
                <span className="text-green-400 font-bold">
                  {fmt(grandTotal)}
                </span>
              </p>
              <button
                onClick={() => {
                  const err = validate();
                  if (err) {
                    toast.error(err);
                    return;
                  }
                  setShowReview(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="px-8 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition-colors text-sm"
              >
                Review Invoice →
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
