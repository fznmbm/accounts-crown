import { useState } from "react";
import { useApp } from "../context/AppContext";
import PageHeader from "../components/PageHeader";
import Modal, { FormField, FormGrid, ModalFooter } from "../components/Modal";
import Badge from "../components/Badge";
import EmptyState from "../components/EmptyState";
import { toast } from "sonner";
import { useConfirm } from "../context/ConfirmContext";
import { uid, fmt } from "../lib/utils";
import DocumentUploader from "../components/DocumentUploader";
import NoteCount from "../components/NoteCount";

const TYPES = [
  { value: "driver", label: "Driver" },
  { value: "pa", label: "Passenger Assistant (PA)" },
  { value: "driver_pa", label: "Driver / PA" },
];
const EMPTY = {
  name: "",
  shortName: "",
  type: "driver",
  status: "active",
  phone: "",
  email: "",
  dateOfBirth: "",
  nationality: "",
  address: "",
  notes: "",
  documents: [],
};

export default function Staff() {
  const {
    staff,
    setStaff,
    payments,
    allocations,
    portalTokens,
    setPortalTokens,
    staffLicences,
    staffTraining,
    attendance = [],
    submissions = [],
    staffCharges = [],
    routes = [],
  } = useApp();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [search, setSearch] = useState("");
  const [typeF, setTypeF] = useState("all");

  const showConfirm = useConfirm();

  const f = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const getToken = (staffId) =>
    portalTokens.find((t) => t.staffId === staffId && t.active);

  const generateToken = async (s) => {
    const existing = getToken(s.id);
    if (existing) return existing;
    const newToken = {
      id: uid(),
      staffId: s.id,
      staffName: s.name,
      token: uid() + uid(),
      active: true,
      createdAt: Date.now(),
    };
    await setPortalTokens([...portalTokens, newToken]);
    return newToken;
  };

  const copyPortalLink = async (s) => {
    const token = await generateToken(s);
    const link = `${window.location.origin}/staff/${token.token}`;
    await navigator.clipboard.writeText(link);
    toast.success(
      `Portal link copied for ${s.name}. Send them this link — they can use it every month.`,
    );
  };

  const revokeToken = async (staffId) => {
    const s = staff.find((x) => x.id === staffId);
    const confirmed = await showConfirm({
      title: "Revoke portal link?",
      message: `${s?.name || "This driver"} will no longer be able to submit invoices until a new link is generated.`,
      type: "danger",
      confirmLabel: "Revoke",
    });
    if (!confirmed) return;
    setPortalTokens(
      portalTokens.map((t) =>
        t.staffId === staffId ? { ...t, active: false } : t,
      ),
    );
    toast.success("Portal link revoked.");
  };
  const open = () => {
    setForm(EMPTY);
    setEditing(null);
    setShowModal(true);
  };
  const edit = (s) => {
    setForm({ ...EMPTY, ...s });
    setEditing(s);
    setShowModal(true);
  };
  const close = () => {
    setShowModal(false);
    setEditing(null);
  };

  const save = async () => {
    if (!form.name?.trim()) {
      toast.error("Please fill in: Full name");
      return;
    }
    const record = {
      id: editing?.id || uid(),
      ...form,
      // no stray spaces before/after — names are matched on claims and lists
      name: (form.name || "").trim(),
      shortName: (form.shortName || "").trim(),
      createdAt: editing?.createdAt || Date.now(),
    };
    const saved = await setStaff(
      editing
        ? staff.map((s) => (s.id === editing.id ? record : s))
        : [...staff, record],
    );
    if (!saved) return; // save failed — keep the form open (P0-11f)
    toast.success(editing ? "Staff member updated." : "Staff member added.");
    close();
  };

  const del = async (id) => {
    const s = staff.find((x) => x.id === id);
    if (!s) return;

    // B-23: someone with history can't be deleted — their attendance,
    // allocations, payments and invoices would show as unknown staff.
    const count = (n, word) => (n ? `${n} ${word}${n !== 1 ? "s" : ""}` : "");
    const history = [
      count(
        attendance.filter((a) =>
          [
            a.driverId,
            a.paId,
            a.amDriverId,
            a.pmDriverId,
            a.amPaId,
            a.pmPaId,
          ].includes(id),
        ).length,
        "attendance day",
      ),
      count(
        allocations.filter(
          (a) =>
            a.regularStaffId === id ||
            a.paStaffId === id ||
            a.tempStaffId === id ||
            a.coverEntries?.some((c) => c.staffId === id),
        ).length,
        "allocation",
      ),
      count(payments.filter((p) => p.staffId === id).length, "payment"),
      count(submissions.filter((x) => x.staffId === id).length, "invoice"),
      count(staffCharges.filter((c) => c.staffId === id).length, "charge"),
    ].filter(Boolean);
    const onRoutes = routes
      .filter(
        (r) => r.active && (r.primaryDriverId === id || r.primaryPAId === id),
      )
      .map((r) => r.number);
    const routeNote = onRoutes.length
      ? ` They're still the regular on route${onRoutes.length !== 1 ? "s" : ""} ${onRoutes.join(", ")} — pick someone new on Routes.`
      : "";

    if (history.length) {
      const isActive = s.status === "active" || !s.status;
      const yes = await showConfirm({
        title: `${s.name} has history — mark as left instead?`,
        message: `They have ${history.join(", ")}. Deleting would leave those showing as unknown staff. Marking them as left sets them to Inactive and keeps everything already recorded.${isActive ? "" : " They're already inactive."}${routeNote}`,
        type: "warning",
        confirmLabel: isActive ? "Mark as left" : "OK",
      });
      if (yes && isActive) {
        setStaff(
          staff.map((x) => (x.id === id ? { ...x, status: "inactive" } : x)),
          { action: "update", id, label: `${s.name} marked as left` },
        );
        toast.success(`${s.name} marked as left.`);
      }
      return;
    }

    const confirmed = await showConfirm({
      title: `Remove ${s.name}?`,
      message: `This staff member will be permanently removed.${routeNote}`,
      type: "danger",
      confirmLabel: "Remove",
    });
    if (confirmed) {
      setStaff(
        staff.filter((x) => x.id !== id),
        {
          action: "delete",
          id,
          label: s.name,
        },
      );
      toast.success(`${s.name} removed.`);
    }
  };
  const totalPaid = (id) =>
    payments.filter((p) => p.staffId === id).reduce((s, p) => s + p.amount, 0);

  const getComplianceStatus = (staffId) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysUntil = (dateStr) => {
      if (!dateStr) return null;
      const d = new Date(dateStr);
      d.setHours(0, 0, 0, 0);
      return Math.floor((d - today) / 86400000);
    };
    const lics = staffLicences.filter((l) => l.staffId === staffId);
    const trns = staffTraining.filter((t) => t.staffId === staffId);
    const dates = [
      ...lics.flatMap((l) => [
        l.driverLicenceExpiry,
        l.vehicleLicenceExpiry,
        l.insuranceExpiry,
        l.motExpiry,
      ]),
      ...trns.map((t) => t.expiryDate),
    ].filter(Boolean);
    if (dates.length === 0) return null;
    const days = dates.map(daysUntil).filter((d) => d !== null);
    const worst = Math.min(...days);
    if (worst < 0) return "expired";
    if (worst <= 30) return "critical";
    if (worst <= 60) return "warning";
    return "ok";
  };

  const filtered = staff.filter((s) => {
    if (typeF !== "all" && s.type !== typeF) return false;
    if (search && !s.name.toLowerCase().includes(search.toLowerCase()))
      return false;
    return true;
  });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader
        title="Staff"
        subtitle={`${staff.length} member${staff.length !== 1 ? "s" : ""}`}
        actions={
          <button className="btn-primary" onClick={open}>
            + Add staff member
          </button>
        }
      />
      <div className="toolbar">
        <input
          className="input flex-1 min-w-0 sm:flex-none sm:w-52"
          placeholder="Search staff…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input w-44"
          value={typeF}
          onChange={(e) => setTypeF(e.target.value)}
        >
          <option value="all">All roles</option>
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div className="page-body !space-y-0">
        {filtered.length === 0 ? (
          <EmptyState
            icon="👤"
            title="No staff yet"
            description="Add your drivers and passenger assistants to start tracking payments."
            action={
              <button className="btn-primary" onClick={open}>
                Add first staff member
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((s) => (
              <div key={s.id} className="card p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 avatar text-base flex-shrink-0">
                      {s.name[0].toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          {s.name}
                        </p>
                        <NoteCount type="staff" item={s} />
                        {(() => {
                          const status = getComplianceStatus(s.id);
                          if (!status || status === "ok") return null;
                          return (
                            <span
                              title={
                                status === "expired"
                                  ? "Compliance expired"
                                  : status === "critical"
                                    ? "Expiring within 30 days"
                                    : "Expiring within 60 days"
                              }
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                status === "expired"
                                  ? "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400"
                                  : status === "critical"
                                    ? "bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400"
                                    : "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-500"
                              }`}
                            >
                              {status === "expired"
                                ? "⚠ Expired"
                                : status === "critical"
                                  ? "⚠ <30d"
                                  : "⚠ <60d"}
                            </span>
                          );
                        })()}
                      </div>
                      <Badge type={s.type} />
                    </div>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    <button
                      className="btn-ghost text-xs"
                      onClick={() => edit(s)}
                    >
                      Edit
                    </button>
                    <button
                      className="btn-ghost text-xs text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                      onClick={() => del(s.id)}
                    >
                      Del
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5 mb-4">
                  {s.shortName && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      🏷 {s.shortName}
                    </p>
                  )}
                  {/* Tap to call / email on phones */}
                  {s.phone && (
                    <a
                      href={`tel:${s.phone.replace(/\s+/g, "")}`}
                      className="block text-xs text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      📞 {s.phone}
                    </a>
                  )}
                  {s.email && (
                    <a
                      href={`mailto:${s.email}`}
                      className="block text-xs text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 break-all"
                    >
                      ✉ {s.email}
                    </a>
                  )}
                  {s.address && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      📍 {s.address}
                    </p>
                  )}
                  {s.dateOfBirth && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      🎂 {new Date(s.dateOfBirth).toLocaleDateString("en-GB")}
                    </p>
                  )}
                  {s.nationality && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      🌍 {s.nationality}
                    </p>
                  )}
                  {s.status && s.status !== "active" && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 font-medium capitalize">
                      ● {s.status}
                    </p>
                  )}
                  {s.notes && (
                    <p className="text-xs text-gray-400 dark:text-gray-500 italic">
                      {s.notes}
                    </p>
                  )}
                </div>
                <div className="border-t border-gray-100 dark:border-gray-700 pt-3 flex items-center justify-between">
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    All-time paid
                  </span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {fmt(totalPaid(s.id))}
                  </span>
                </div>
                <div className="border-t border-gray-100 dark:border-gray-700 pt-3 mt-3">
                  {(() => {
                    const token = getToken(s.id);
                    return token ? (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-green-500 flex-shrink-0" />
                          <span className="text-xs text-green-600 dark:text-green-400 font-medium">
                            Portal active
                          </span>
                        </div>
                        <div className="flex gap-1 -mr-2">
                          <button
                            className="btn-ghost text-xs text-blue-600 dark:text-blue-400"
                            onClick={() => copyPortalLink(s)}
                          >
                            Copy link
                          </button>
                          <button
                            className="btn-ghost text-xs text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                            onClick={() => revokeToken(s.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        className="w-full py-2 text-xs text-blue-600 dark:text-blue-400 hover:underline text-left"
                        onClick={() => copyPortalLink(s)}
                      >
                        🔗 Generate &amp; copy portal link
                      </button>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showModal && (
        <Modal
          title={editing ? "Edit staff member" : "Add staff member"}
          onClose={close}
          size="lg"
        >
          <div className="space-y-4">
            <FormGrid cols={2}>
              <FormField label="Full name *">
                <input
                  className="input"
                  value={form.name}
                  onChange={f("name")}
                  placeholder="John Smith"
                  autoFocus
                />
              </FormField>
              <FormField
                label="Short name"
                hint="Used in attendance grid e.g. John"
              >
                <input
                  className="input"
                  value={form.shortName}
                  onChange={f("shortName")}
                  placeholder="John"
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Role">
                <select
                  className="input"
                  value={form.type}
                  onChange={f("type")}
                >
                  {TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Status">
                <select
                  className="input"
                  value={form.status}
                  onChange={f("status")}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="suspended">Suspended</option>
                </select>
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Phone">
                <input
                  className="input"
                  value={form.phone}
                  onChange={f("phone")}
                  placeholder="07xxx xxxxxx"
                />
              </FormField>
              <FormField label="Email">
                <input
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={f("email")}
                  placeholder="john@example.com"
                />
              </FormField>
            </FormGrid>
            <FormGrid cols={2}>
              <FormField label="Date of birth">
                <input
                  className="input"
                  type="date"
                  value={form.dateOfBirth}
                  onChange={f("dateOfBirth")}
                />
              </FormField>
              <FormField label="Nationality">
                <input
                  className="input"
                  value={form.nationality}
                  onChange={f("nationality")}
                  placeholder="British"
                />
              </FormField>
            </FormGrid>
            <FormField label="Address">
              <input
                className="input"
                value={form.address}
                onChange={f("address")}
                placeholder="1 High Street, Crawley, RH10 1AA"
              />
            </FormField>
            <FormField label="Notes">
              <textarea
                className="input"
                rows={2}
                value={form.notes}
                onChange={f("notes")}
                placeholder="Routes, cover arrangements…"
              />
            </FormField>
            <div className="pt-2 border-t border-gray-100 dark:border-gray-700">
              <p className="label mb-2">📎 Documents</p>
              <DocumentUploader
                documents={form.documents || []}
                onChange={(docs) => setForm((p) => ({ ...p, documents: docs }))}
              />
            </div>
          </div>
          <ModalFooter>
            <button className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button className="btn-primary" onClick={save}>
              Save
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}

//test
