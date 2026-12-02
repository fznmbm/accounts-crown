import { useState, useEffect } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../context/ConfirmContext";
import { fmt, fmtD } from "../lib/utils";

const PLANS = ["trial", "starter", "standard", "pro", "owner"];
const STATUSES = ["active", "suspended", "expired"];

const STATUS_STYLE = {
  active: "chip-green",
  suspended: "chip-red",
  expired: "chip-amber",
};

const PLAN_STYLE = {
  trial: "chip-gray",
  starter: "chip-blue",
  standard: "chip-blue",
  pro: "chip-blue",
  owner: "chip-green",
};

const EMPTY = {
  client_name: "",
  licence_key: "",
  status: "active",
  plan: "standard",
  expires_at: "",
  domain: "",
  contact_email: "",
  notes: "",
};

// Paid add-ons. "steps" is the manual setup checklist (B2 receipt storage).
const ADDONS = [
  {
    key: "accounts",
    label: "Company Accounts",
    desc: "Expenses with receipts, VAT, director's loan, payroll, accountant pack.",
    steps: [
      {
        key: "bucket",
        label: "B2 bucket created",
        hint: "One private bucket for this client only.",
      },
      {
        key: "appkey",
        label: "B2 key created",
        hint: "Restricted to that one bucket, read and write.",
      },
      {
        key: "cors",
        label: "CORS set",
        hint: "Run set_cors.py with their bucket and site address.",
      },
      {
        key: "secrets",
        label: "Secrets added",
        hint: "In THEIR Supabase: B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_ENDPOINT, B2_REGION.",
      },
      {
        key: "function",
        label: "Function deployed",
        hint: "Deploy receipt-url to THEIR Supabase project.",
      },
    ],
  },
];

const ukDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB") : "");

// Short label for the table: "—", "Setup 3/5", "Connected ✓", "Test failed"
function addonSummary(l, a) {
  if (!l.features?.[a.key]) return null;
  const setup = l.addon_setup?.[a.key] || {};
  if (setup.connected === true)
    return { text: "Connected ✓", cls: "chip-green" };
  if (setup.connected === false)
    return { text: "Test failed", cls: "chip-red" };
  const done = a.steps.filter((s) => setup[s.key]).length;
  return { text: `Setup ${done}/${a.steps.length}`, cls: "chip-amber" };
}

function generateKey(name) {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "-")
    .slice(0, 12);
  const rand = Math.random().toString(36).substr(2, 6).toUpperCase();
  const year = new Date().getFullYear();
  return `${slug}-${year}-${rand}`;
}

export default function AdminLicences() {
  const [licences, setLicences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [addonsId, setAddonsId] = useState(null); // licence id with the Add-ons window open
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  const showConfirm = useConfirm();

  // Only the platform owner sees this page. The database (RLS policy
  // platform_admin_write) is what actually enforces it.
  const PLATFORM_ADMIN_ID = import.meta.env.VITE_PLATFORM_ADMIN_USER_ID;
  const isPlatformAdmin = !!PLATFORM_ADMIN_ID && user?.id === PLATFORM_ADMIN_ID;

  const loadLicences = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("licences")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      console.error("licences load failed:", error);
      toast.error("Licences didn't load. Refresh to try again.");
    }
    setLicences(data || []);
    setLoading(false);
  };

  useEffect(() => {
    if (isPlatformAdmin) loadLicences();
  }, [isPlatformAdmin]);

  // Runs one change. A change blocked by RLS returns no rows rather than an
  // error, so "0 rows" is treated as a failure too.
  const run = async (query, successMsg) => {
    const { data, error } = await query.select("id");
    if (error || !data?.length) {
      console.error("licence change failed:", error);
      toast.error(
        error
          ? `Not saved: ${error.message}`
          : "Not saved — you don't have permission.",
      );
      return false;
    }
    if (successMsg) toast.success(successMsg);
    await loadLicences();
    return true;
  };

  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const openAdd = () => {
    setForm(EMPTY);
    setEditing(null);
    setShowModal(true);
  };

  const openEdit = (l) => {
    setForm({ ...l });
    setEditing(l);
    setShowModal(true);
  };

  const close = () => {
    setShowModal(false);
    setEditing(null);
  };

  const save = async () => {
    if (!form.client_name || !form.licence_key) return;
    setSaving(true);
    const record = {
      ...form,
      id: editing?.id || `client-${Date.now()}`,
      created_at: editing?.created_at || Date.now(),
    };
    // Add-ons are changed only in the Add-ons window, never by this form
    delete record.features;
    delete record.addon_setup;
    const ok = editing
      ? await run(
          supabase.from("licences").update(record).eq("id", editing.id),
          "Licence updated.",
        )
      : await run(supabase.from("licences").insert(record), "Licence added.");
    setSaving(false);
    if (ok) close(); // on failure the form stays open with your changes
  };

  const suspend = async (id) => {
    const yes = await showConfirm({
      title: "Suspend this client?",
      message: "They will immediately lose access.",
      type: "danger",
      confirmLabel: "Suspend",
    });
    if (!yes) return;
    await run(
      supabase.from("licences").update({ status: "suspended" }).eq("id", id),
      "Client suspended.",
    );
  };

  const activate = async (id) => {
    await run(
      supabase.from("licences").update({ status: "active" }).eq("id", id),
      "Client activated.",
    );
  };

  const del = async (id) => {
    const yes = await showConfirm({
      title: "Delete this licence?",
      message: "This cannot be undone.",
      type: "danger",
      confirmLabel: "Delete",
    });
    if (!yes) return;
    await run(
      supabase.from("licences").delete().eq("id", id),
      "Licence deleted.",
    );
  };

  // ── Add-ons ───────────────────────────────────────────────────
  const addonLic = licences.find((l) => l.id === addonsId) || null;

  const toggleAddon = async (l, a) => {
    const on = !l.features?.[a.key];
    if (!on) {
      const yes = await showConfirm({
        title: `Switch off ${a.label}?`,
        message: `${l.client_name} will see it as a locked add-on next time they open the app. Their data is kept, just hidden — switching it back on brings everything back.`,
        type: "danger",
        confirmLabel: "Switch off",
      });
      if (!yes) return;
    }
    const setup = { ...(l.addon_setup || {}) };
    const mine = { ...(setup[a.key] || {}) };
    if (on && !mine.since) mine.since = new Date().toISOString().slice(0, 10);
    setup[a.key] = mine;
    setBusy(true);
    await run(
      supabase
        .from("licences")
        .update({
          features: { ...(l.features || {}), [a.key]: on },
          addon_setup: setup,
        })
        .eq("id", l.id),
      on
        ? `${a.label} switched on — they'll see it next time they open the app.`
        : `${a.label} switched off.`,
    );
    setBusy(false);
  };

  const toggleStep = async (l, a, step) => {
    const setup = { ...(l.addon_setup || {}) };
    const mine = { ...(setup[a.key] || {}) };
    mine[step] = !mine[step];
    setup[a.key] = mine;
    setBusy(true);
    await run(
      supabase.from("licences").update({ addon_setup: setup }).eq("id", l.id),
      null,
    );
    setBusy(false);
  };

  // Stats
  const active = licences.filter((l) => l.status === "active").length;
  const suspended = licences.filter((l) => l.status === "suspended").length;
  const expiringSoon = licences.filter((l) => {
    if (!l.expires_at || l.status !== "active") return false;
    const days = (new Date(l.expires_at) - new Date()) / 1000 / 60 / 60 / 24;
    return days > 0 && days < 30;
  }).length;

  // ── Not the platform owner ────────────────────────────────────
  if (!isPlatformAdmin) {
    return (
      <div className="min-h-full flex items-center justify-center p-4">
        <div className="card p-6 max-w-sm text-center space-y-2">
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">
            Not available
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Licence management is only available to the platform owner.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
              Licence Management
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Manage all client subscriptions
            </p>
          </div>
          <button className="btn-primary" onClick={openAdd}>
            + Add client
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          {[
            {
              label: "Total clients",
              value: licences.length,
              color: "text-gray-900 dark:text-gray-100",
            },
            {
              label: "Active",
              value: active,
              color: "text-green-700 dark:text-green-400",
            },
            {
              label: "Suspended",
              value: suspended,
              color: "text-red-600 dark:text-red-400",
            },
            {
              label: "Expiring soon",
              value: expiringSoon,
              color: "text-amber-600 dark:text-amber-400",
            },
          ].map((s) => (
            <div key={s.label} className="card p-4">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
                {s.label}
              </p>
              <p className={`text-3xl font-bold ${s.color}`}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Licences table */}
        <div className="card overflow-x-auto">
          {loading ? (
            <div className="text-center py-12 text-gray-400 dark:text-gray-500 text-sm">
              Loading…
            </div>
          ) : licences.length === 0 ? (
            <div className="text-center py-12 text-gray-400 dark:text-gray-500 text-sm">
              No licences yet. Add your first client.
            </div>
          ) : (
            <table className="min-w-full">
              <thead>
                <tr className="thead-row">
                  <th className="th">Client</th>
                  <th className="th">Licence key</th>
                  <th className="th">Plan</th>
                  <th className="th">Status</th>
                  <th className="th">Expires</th>
                  <th className="th">Add-ons</th>
                  <th className="th">Domain</th>
                  <th className="th">Contact</th>
                  <th className="th"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {licences.map((l) => {
                  const daysLeft = l.expires_at
                    ? Math.ceil(
                        (new Date(l.expires_at) - new Date()) /
                          1000 /
                          60 /
                          60 /
                          24,
                      )
                    : null;
                  const expiringSoon =
                    daysLeft !== null && daysLeft > 0 && daysLeft < 30;
                  return (
                    <tr key={l.id} className="tr">
                      <td className="td">
                        <p className="font-semibold text-gray-900 dark:text-gray-100">
                          {l.client_name}
                        </p>
                        {l.notes && (
                          <p className="muted truncate max-w-[160px]">
                            {l.notes}
                          </p>
                        )}
                      </td>
                      <td className="td">
                        <code className="text-xs bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 px-2 py-0.5 rounded font-mono">
                          {l.licence_key}
                        </code>
                      </td>
                      <td className="td">
                        <span className={PLAN_STYLE[l.plan] || "chip-gray"}>
                          {l.plan}
                        </span>
                      </td>
                      <td className="td">
                        <span className={STATUS_STYLE[l.status] || "chip-gray"}>
                          {l.status}
                        </span>
                      </td>
                      <td className="td">
                        {l.expires_at ? (
                          <div>
                            <p
                              className={`text-sm ${expiringSoon ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-gray-600 dark:text-gray-400"}`}
                            >
                              {new Date(l.expires_at).toLocaleDateString(
                                "en-GB",
                              )}
                            </p>
                            {daysLeft !== null && daysLeft > 0 && (
                              <p className="muted">{daysLeft}d left</p>
                            )}
                            {daysLeft !== null && daysLeft <= 0 && (
                              <p className="text-xs text-red-500">Expired</p>
                            )}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="td">
                        <button
                          className="flex flex-col items-start gap-1 text-left"
                          onClick={() => setAddonsId(l.id)}
                          title="Manage add-ons"
                        >
                          {ADDONS.map((a) => {
                            const sum = addonSummary(l, a);
                            return sum ? (
                              <span
                                key={a.key}
                                className="flex items-center gap-1 whitespace-nowrap"
                              >
                                <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                                  {a.label}
                                </span>
                                <span className={sum.cls}>{sum.text}</span>
                              </span>
                            ) : null;
                          })}
                          {!ADDONS.some((a) => l.features?.[a.key]) && (
                            <span className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
                              None · manage
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="td text-xs text-gray-500 dark:text-gray-400">
                        {l.domain || "—"}
                      </td>
                      <td className="td text-xs text-gray-500 dark:text-gray-400">
                        {l.contact_email || "—"}
                      </td>
                      <td className="td">
                        <div className="flex gap-1 flex-wrap">
                          <button
                            className="btn-ghost text-xs"
                            onClick={() => openEdit(l)}
                          >
                            Edit
                          </button>
                          <button
                            className="btn-ghost text-xs"
                            onClick={() => setAddonsId(l.id)}
                          >
                            Add-ons
                          </button>
                          {l.status === "active" ? (
                            <button
                              className="btn-ghost text-xs text-red-500 dark:text-red-400"
                              onClick={() => suspend(l.id)}
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              className="btn-ghost text-xs text-green-600 dark:text-green-400"
                              onClick={() => activate(l.id)}
                            >
                              Activate
                            </button>
                          )}
                          {l.plan !== "owner" && (
                            <button
                              className="btn-ghost text-xs text-red-500 dark:text-red-400"
                              onClick={() => del(l.id)}
                            >
                              Del
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add-ons window */}
      {addonLic && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setAddonsId(null)}
        >
          <div className="bg-white dark:bg-gray-800 rounded-t-2xl sm:rounded-2xl shadow-xl w-full max-w-lg border border-gray-100 dark:border-gray-700 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-700">
              <div>
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                  Add-ons
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {addonLic.client_name}
                </p>
              </div>
              <button
                onClick={() => setAddonsId(null)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-2xl leading-none px-2"
              >
                ×
              </button>
            </div>

            <div className="p-5 space-y-5">
              {ADDONS.map((a) => {
                const on = !!addonLic.features?.[a.key];
                const setup = addonLic.addon_setup?.[a.key] || {};
                const done = a.steps.filter((s) => setup[s.key]).length;
                return (
                  <div key={a.key} className="space-y-3">
                    {/* On / off */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-gray-100">
                          {a.label}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {a.desc}
                        </p>
                        {on && setup.since && (
                          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                            On since {ukDate(setup.since)}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        disabled={busy}
                        onClick={() => toggleAddon(addonLic, a)}
                        className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-green-600" : "bg-gray-300 dark:bg-gray-600"}`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`}
                        />
                      </button>
                    </div>

                    {/* Setup checklist */}
                    {on && (
                      <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Receipt storage setup
                          </p>
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {done}/{a.steps.length}
                          </span>
                        </div>
                        {a.steps.map((s) => (
                          <label
                            key={s.key}
                            className="flex items-start gap-3 py-1 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              className="mt-0.5 w-5 h-5 shrink-0"
                              checked={!!setup[s.key]}
                              disabled={busy}
                              onChange={() => toggleStep(addonLic, a, s.key)}
                            />
                            <span className="min-w-0">
                              <span className="block text-sm text-gray-800 dark:text-gray-200">
                                {s.label}
                              </span>
                              <span className="block text-xs text-gray-500 dark:text-gray-400 break-words">
                                {s.hint}
                              </span>
                            </span>
                          </label>
                        ))}

                        {/* Reported by their app automatically */}
                        <div className="pt-2 mt-1 border-t border-gray-100 dark:border-gray-700 text-sm">
                          {setup.connected === true ? (
                            <p className="text-green-700 dark:text-green-400 font-medium">
                              ✓ Connected
                              <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                                Their app confirmed receipts work ·{" "}
                                {ukDate(setup.checked_at)}
                              </span>
                            </p>
                          ) : setup.connected === false ? (
                            <p className="text-red-600 dark:text-red-400 font-medium">
                              ✗ Last test failed
                              <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                                {ukDate(setup.checked_at)} · check the steps
                                above, then open Settings in their app to test
                                again
                              </span>
                            </p>
                          ) : (
                            <p className="text-gray-500 dark:text-gray-400">
                              Not tested yet
                              <span className="block text-xs">
                                Ticks itself when their app first connects to
                                receipt storage.
                              </span>
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="px-5 pb-5">
              <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
                Changes reach their app next time it's opened or refreshed.
              </p>
              <button
                className="btn-secondary w-full sm:w-auto"
                onClick={() => setAddonsId(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && close()}
        >
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-lg border border-gray-100 dark:border-gray-700">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-700">
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                {editing ? "Edit client" : "Add new client"}
              </h2>
              <button
                onClick={close}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl"
              >
                ×
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="space-y-1">
                <label className="label">Client / company name *</label>
                <input
                  className="input"
                  value={form.client_name}
                  onChange={f("client_name")}
                  placeholder="ABC Transport Ltd"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="label">Licence key *</label>
                  <button
                    type="button"
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        licence_key: generateKey(p.client_name || "CLIENT"),
                      }))
                    }
                  >
                    Generate
                  </button>
                </div>
                <input
                  className="input font-mono"
                  value={form.licence_key}
                  onChange={f("licence_key")}
                  placeholder="AUTO-GENERATED"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="label">Plan</label>
                  <select
                    className="input"
                    value={form.plan}
                    onChange={f("plan")}
                  >
                    {PLANS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="label">Status</label>
                  <select
                    className="input"
                    value={form.status}
                    onChange={f("status")}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="label">Expires on</label>
                  <input
                    className="input"
                    type="date"
                    value={form.expires_at}
                    onChange={f("expires_at")}
                  />
                </div>
                <div className="space-y-1">
                  <label className="label">Domain</label>
                  <input
                    className="input"
                    value={form.domain}
                    onChange={f("domain")}
                    placeholder="app.theirdomain.co.uk"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="label">Contact email</label>
                <input
                  className="input"
                  type="email"
                  value={form.contact_email}
                  onChange={f("contact_email")}
                  placeholder="owner@theirdomain.co.uk"
                />
              </div>

              <div className="space-y-1">
                <label className="label">Notes</label>
                <textarea
                  className="input"
                  rows={2}
                  value={form.notes}
                  onChange={f("notes")}
                  placeholder="Payment notes, setup details…"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 pb-5">
              <button className="btn-secondary" onClick={close}>
                Cancel
              </button>
              <button className="btn-primary" onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save client"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
