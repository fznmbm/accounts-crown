import { createContext, useContext, useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { supabase } from "../lib/supabase";
import { useAuth } from "./AuthContext";
import { setHolidayCalendar } from "../lib/allocationCalc";
import { tidyRunTimes } from "../lib/runTimes";

export const DEFAULT_SETTINGS = {
  companyName: "",
  logoUrl: "",
  address: "",
  phone: "",
  email: "",
  vatNumber: "",
  accountName: "",
  accountNo: "",
  sortCode: "",
  supplierNumber: "",
  vatRate: 20,
  cloudinaryCloudName: "",
  cloudinaryUploadPreset: "",
  licensingAuthorities: [
    "Crawley",
    "Mid Sussex",
    "Reigate & Banstead",
    "Horsham",
    "Worthing",
    "Adur",
    "Arun",
    "Chichester",
    "Eastbourne",
    "Hastings",
    "Lewes",
    "Rother",
    "Wealden",
    "Other",
  ],
  vehicleTypes: ["Saloon", "Estate", "MPV6", "MPV8", "WAV"],
  trainingTypes: [
    { name: "Safeguarding", renewalYears: 3 },
    { name: "Disability Awareness", renewalYears: 3 },
    { name: "Challenging Behaviour", renewalYears: 3 },
  ],
};

// ── camelCase ↔ snake_case mappers ──────────────────────────────────────────
const routeFromDb = (r) => ({
  id: r.id,
  number: r.number,
  name: r.name,
  poNumber: r.po_number,
  school: r.school,
  primaryDriverId: r.primary_driver_id,
  primaryPAId: r.primary_pa_id,
  dailyRate: r.daily_rate,
  driverDailyRate: r.driver_daily_rate,
  paDailyRate: r.pa_daily_rate ?? 0,
  paPayRate: r.pa_pay_rate ?? 0,
  active: r.active,
  suspended: r.suspended || false,
  operationalDays: r.operational_days || [1, 2, 3, 4, 5],
  rateBands: r.rate_bands || [],
  notes: r.notes,
  documents: r.documents || [],
  clientId: r.client_id || null,

  // First and last day the route runs — empty = no limit
  firstRunDay: r.first_run_day || "",
  lastRunDay: r.last_run_day || "",
  // Made by splitting another route: which one, and from when
  splitFromId: r.split_from_id || "",
  splitDate: r.split_date || "",
  // Different regular staff for the PM half, each half with its own pay
  splitStaff: r.split_staff || false,
  pmDriverId: r.pm_driver_id || "",
  pmPaId: r.pm_pa_id || "",
  amDriverRate: r.am_driver_rate ?? "",
  pmDriverRate: r.pm_driver_rate ?? "",
  amPaRate: r.am_pa_rate ?? "",
  pmPaRate: r.pm_pa_rate ?? "",
  // When and where it starts and finishes (null = not entered yet)
  runTimes: tidyRunTimes(r.run_times),
  // When the council booked it: "2026-08-20" or "2026-08-20T14:35"
  bookedOn: r.booked_on || "",
  createdAt: r.created_at,
});
const routeToDb = (r, uid) => ({
  id: r.id,
  user_id: uid,
  number: r.number,
  name: r.name,
  po_number: r.poNumber,
  school: r.school,
  primary_driver_id: r.primaryDriverId,
  primary_pa_id: r.primaryPAId,
  daily_rate: r.dailyRate,
  driver_daily_rate: r.driverDailyRate,
  pa_daily_rate: r.paDailyRate ?? 0,
  pa_pay_rate: r.paPayRate ?? 0,
  active: r.active,
  suspended: r.suspended || false,
  operational_days: r.operationalDays || [1, 2, 3, 4, 5],
  rate_bands: r.rateBands || [],
  notes: r.notes,
  documents: r.documents || [],
  client_id: r.clientId || null,

  first_run_day: r.firstRunDay || null,
  last_run_day: r.lastRunDay || null,
  split_from_id: r.splitFromId || null,
  split_date: r.splitDate || null,
  split_staff: !!r.splitStaff,
  pm_driver_id: r.splitStaff ? r.pmDriverId || null : null,
  pm_pa_id: r.splitStaff ? r.pmPaId || null : null,
  am_driver_rate:
    r.amDriverRate === "" || r.amDriverRate == null
      ? null
      : Number(r.amDriverRate),
  pm_driver_rate:
    r.pmDriverRate === "" || r.pmDriverRate == null
      ? null
      : Number(r.pmDriverRate),
  am_pa_rate:
    r.amPaRate === "" || r.amPaRate == null ? null : Number(r.amPaRate),
  pm_pa_rate:
    r.pmPaRate === "" || r.pmPaRate == null ? null : Number(r.pmPaRate),
  run_times: tidyRunTimes(r.runTimes),
  booked_on: r.bookedOn || null,
  created_at: r.createdAt,
});

const invoiceFromDb = (x) => ({
  id: x.id,
  invoiceNumber: x.invoice_number,
  poNumber: x.po_number,
  invoiceDate: x.invoice_date,
  month: x.month,
  year: x.year,
  routeNumber: x.route_number,
  routeName: x.route_name,
  daysWorked: x.days_worked,
  unitPrice: x.unit_price,
  netTotal: x.net_total,
  vat: x.vat,
  total: x.total,
  status: x.status,
  paidAmount: x.paid_amount,
  remittanceId: x.remittance_id,
  fileName: x.file_name,
  isRevised: x.is_revised || false,
  revisedBy: x.revised_by || null,
  revisionNote: x.revision_note || "",
  originalInvoiceId: x.original_invoice_id || null,
  createdAt: x.created_at,
  notes: x.notes || "",
  // Each line of the invoice (driver, PA, price change…), when known
  lines: x.lines || [],
  // Credit notes: stored since 30 Nov 2026; older rows recognised by a
  // CN- number or a negative total
  type:
    x.type && x.type !== "invoice"
      ? x.type
      : /^CN-/i.test(x.invoice_number || "") || Number(x.total) < 0
        ? "credit_note"
        : "invoice",
  clientId: x.client_id || null,
});
const invoiceToDb = (x, uid) => ({
  id: x.id,
  user_id: uid,
  invoice_number: x.invoiceNumber,
  po_number: x.poNumber,
  invoice_date: x.invoiceDate,
  month: x.month,
  year: x.year,
  route_number: x.routeNumber,
  route_name: x.routeName,
  days_worked: x.daysWorked,
  unit_price: x.unitPrice,
  net_total: x.netTotal,
  vat: x.vat,
  total: x.total,
  status: x.status,
  paid_amount: x.paidAmount,
  remittance_id: x.remittanceId,
  file_name: x.fileName,
  is_revised: x.isRevised || false,
  revised_by: x.revisedBy || null,
  revision_note: x.revisionNote || "",
  original_invoice_id: x.originalInvoiceId || null,
  created_at: x.createdAt,
  notes: x.notes || "",
  lines: x.lines?.length ? x.lines : null,
  type: x.type || "invoice",
  client_id: x.clientId || null,
});

const staffFromDb = (s) => ({
  id: s.id,
  name: s.name,
  shortName: s.short_name || "",
  type: s.type,
  phone: s.phone,
  email: s.email,
  dateOfBirth: s.date_of_birth || "",
  nationality: s.nationality || "",
  status: s.status || "active",
  address: s.address || "",
  bankName: s.bank_name,
  accountNo: s.account_no,
  sortCode: s.sort_code,
  notes: s.notes,
  documents: s.documents || [],
  createdAt: s.created_at,
});
const staffToDb = (s, uid) => ({
  id: s.id,
  user_id: uid,
  name: s.name,
  short_name: s.shortName || null,
  type: s.type || null,
  phone: s.phone || null,
  email: s.email || null,
  date_of_birth: s.dateOfBirth || null,
  nationality: s.nationality || null,
  status: s.status || "active",
  address: s.address || null,
  bank_name: s.bankName || null,
  account_no: s.accountNo || null,
  sort_code: s.sortCode || null,
  notes: s.notes || null,
  documents: s.documents || [],
  created_at: s.createdAt,
});

const paymentFromDb = (p) => ({
  id: p.id,
  staffId: p.staff_id,
  amount: p.amount,
  date: p.date,
  type: p.type,
  month: p.month,
  year: p.year,
  reference: p.reference,
  notes: p.notes,
  allocationIds: p.allocation_ids || [],
  periodMonth: p.period_month ?? null,
  periodYear: p.period_year ?? null,
  isExternal: p.is_external || false,
  externalName: p.external_name || "",
  createdAt: p.created_at,
});
const paymentToDb = (p, uid) => ({
  id: p.id,
  user_id: uid,
  staff_id: p.staffId,
  amount: p.amount,
  date: p.date,
  type: p.type,
  month: p.month,
  year: p.year,
  reference: p.reference,
  notes: p.notes,
  allocation_ids: p.allocationIds || [],
  period_month: p.periodMonth ?? null,
  period_year: p.periodYear ?? null,
  is_external: p.isExternal || false,
  external_name: p.externalName || null,
  created_at: p.createdAt,
});

const remittanceFromDb = (r) => ({
  id: r.id,
  paymentNumber: r.payment_number,
  total: r.total,
  paymentDate: r.payment_date,
  items: r.items,
  fileName: r.file_name,
  createdAt: r.created_at,
});
const remittanceToDb = (r, uid) => ({
  id: r.id,
  user_id: uid,
  payment_number: r.paymentNumber,
  total: r.total,
  payment_date: r.paymentDate,
  items: r.items,
  file_name: r.fileName,
  created_at: r.createdAt,
});

// add after the remittanceToDb line
const allocationFromDb = (a) => ({
  id: a.id,
  routeId: a.route_id,
  routeNumber: a.route_number,
  routeName: a.route_name,
  month: a.month,
  year: a.year,
  totalDays: a.total_days,
  regularStaffId: a.regular_staff_id,
  regularDays: a.regular_days,
  regularRate: a.regular_rate,
  regularAmount: a.regular_amount,
  tempStaffId: a.temp_staff_id,
  tempStaffName: a.temp_staff_name,
  tempDays: a.temp_days,
  tempRate: a.temp_rate,
  tempAmount: a.temp_amount,
  coverEntries: a.cover_entries || [],
  absenceReason: a.absence_reason || "",
  notes: a.notes,
  paStaffId: a.pa_staff_id || null,
  paStaffName: a.pa_staff_name || "",
  paDays: a.pa_days || 0,
  paRate: a.pa_rate || 0,
  paAmount: a.pa_amount || 0,
  additiveEntries: a.additive_entries || [],
  hasRateSplit: a.has_rate_split || false,
  createdAt: a.created_at,
});
const allocationToDb = (a, uid) => ({
  id: a.id,
  user_id: uid,
  route_id: a.routeId,
  route_number: a.routeNumber,
  route_name: a.routeName,
  month: a.month,
  year: a.year,
  total_days: a.totalDays,
  regular_staff_id: a.regularStaffId,
  regular_days: a.regularDays,
  regular_rate: a.regularRate,
  regular_amount: a.regularAmount,
  temp_staff_id: a.tempStaffId,
  temp_staff_name: a.tempStaffName,
  temp_days: a.tempDays,
  temp_rate: a.tempRate,
  temp_amount: a.tempAmount,
  cover_entries: a.coverEntries || [],
  absence_reason: a.absenceReason || "",
  notes: a.notes,
  pa_staff_id: a.paStaffId || null,
  pa_staff_name: a.paStaffName || null,
  pa_days: a.paDays || 0,
  pa_rate: a.paRate || 0,
  pa_amount: a.paAmount || 0,
  additive_entries: a.additiveEntries || [],
  has_rate_split: a.hasRateSplit || false,
  created_at: a.createdAt,
});

const childFromDb = (c) => ({
  id: c.id,
  routeId: c.route_id,
  routeNumber: c.route_number,
  firstName: c.first_name,
  lastName: c.last_name,
  dateOfBirth: c.date_of_birth,
  schoolName: c.school_name,
  schoolAddress: c.school_address,
  travelDays: c.travel_days || [1, 2, 3, 4, 5],
  amPickupTime: c.am_pickup_time,
  pmPickupTime: c.pm_pickup_time,
  pickupAddresses: c.pickup_addresses || [],
  dropoffAddress: c.dropoff_address,
  amOnly: c.am_only || false,
  pmOnly: c.pm_only || false,
  afterschoolClubs: c.afterschool_clubs || [],
  requiresPA: c.requires_pa || false,
  paRequirements: c.pa_requirements,
  parentContacts: c.parent_contacts || [],
  carePlanNotes: c.care_plan_notes,
  medicalNotes: c.medical_notes,
  status: c.status || "active",
  startDate: c.start_date,
  endDate: c.end_date,
  notes: c.notes,
  createdAt: c.created_at,
});

const childToDb = (c, uid) => ({
  id: c.id,
  user_id: uid,
  route_id: c.routeId,
  route_number: c.routeNumber,
  first_name: c.firstName,
  last_name: c.lastName,
  date_of_birth: c.dateOfBirth,
  school_name: c.schoolName,
  school_address: c.schoolAddress,
  travel_days: c.travelDays || [1, 2, 3, 4, 5],
  am_pickup_time: c.amPickupTime,
  pm_pickup_time: c.pmPickupTime,
  pickup_addresses: c.pickupAddresses || [],
  dropoff_address: c.dropoffAddress,
  am_only: c.amOnly || false,
  pm_only: c.pmOnly || false,
  afterschool_clubs: c.afterschoolClubs || [],
  requires_pa: c.requiresPA || false,
  pa_requirements: c.paRequirements,
  parent_contacts: c.parentContacts || [],
  care_plan_notes: c.carePlanNotes,
  medical_notes: c.medicalNotes,
  status: c.status || "active",
  start_date: c.startDate,
  end_date: c.endDate,
  notes: c.notes,
  created_at: c.createdAt,
});

const attendanceFromDb = (a) => ({
  id: a.id,
  month: a.month,
  year: a.year,
  date: a.date,
  routeId: a.route_id,
  routeNumber: a.route_number,
  status: a.status || "ran",
  daysValue: a.days_value ?? 1,
  isSplitRun: a.is_split_run || false,
  // Pay recorded on the day for covers / external staff
  payRates: a.pay_rates || null,
  // Weekday band set by hand for this day: a band id, "none" or ""
  rateBand: a.rate_band || "",
  // A half day: "am" or "pm", or "" when nobody has said
  halfDay: a.half_day || "",
  amDriverId: a.am_driver_id,
  amDriverName: a.am_driver_name,
  pmDriverId: a.pm_driver_id,
  pmDriverName: a.pm_driver_name,
  amPaId: a.am_pa_id || null,
  amPaName: a.am_pa_name || null,
  pmPaId: a.pm_pa_id || null,
  pmPaName: a.pm_pa_name || null,
  driverId: a.driver_id,
  driverName: a.driver_name,
  isCoverDriver: a.is_cover_driver || false,
  isExternalDriver: a.is_external_driver || false,
  externalDriverName: a.external_driver_name || "",
  isExternalPA: a.is_external_pa || false,
  externalPAName: a.external_pa_name || "",
  paId: a.pa_id,
  paName: a.pa_name,
  isCoverPA: a.is_cover_pa || false,
  childrenAttendance: a.children_attendance || [],
  noRunReason: a.no_run_reason,
  notes: a.notes,

  createdAt: a.created_at,
});

const attendanceToDb = (a, uid) => ({
  id: a.id,
  user_id: uid,
  month: a.month,
  year: a.year,
  date: a.date,
  route_id: a.routeId,
  route_number: a.routeNumber,
  status: a.status || "ran",
  days_value: a.daysValue ?? 1,
  is_split_run: a.isSplitRun || false,
  pay_rates: a.payRates && Object.keys(a.payRates).length ? a.payRates : null,
  rate_band: a.rateBand || null,
  half_day: a.status === "half_day" ? a.halfDay || null : null,
  am_driver_id: a.amDriverId || null,
  am_driver_name: a.amDriverName || null,
  pm_driver_id: a.pmDriverId || null,
  pm_driver_name: a.pmDriverName || null,
  am_pa_id: a.amPaId || null,
  am_pa_name: a.amPaName || null,
  pm_pa_id: a.pmPaId || null,
  pm_pa_name: a.pmPaName || null,
  driver_id: a.driverId,
  driver_name: a.driverName,
  is_cover_driver: a.isCoverDriver || false,
  is_external_driver: a.isExternalDriver || false,
  external_driver_name: a.externalDriverName || null,
  is_external_pa: a.isExternalPA || false,
  external_pa_name: a.externalPAName || null,
  pa_id: a.paId,
  pa_name: a.paName,
  is_cover_pa: a.isCoverPA || false,
  children_attendance: a.childrenAttendance || [],
  no_run_reason: a.noRunReason,
  notes: a.notes,

  created_at: a.createdAt,
});

const holidayFromDb = (h) => ({
  id: h.id,
  date: h.date,
  label: h.label,
  type: h.type || "school_holiday",
  allRoutes: h.all_routes ?? true,
  routeIds: h.route_ids || [],
  month: h.month,
  year: h.year,
  createdAt: h.created_at,
});

const holidayToDb = (h, uid) => ({
  id: h.id,
  user_id: uid,
  date: h.date,
  label: h.label,
  type: h.type || "school_holiday",
  all_routes: h.allRoutes ?? true,
  route_ids: h.routeIds || [],
  month: h.month,
  year: h.year,
  created_at: h.createdAt,
});

const poHistoryFromDb = (p) => ({
  id: p.id,
  routeId: p.route_id,
  routeNumber: p.route_number,
  poNumber: p.po_number,
  startDate: p.start_date,
  endDate: p.end_date,
  notes: p.notes,
  createdAt: p.created_at,
});
const poHistoryToDb = (p, uid) => ({
  id: p.id,
  user_id: uid,
  route_id: p.routeId,
  route_number: p.routeNumber,
  po_number: p.poNumber,
  start_date: p.startDate,
  end_date: p.endDate,
  notes: p.notes,
  created_at: p.createdAt,
});

const auditFromDb = (a) => ({
  id: a.id,
  action: a.action,
  entity: a.entity,
  entityId: a.entity_id,
  entityLabel: a.entity_label,
  changes: a.changes,
  createdAt: a.created_at,
});

const auditToDb = (a, uid) => ({
  id: a.id,
  user_id: uid,
  action: a.action,
  entity: a.entity,
  entity_id: a.entityId,
  entity_label: a.entityLabel,
  changes: a.changes,
  created_at: a.createdAt,
});

// ── New table mappers ────────────────────────────────────────────────────────
const staffLicenceFromDb = (l) => ({
  id: l.id,
  staffId: l.staff_id,
  authority: l.authority,
  driverLicenceNumber: l.driver_licence_number,
  driverLicenceExpiry: l.driver_licence_expiry,
  vehicleMake: l.vehicle_make,
  vehicleModel: l.vehicle_model,
  vehicleColour: l.vehicle_colour,
  vehicleType: l.vehicle_type || "",
  vehicleRegistration: l.vehicle_registration,
  vehicleLicenceNumber: l.vehicle_licence_number,
  vehicleLicenceExpiry: l.vehicle_licence_expiry,
  insuranceExpiry: l.insurance_expiry,
  motExpiry: l.mot_expiry,
  // The days they started using this one, for drivers with several
  usedFrom: l.used_from || [],
  documents: l.documents || [],
  notes: l.notes,
  createdAt: l.created_at,
});
const staffLicenceToDb = (l, uid) => ({
  id: l.id,
  user_id: uid,
  staff_id: l.staffId,
  authority: l.authority,
  driver_licence_number: l.driverLicenceNumber,
  driver_licence_expiry: l.driverLicenceExpiry || null,
  vehicle_make: l.vehicleMake,
  vehicle_model: l.vehicleModel,
  vehicle_colour: l.vehicleColour,
  vehicle_type: l.vehicleType || "",
  vehicle_registration: l.vehicleRegistration,
  vehicle_licence_number: l.vehicleLicenceNumber,
  vehicle_licence_expiry: l.vehicleLicenceExpiry || null,
  insurance_expiry: l.insuranceExpiry || null,
  mot_expiry: l.motExpiry || null,
  used_from: l.usedFrom || [],
  documents: l.documents || [],
  notes: l.notes,
  created_at: l.createdAt,
});

const staffTrainingFromDb = (t) => ({
  id: t.id,
  staffId: t.staff_id,
  trainingType: t.training_type,
  renewalYears: t.renewal_years ?? 3,
  completedDate: t.completed_date,
  expiryDate: t.expiry_date,
  certificateUrl: t.certificate_url,
  notes: t.notes,
  createdAt: t.created_at,
});
const staffTrainingToDb = (t, uid) => ({
  id: t.id,
  user_id: uid,
  staff_id: t.staffId,
  training_type: t.trainingType,
  renewal_years: t.renewalYears ?? 3,
  completed_date: t.completedDate,
  expiry_date: t.expiryDate,
  certificate_url: t.certificateUrl || null,
  notes: t.notes,
  created_at: t.createdAt,
});

const portalTokenFromDb = (t) => ({
  id: t.id,
  staffId: t.staff_id,
  staffName: t.staff_name,
  token: t.token,
  active: t.active,
  createdAt: t.created_at,
});
const portalTokenToDb = (t, uid) => ({
  id: t.id,
  user_id: uid,
  staff_id: t.staffId,
  staff_name: t.staffName,
  token: t.token,
  active: t.active,
  created_at: t.createdAt,
});

const submissionFromDb = (s) => ({
  id: s.id,
  tokenId: s.token_id,
  staffId: s.staff_id,
  staffName: s.staff_name,
  month: s.month,
  year: s.year,
  routeEntries: s.route_entries || [],
  coverEntries: s.cover_entries || [],
  daysConfirmed: s.days_confirmed,
  invoiceNumber: s.invoice_number,
  invoiceAmount: s.invoice_amount,
  periodFrom: s.period_from,
  periodTo: s.period_to,
  signatureName: s.signature_name,
  signatureDate: s.signature_date,
  notes: s.notes,
  status: s.status || "submitted",
  submittedAt: s.submitted_at,
  approvedAt: s.approved_at,
  paymentId: s.payment_id,
  officeDetails: s.office_details || null,
  // Disputed days sent back to the staff member, with the office's reasons
  reviewNotes: s.review_notes || null,
  createdAt: s.created_at,
});
const submissionToDb = (s, uid) => ({
  id: s.id,
  user_id: uid,
  token_id: s.tokenId,
  staff_id: s.staffId,
  staff_name: s.staffName,
  month: s.month,
  year: s.year,
  route_entries: s.routeEntries || [],
  cover_entries: s.coverEntries || [],
  days_confirmed: s.daysConfirmed,
  invoice_number: s.invoiceNumber,
  invoice_amount: s.invoiceAmount,
  period_from: s.periodFrom || null,
  period_to: s.periodTo || null,
  signature_name: s.signatureName || null,
  signature_date: s.signatureDate || null,
  notes: s.notes,
  status: s.status || "submitted",
  submitted_at: s.submittedAt,
  approved_at: s.approvedAt,
  payment_id: s.paymentId,
  office_details: s.officeDetails || null,
  review_notes: s.reviewNotes || null,
  created_at: s.createdAt,
});

const applicationFromDb = (a) => ({
  id: a.id,
  targetUserId: a.target_user_id,
  positionType: a.position_type,
  fullName: a.full_name,
  email: a.email,
  phone: a.phone,
  currentAddress: a.current_address,
  previousAddress: a.previous_address,
  niNumber: a.ni_number,
  nationality: a.nationality,
  hasUkDrivingLicence: a.has_uk_driving_licence || false,
  requiresWorkPermit: a.requires_work_permit || false,
  workPermitNumber: a.work_permit_number,
  workPermitDocUrl: a.work_permit_doc_url,
  hasConvictions: a.has_convictions || false,
  convictionDetails: a.conviction_details,
  dbsRegistered: a.dbs_registered || false,
  dbsName: a.dbs_name,
  dbsDob: a.dbs_dob,
  dbsCertNumber: a.dbs_cert_number,
  dbsUpdateId: a.dbs_update_id,
  applicantRefs: a.applicant_refs || [],
  declarationAgreed: a.declaration_agreed || false,
  declarationName: a.declaration_name,
  declarationDate: a.declaration_date,
  status: a.status || "pending",
  adminNotes: a.admin_notes,
  createdAt: a.created_at,
});
const applicationToDb = (a, uid) => ({
  id: a.id,
  target_user_id: uid,
  position_type: a.positionType,
  full_name: a.fullName,
  email: a.email,
  phone: a.phone,
  current_address: a.currentAddress,
  previous_address: a.previousAddress,
  ni_number: a.niNumber,
  nationality: a.nationality,
  has_uk_driving_licence: a.hasUkDrivingLicence || false,
  requires_work_permit: a.requiresWorkPermit || false,
  work_permit_number: a.workPermitNumber || null,
  work_permit_doc_url: a.workPermitDocUrl || null,
  has_convictions: a.hasConvictions || false,
  conviction_details: a.convictionDetails || null,
  dbs_registered: a.dbsRegistered || false,
  dbs_name: a.dbsName || null,
  dbs_dob: a.dbsDob || null,
  dbs_cert_number: a.dbsCertNumber || null,
  dbs_update_id: a.dbsUpdateId || null,
  applicant_refs: a.applicantRefs || [],
  declaration_agreed: a.declarationAgreed || false,
  declaration_name: a.declarationName || null,
  declaration_date: a.declarationDate || null,
  status: a.status || "pending",
  admin_notes: a.adminNotes || null,
  created_at: a.createdAt,
});

const billingRecipientFromDb = (r) => ({
  id: r.id,
  name: r.name,
  shortName: r.short_name || "",
  address: r.address || "",
  email: r.email || "",
  phone: r.phone || "",
  supplierRef: r.supplier_ref || "",
  isDefault: r.is_default || false,
  active: r.active ?? true,
  lastInvoiceNumber: r.last_invoice_number || 0,
  notes: r.notes || "",
  createdAt: r.created_at,
});
const billingRecipientToDb = (r, uid) => ({
  id: r.id,
  owner_user_id: uid,
  name: r.name,
  short_name: r.shortName || "",
  address: r.address || "",
  email: r.email || "",
  phone: r.phone || "",
  supplier_ref: r.supplierRef || "",
  is_default: r.isDefault || false,
  active: r.active ?? true,
  last_invoice_number: r.lastInvoiceNumber || 0,
  notes: r.notes || "",
  created_at: r.createdAt,
});

// Money a staff member owes back (training, badge renewal, DBS…), taken off
// a future payment. A charge spread over several months = one row per month,
// linked by groupId.
const staffChargeFromDb = (c) => ({
  id: c.id,
  staffId: c.staff_id || null,
  staffName: c.staff_name || "",
  isExternal: c.is_external || false,
  chargeDate: c.charge_date,
  category: c.category || "other",
  description: c.description || "",
  amount: Number(c.amount) || 0,
  deductMonth: c.deduct_month,
  deductYear: c.deduct_year,
  groupId: c.group_id || null,
  instalmentNo: c.instalment_no || 1,
  instalments: c.instalments || 1,
  status: c.status || "outstanding",
  paymentId: c.payment_id || null,
  notes: c.notes || "",
  createdAt: c.created_at,
});
const staffChargeToDb = (c, uid) => ({
  id: c.id,
  user_id: uid,
  staff_id: c.staffId || null,
  staff_name: c.staffName || "",
  is_external: c.isExternal || false,
  charge_date: c.chargeDate || null,
  category: c.category || "other",
  description: c.description || null,
  amount: Number(c.amount) || 0,
  deduct_month: c.deductMonth,
  deduct_year: c.deductYear,
  group_id: c.groupId || null,
  instalment_no: c.instalmentNo || 1,
  instalments: c.instalments || 1,
  status: c.status || "outstanding",
  payment_id: c.paymentId || null,
  notes: c.notes || null,
  created_at: c.createdAt || Date.now(),
});

// A route + month that can't be invoiced yet (no PO, PO expired, rate change,
// query with WSCC…). Released once the invoice has been raised.
const invoiceHoldFromDb = (h) => ({
  id: h.id,
  routeId: h.route_id,
  routeNumber: h.route_number || "",
  routeName: h.route_name || "",
  month: h.month,
  year: h.year,
  reason: h.reason || "no_po",
  note: h.note || "",
  expectedDate: h.expected_date || "",
  chaser: h.chaser || "",
  dayRate: h.day_rate != null ? Number(h.day_rate) : null,
  paDayRate: h.pa_day_rate != null ? Number(h.pa_day_rate) : null,
  status: h.status || "on_hold",
  releasedAt: h.released_at || null,
  invoiceId: h.invoice_id || null,
  createdAt: h.created_at,
});
const invoiceHoldToDb = (h, uid) => ({
  id: h.id,
  user_id: uid,
  route_id: h.routeId,
  route_number: h.routeNumber || null,
  route_name: h.routeName || null,
  month: h.month,
  year: h.year,
  reason: h.reason || "no_po",
  note: h.note || null,
  expected_date: h.expectedDate || null,
  chaser: h.chaser || null,
  day_rate: h.dayRate === "" || h.dayRate == null ? null : Number(h.dayRate),
  pa_day_rate:
    h.paDayRate === "" || h.paDayRate == null ? null : Number(h.paDayRate),
  status: h.status || "on_hold",
  released_at: h.releasedAt || null,
  invoice_id: h.invoiceId || null,
  created_at: h.createdAt || Date.now(),
});

// A time-sensitive note: for one month, pinned (every month until resolved
// or an end month), or general. Linked to routes, staff, invoices, payments
// or submissions.
const noteFromDb = (n) => ({
  id: n.id,
  body: n.body || "",
  links: Array.isArray(n.links) ? n.links : [],
  scope: n.scope || "month",
  month: n.month ?? null,
  year: n.year ?? null,
  endMonth: n.end_month ?? null,
  endYear: n.end_year ?? null,
  category: n.category || "other",
  priority: n.priority || "normal",
  status: n.status || "open",
  resolvedAt: n.resolved_at || null,
  resolvedBy: n.resolved_by || "",
  remindOn: n.remind_on || "",
  readMonths: Array.isArray(n.read_months) ? n.read_months : [],
  attachmentPath: n.attachment_path || null,
  attachmentName: n.attachment_name || null,
  createdAt: n.created_at,
  createdBy: n.created_by || null,
});
const noteToDb = (n, uid) => {
  const general = n.scope === "general";
  const pinned = n.scope === "pinned";
  const num = (v) => (v === "" || v == null ? null : Number(v));
  return {
    id: n.id,
    user_id: uid,
    body: n.body || "",
    links: n.links || [],
    scope: n.scope || "month",
    month: general ? null : num(n.month),
    year: general ? null : num(n.year),
    end_month: pinned ? num(n.endMonth) : null,
    end_year: pinned ? num(n.endYear) : null,
    category: n.category || "other",
    priority: n.priority || "normal",
    status: n.status || "open",
    resolved_at: n.status === "resolved" ? n.resolvedAt || Date.now() : null,
    resolved_by: n.status === "resolved" ? n.resolvedBy || null : null,
    remind_on: n.remindOn || null,
    read_months: n.readMonths || [],
    attachment_path: n.attachmentPath || null,
    attachment_name: n.attachmentName || null,
    created_at: n.createdAt || Date.now(),
  };
};

// A closed month (Month Close). Reopening keeps the row as "reopened".
const monthCloseFromDb = (c) => ({
  id: c.id,
  month: c.month,
  year: c.year,
  status: c.status || "closed",
  closedAt: c.closed_at || null,
  closedBy: c.closed_by || "",
  reason: c.reason || "",
  outstanding: Array.isArray(c.outstanding) ? c.outstanding : [],
  summary: c.summary || {},
  reopenedAt: c.reopened_at || null,
  reopenedBy: c.reopened_by || "",
  reopenReason: c.reopen_reason || "",
  createdAt: c.created_at,
});
const monthCloseToDb = (c, uid) => ({
  id: c.id,
  user_id: uid,
  month: Number(c.month),
  year: Number(c.year),
  status: c.status || "closed",
  closed_at: c.closedAt || null,
  closed_by: c.closedBy || null,
  reason: c.reason || null,
  outstanding: c.outstanding || [],
  summary: c.summary || {},
  reopened_at: c.reopenedAt || null,
  reopened_by: c.reopenedBy || null,
  reopen_reason: c.reopenReason || null,
  created_at: c.createdAt || Date.now(),
});

// A business expense (Phase 2). Amounts in pounds; net + vat = gross.
const expenseFromDb = (e) => ({
  id: e.id,
  date: e.date || "",
  paidDate: e.paid_date || "",
  supplier: e.supplier || "",
  category: e.category || "Other",
  description: e.description || "",
  net: Number(e.net) || 0,
  vat: Number(e.vat) || 0,
  gross: Number(e.gross) || 0,
  vatRate: e.vat_rate != null ? Number(e.vat_rate) : null,
  hasVatReceipt: !!e.has_vat_receipt,
  isCapitalAsset: !!e.is_capital_asset,
  paidFrom: e.paid_from || "company_bank",
  receiptPath: e.receipt_path || null,
  receiptName: e.receipt_name || null,
  notes: e.notes || "",
  createdAt: e.created_at,
});
const expenseToDb = (e, uid) => ({
  id: e.id,
  user_id: uid,
  date: e.date,
  paid_date: e.paidDate || e.date || null,
  supplier: e.supplier || "",
  category: e.category || "Other",
  description: e.description || "",
  net: Number(e.net) || 0,
  vat: Number(e.vat) || 0,
  gross: Number(e.gross) || 0,
  vat_rate: e.vatRate === "" || e.vatRate == null ? null : Number(e.vatRate),
  has_vat_receipt: !!e.hasVatReceipt,
  is_capital_asset: !!e.isCapitalAsset,
  paid_from: e.paidFrom || "company_bank",
  receipt_path: e.receiptPath || null,
  receipt_name: e.receiptName || null,
  notes: e.notes || "",
  created_at: e.createdAt || Date.now(),
});

// A VAT return (Phase 2, P2-02 to P2-05): one row per VAT period, made when
// first needed. periodKey = "YYYY-MM" of the period's last month.
const vatReturnFromDb = (v) => ({
  id: v.id,
  periodKey: v.period_key,
  periodStart: v.period_start || "",
  periodEnd: v.period_end || "",
  status: v.status || "open",
  adjustments: Array.isArray(v.adjustments) ? v.adjustments : [],
  interimPayments: Array.isArray(v.interim_payments) ? v.interim_payments : [],
  notes: v.notes || "",
  packSentAt: v.pack_sent_at || null,
  frozen: v.frozen || null,
  filedFigures: v.filed_figures || null,
  filedAt: v.filed_at || "",
  filedBy: v.filed_by || null,
  hmrcReference: v.hmrc_reference || "",
  paidAt: v.paid_at || "",
  paidAmount: v.paid_amount != null ? Number(v.paid_amount) : null,
  createdAt: v.created_at,
});
const vatReturnToDb = (v, uid) => ({
  id: v.id,
  user_id: uid,
  period_key: v.periodKey,
  period_start: v.periodStart || null,
  period_end: v.periodEnd || null,
  status: v.status || "open",
  adjustments: v.adjustments || [],
  interim_payments: v.interimPayments || [],
  notes: v.notes || "",
  pack_sent_at: v.packSentAt || null,
  frozen: v.frozen || null,
  filed_figures: v.filedFigures || null,
  filed_at: v.filedAt || null,
  filed_by: v.filedBy || null,
  hmrc_reference: v.hmrcReference || null,
  paid_at: v.paidAt || null,
  paid_amount:
    v.paidAmount === "" || v.paidAmount == null ? null : Number(v.paidAmount),
  created_at: v.createdAt || Date.now(),
});

// Payroll (P2-14): one row per employee per pay month, from the payslip.
const payrollFromDb = (p) => ({
  id: p.id,
  employeeName: p.employee_name || "Director",
  month: p.month,
  year: p.year,
  payDate: p.pay_date || "",
  gross: Number(p.gross) || 0,
  tax: Number(p.tax) || 0,
  employeeNi: Number(p.employee_ni) || 0,
  employerNi: Number(p.employer_ni) || 0,
  employeePension: Number(p.employee_pension) || 0,
  employerPension: Number(p.employer_pension) || 0,
  otherDeductions: Number(p.other_deductions) || 0,
  notes: p.notes || "",
  createdAt: p.created_at,
});
const payrollToDb = (p, uid) => ({
  id: p.id,
  user_id: uid,
  employee_name: p.employeeName || "Director",
  month: Number(p.month),
  year: Number(p.year),
  pay_date: p.payDate || null,
  gross: Number(p.gross) || 0,
  tax: Number(p.tax) || 0,
  employee_ni: Number(p.employeeNi) || 0,
  employer_ni: Number(p.employerNi) || 0,
  employee_pension: Number(p.employeePension) || 0,
  employer_pension: Number(p.employerPension) || 0,
  other_deductions: Number(p.otherDeductions) || 0,
  notes: p.notes || "",
  created_at: p.createdAt || Date.now(),
});

// A payment made to HMRC (P2-15)
const hmrcPaymentFromDb = (h) => ({
  id: h.id,
  paidDate: h.paid_date || "",
  kind: h.kind || "other",
  periodKey: h.period_key || "",
  amount: Number(h.amount) || 0,
  reference: h.reference || "",
  notes: h.notes || "",
  createdAt: h.created_at,
});
const hmrcPaymentToDb = (h, uid) => ({
  id: h.id,
  user_id: uid,
  paid_date: h.paidDate,
  kind: h.kind || "other",
  period_key: h.periodKey || "",
  amount: Number(h.amount) || 0,
  reference: h.reference || "",
  notes: h.notes || "",
  created_at: h.createdAt || Date.now(),
});

// Household bill for the home-office claim (P2-10) — a record, not a cost
const billFromDb = (b) => ({
  id: b.id,
  billDate: b.bill_date || "",
  billType: b.bill_type || "Other",
  supplier: b.supplier || "",
  amount: Number(b.amount) || 0,
  periodFrom: b.period_from || "",
  periodTo: b.period_to || "",
  receiptPath: b.receipt_path || "",
  receiptName: b.receipt_name || "",
  notes: b.notes || "",
  createdAt: b.created_at,
});
const billToDb = (b, uid) => ({
  id: b.id,
  user_id: uid,
  bill_date: b.billDate,
  bill_type: b.billType || "Other",
  supplier: b.supplier || "",
  amount: Number(b.amount) || 0,
  period_from: b.periodFrom || null,
  period_to: b.periodTo || null,
  receipt_path: b.receiptPath || "",
  receipt_name: b.receiptName || "",
  notes: b.notes || "",
  created_at: b.createdAt || Date.now(),
});

// A journey in the director's own vehicle (P2-13) — a record, not a cost
const tripFromDb = (t) => ({
  id: t.id,
  tripDate: t.trip_date || "",
  fromPlace: t.from_place || "",
  toPlace: t.to_place || "",
  purpose: t.purpose || "",
  miles: Number(t.miles) || 0,
  returnTrip: !!t.return_trip,
  vehicle: t.vehicle || "car",
  unsure: !!t.unsure,
  notes: t.notes || "",
  createdAt: t.created_at,
});
const tripToDb = (t, uid) => ({
  id: t.id,
  user_id: uid,
  trip_date: t.tripDate,
  from_place: t.fromPlace || "",
  to_place: t.toPlace || "",
  purpose: t.purpose || "",
  miles: Number(t.miles) || 0,
  return_trip: !!t.returnTrip,
  vehicle: t.vehicle || "car",
  unsure: !!t.unsure,
  notes: t.notes || "",
  created_at: t.createdAt || Date.now(),
});

// Someone who could work for us but doesn't yet (staff pool, P3-01)
const poolFromDb = (p) => ({
  id: p.id,
  name: p.name || "",
  phone: p.phone || "",
  role: p.role || "driver",
  postcode: p.postcode || "",
  area: p.area || "",
  town: p.town || "",
  lat: p.lat ?? null,
  lng: p.lng ?? null,
  vehicleType: p.vehicle_type || "",
  licence: p.licence || "",
  notes: p.notes || "",
  status: p.status || "available",
  source: p.source || "office",
  contacts: p.contacts || [],
  lastContactAt: p.last_contact_at || null,
  linkSentAt: p.link_sent_at || null,
  newDetails: p.new_details || null,
  applicationId: p.application_id || null,
  staffId: p.staff_id || null,
  createdAt: p.created_at,
});
const poolToDb = (p, uid) => ({
  id: p.id,
  user_id: uid,
  name: p.name,
  phone: p.phone || "",
  role: p.role || "driver",
  postcode: p.postcode || "",
  area: p.area || "",
  town: p.town || "",
  lat: p.lat ?? null,
  lng: p.lng ?? null,
  vehicle_type: p.vehicleType || "",
  licence: p.licence || "",
  notes: p.notes || "",
  status: p.status || "available",
  source: p.source || "office",
  contacts: p.contacts || [],
  last_contact_at: p.lastContactAt || null,
  link_sent_at: p.linkSentAt || null,
  new_details: p.newDetails || null,
  application_id: p.applicationId || null,
  staff_id: p.staffId || null,
  created_at: p.createdAt || Date.now(),
});

// ── Data helpers — all through the Supabase client, which refreshes the ──────
// ── login token itself before each request ─────────────────────────────────
const PAGE_SIZE = 1000; // Supabase returns at most 1,000 rows per request
const UPSERT_CHUNK = 500;
const DELETE_CHUNK = 100;

// Load every row for a workspace, 1,000 at a time, so tables of any size load in full.
// On any error returns data: null, so a half-loaded table is never used.
// Last known updated_at for every row this browser has loaded or saved,
// keyed "table:id". Used to spot when someone else changed a row first.
const serverVersions = new Map();
const rememberVersions = (table, rows) =>
  rows.forEach((r) => {
    if (r.updated_at) serverVersions.set(`${table}:${r.id}`, r.updated_at);
  });

async function fetchAll(table, ownerCol, ownerId) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq(ownerCol, ownerId)
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < PAGE_SIZE) {
      rememberVersions(table, rows);
      return { data: rows, error: null };
    }
  }
}

// Save only what changed between the previous list and the new list:
// upsert new or edited rows, delete only rows that were removed.
// Rows this browser never had (e.g. a submission that just arrived) are never touched.
async function saveDiff(
  table,
  prev,
  next,
  toDb,
  ownerId,
  ownerCol,
  allowDelete,
) {
  const prevById = new Map(prev.map((r) => [r.id, JSON.stringify(r)]));
  const nextIds = new Set(next.map((r) => r.id));
  const changed = next.filter((r) => prevById.get(r.id) !== JSON.stringify(r));
  const removed = allowDelete
    ? prev.filter((r) => !nextIds.has(r.id)).map((r) => r.id)
    : [];

  // Conflict check: for rows being edited (not new ones), make sure nobody
  // else has changed or deleted them since this browser loaded them
  const editedIds = changed.filter((r) => prevById.has(r.id)).map((r) => r.id);
  for (let i = 0; i < editedIds.length; i += DELETE_CHUNK) {
    const ids = editedIds.slice(i, i + DELETE_CHUNK);
    const { data, error } = await supabase
      .from(table)
      .select("id, updated_at")
      .in("id", ids);
    if (error) return { error };
    const current = new Map(data.map((r) => [r.id, r.updated_at]));
    const clash = ids.some((id) => {
      const known = serverVersions.get(`${table}:${id}`);
      if (!known) return false; // no version on record — can't tell, allow
      return current.get(id) !== known; // changed or deleted elsewhere
    });
    if (clash) return { error: { conflict: true } };
  }

  for (let i = 0; i < changed.length; i += UPSERT_CHUNK) {
    const rows = changed
      .slice(i, i + UPSERT_CHUNK)
      .map((r) => toDb(r, ownerId));
    const { data, error } = await supabase
      .from(table)
      .upsert(rows, { onConflict: "id" })
      .select("id, updated_at");
    if (error) return { error };
    rememberVersions(table, data || []);
  }
  for (let i = 0; i < removed.length; i += DELETE_CHUNK) {
    const { error } = await supabase
      .from(table)
      .delete()
      .eq(ownerCol, ownerId)
      .in("id", removed.slice(i, i + DELETE_CHUNK));
    if (error) return { error };
  }
  return { error: null };
}

const byCreatedAsc = (a, b) => (a.createdAt || 0) - (b.createdAt || 0);
const byCreatedDesc = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

// ── Save-aware success messages ─────────────────────────────────────────────
// Pages show "saved" straight after starting a save. While any save is still
// running, a success message now waits for it, and only appears if it worked.
const pendingSaves = new Set();
// Listeners for the header save indicator (Saving… / Saved / Not saved)
const saveListeners = new Set();
let lastSaveFailed = false;
function notifySave() {
  const state = { pending: pendingSaves.size, failed: lastSaveFailed };
  saveListeners.forEach((fn) => fn(state));
}
function trackSave(promise) {
  if (pendingSaves.size === 0) lastSaveFailed = false; // a new round of saving
  pendingSaves.add(promise);
  notifySave();
  promise
    .then(
      (ok) => {
        if (ok === false) lastSaveFailed = true;
      },
      () => {
        lastSaveFailed = true;
      },
    )
    .finally(() => {
      pendingSaves.delete(promise);
      notifySave();
    });
  return promise;
}
const showSuccess = toast.success;
toast.success = (message, options) => {
  if (pendingSaves.size === 0) return showSuccess(message, options);
  Promise.all([...pendingSaves])
    .then((results) => {
      if (results.every((ok) => ok !== false)) showSuccess(message, options);
    })
    .catch(() => {});
};
// ── Context ──────────────────────────────────────────────────────────────────
const AppContext = createContext(null);

export function AppProvider({ children }) {
  const { user, effectiveUserId } = useAuth();

  const [routes, setRawRoutes] = useState([]);
  const [invoices, setRawInvoices] = useState([]);
  const [staff, setRawStaff] = useState([]);
  const [payments, setRawPayments] = useState([]);
  const [remittances, setRawRemittances] = useState([]);
  const [allocations, setRawAllocations] = useState([]);
  const [poHistory, setRawPoHistory] = useState([]);
  const [auditLog, setRawAuditLog] = useState([]);
  const [pupils, setRawPupils] = useState([]);
  const [attendance, setRawAttendance] = useState([]);
  const [holidays, setRawHolidays] = useState([]);
  const [settings, setRawSettings] = useState(DEFAULT_SETTINGS);
  const [staffLicences, setRawStaffLicences] = useState([]);
  const [staffTraining, setRawStaffTraining] = useState([]);
  const [portalTokens, setRawPortalTokens] = useState([]);
  const [submissions, setRawSubmissions] = useState([]);
  const [applications, setRawApplications] = useState([]);
  const [billingRecipients, setRawBillingRecipients] = useState([]);
  const [staffCharges, setRawStaffCharges] = useState([]);
  const [invoiceHolds, setRawInvoiceHolds] = useState([]);
  const [notes, setRawNotes] = useState([]);
  const [monthCloses, setRawMonthCloses] = useState([]);
  const [expenses, setRawExpenses] = useState([]);
  const [vatReturns, setRawVatReturns] = useState([]);
  const [payrollRuns, setRawPayrollRuns] = useState([]);
  const [hmrcPayments, setRawHmrcPayments] = useState([]);
  const [householdBills, setRawHouseholdBills] = useState([]);
  const [mileageTrips, setRawMileageTrips] = useState([]);
  const [staffPool, setRawStaffPool] = useState([]);
  const [loading, setLoading] = useState(true);

  // ── Save indicator state (shown in the header by Layout) ──────────────────
  const [saveState, setSaveState] = useState({
    pending: 0,
    failed: false,
    at: null,
  });
  useEffect(() => {
    const onChange = (state) => setSaveState({ ...state, at: Date.now() });
    saveListeners.add(onChange);
    return () => saveListeners.delete(onChange);
  }, []);

  // Warn before closing or reloading the tab while a save is still running
  useEffect(() => {
    if (saveState.pending === 0) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState.pending]);

  // ── Load all data on mount ─────────────────────────────────────────────────
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!effectiveUserId) {
      hasLoadedRef.current = false;
      return;
    }
    if (hasLoadedRef.current) return;
    hasLoadedRef.current = true;
    const uid = effectiveUserId;

    async function loadAll() {
      setLoading(true);
      try {
        const [r, inv, st, pay, rem, sett, alloc, poh, audit, ch, att, hol] =
          await Promise.all([
            fetchAll("routes", "user_id", uid),
            fetchAll("invoices", "user_id", uid),
            fetchAll("staff", "user_id", uid),
            fetchAll("payments", "user_id", uid),
            fetchAll("remittances", "user_id", uid),
            supabase
              .from("settings")
              .select("*")
              .eq("user_id", uid)
              .maybeSingle(),
            fetchAll("allocations", "user_id", uid),
            fetchAll("po_history", "user_id", uid),
            supabase
              .from("audit_log")
              .select("*")
              .eq("user_id", uid)
              .order("created_at", { ascending: false })
              .limit(200),
            fetchAll("children", "user_id", uid),
            fetchAll("attendance", "user_id", uid),
            fetchAll("school_holidays", "user_id", uid),
          ]);
        setRawRoutes(
          (r.data || [])
            .map(routeFromDb)
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        );
        setRawInvoices((inv.data || []).map(invoiceFromDb));
        setRawStaff(
          (st.data || [])
            .map(staffFromDb)
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        );
        setRawPayments((pay.data || []).map(paymentFromDb));
        setRawRemittances(
          (rem.data || [])
            .map(remittanceFromDb)
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
        );

        setRawSettings(sett.data?.data || DEFAULT_SETTINGS);
        setRawAllocations((alloc.data || []).map(allocationFromDb));
        setRawPoHistory((poh.data || []).map(poHistoryFromDb));
        if (poh.error) console.error("po_history:", poh.error);

        setRawAuditLog((audit.data || []).map(auditFromDb));
        if (audit.error) console.error("audit_log:", audit.error);

        setRawPupils(
          (ch.data || [])
            .map(childFromDb)
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        );
        if (ch.error) console.error("children:", ch.error);

        setRawAttendance((att.data || []).map(attendanceFromDb));
        if (att.error) console.error("attendance:", att.error);

        setRawHolidays((hol.data || []).map(holidayFromDb));
        if (hol.error) console.error("school_holidays:", hol.error);

        const [
          lic,
          trn,
          tok,
          sub,
          app,
          br,
          chg,
          hld,
          nts,
          mcl,
          exp,
          vrt,
          pyr,
          hmp,
          hbl,
          mlt,
          pol,
        ] = await Promise.all([
          fetchAll("staff_licences", "user_id", uid),
          fetchAll("staff_training", "user_id", uid),
          fetchAll("staff_portal_tokens", "user_id", uid),
          fetchAll("staff_invoice_submissions", "user_id", uid),
          fetchAll("staff_applications", "target_user_id", uid),
          fetchAll("billing_recipients", "owner_user_id", uid),
          fetchAll("staff_charges", "user_id", uid),
          fetchAll("invoice_holds", "user_id", uid),
          fetchAll("notes", "user_id", uid),
          fetchAll("month_closes", "user_id", uid),
          fetchAll("expenses", "user_id", uid),
          fetchAll("vat_returns", "user_id", uid),
          fetchAll("payroll_runs", "user_id", uid),
          fetchAll("hmrc_payments", "user_id", uid),
          fetchAll("household_bills", "user_id", uid),
          fetchAll("mileage_trips", "user_id", uid),
          fetchAll("staff_pool", "user_id", uid),
        ]);
        setRawStaffLicences(
          (lic.data || [])
            .map(staffLicenceFromDb)
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        );
        if (lic.error) console.error("staff_licences:", lic.error);
        setRawStaffTraining(
          (trn.data || [])
            .map(staffTrainingFromDb)
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        );
        if (trn.error) console.error("staff_training:", trn.error);
        setRawPortalTokens((tok.data || []).map(portalTokenFromDb));
        if (tok.error) console.error("staff_portal_tokens:", tok.error);
        setRawSubmissions((sub.data || []).map(submissionFromDb));
        if (sub.error) console.error("staff_invoice_submissions:", sub.error);
        setRawApplications((app.data || []).map(applicationFromDb));
        if (app.error) console.error("staff_applications:", app.error);
        setRawBillingRecipients(
          (br.data || [])
            .map(billingRecipientFromDb)
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
        );
        if (br.error) console.error("billing_recipients:", br.error);
        setRawStaffCharges(
          (chg.data || []).map(staffChargeFromDb).sort(byCreatedAsc),
        );
        if (chg.error) console.error("staff_charges:", chg.error);
        setRawInvoiceHolds(
          (hld.data || []).map(invoiceHoldFromDb).sort(byCreatedAsc),
        );
        if (hld.error) console.error("invoice_holds:", hld.error);
        setRawNotes((nts.data || []).map(noteFromDb).sort(byCreatedAsc));
        if (nts.error) console.error("notes:", nts.error);
        setRawMonthCloses(
          (mcl.data || []).map(monthCloseFromDb).sort(byCreatedAsc),
        );
        if (mcl.error) console.error("month_closes:", mcl.error);
        setRawExpenses(
          (exp.data || [])
            .map(expenseFromDb)
            .sort((a, b) => (b.date || "").localeCompare(a.date || "")),
        );
        if (exp.error) console.error("expenses:", exp.error);
        setRawVatReturns(
          (vrt.data || [])
            .map(vatReturnFromDb)
            .sort((a, b) =>
              (b.periodKey || "").localeCompare(a.periodKey || ""),
            ),
        );
        if (vrt.error) console.error("vat_returns:", vrt.error);
        setRawPayrollRuns(
          (pyr.data || [])
            .map(payrollFromDb)
            .sort((a, b) => b.year - a.year || b.month - a.month),
        );
        if (pyr.error) console.error("payroll_runs:", pyr.error);
        setRawHmrcPayments(
          (hmp.data || [])
            .map(hmrcPaymentFromDb)
            .sort((a, b) => (b.paidDate || "").localeCompare(a.paidDate || "")),
        );
        if (hmp.error) console.error("hmrc_payments:", hmp.error);
        setRawHouseholdBills(
          (hbl.data || [])
            .map(billFromDb)
            .sort((a, b) => (b.billDate || "").localeCompare(a.billDate || "")),
        );
        if (hbl.error) console.error("household_bills:", hbl.error);
        setRawMileageTrips(
          (mlt.data || [])
            .map(tripFromDb)
            .sort((a, b) => (b.tripDate || "").localeCompare(a.tripDate || "")),
        );
        if (mlt.error) console.error("mileage_trips:", mlt.error);
        setRawStaffPool((pol.data || []).map(poolFromDb).sort(byCreatedAsc));
        if (pol.error) console.error("staff_pool:", pol.error);

        if (r.error) console.error("routes:", r.error);
        if (inv.error) console.error("invoices:", inv.error);
        if (st.error) console.error("staff:", st.error);
        if (pay.error) console.error("payments:", pay.error);
        if (rem.error) console.error("remittances:", rem.error);
        if (alloc.error) console.error("allocations:", alloc.error);

        // Tell the user if anything failed to load — never fail silently
        const failed = Object.entries({
          routes: r,
          invoices: inv,
          staff: st,
          payments: pay,
          remittances: rem,
          settings: sett,
          allocations: alloc,
          "PO history": poh,
          children: ch,
          attendance: att,
          holidays: hol,
          licences: lic,
          training: trn,
          "portal links": tok,
          submissions: sub,
          applications: app,
          "billing recipients": br,
          deductions: chg,
          "invoice holds": hld,
          notes: nts,
          "month closes": mcl,
          expenses: exp,
          "VAT returns": vrt,
          payroll: pyr,
          "HMRC payments": hmp,
          "household bills": hbl,
          "mileage trips": mlt,
          "staff pool": pol,
        })
          .filter(([, res]) => res.error)
          .map(([name]) => name);
        if (failed.length)
          toast.error(
            `Some data didn't load (${failed.join(", ")}). Refresh the page before making changes.`,
            { duration: 15000 },
          );
      } catch (e) {
        console.error("loadAll failed:", e);
        toast.error(
          "Your data didn't load. Refresh the page before making changes.",
          {
            duration: 15000,
          },
        );
      } finally {
        setLoading(false);
      }
    }

    loadAll();
  }, [effectiveUserId]);

  // ── Polling + realtime in separate effect (always runs, no hasLoadedRef guard) ──
  useEffect(() => {
    if (!effectiveUserId) return;
    const uid = effectiveUserId;

    const refreshSubmissions = async () => {
      const { data, error } = await fetchAll(
        "staff_invoice_submissions",
        "user_id",
        uid,
      );
      if (!error && data) setRawSubmissions(data.map(submissionFromDb));
    };
    const refreshApplications = async () => {
      const { data, error } = await fetchAll(
        "staff_applications",
        "target_user_id",
        uid,
      );
      if (!error && data) setRawApplications(data.map(applicationFromDb));
    };
    const refreshPool = async () => {
      const { data, error } = await fetchAll("staff_pool", "user_id", uid);
      if (!error && data)
        setRawStaffPool(data.map(poolFromDb).sort(byCreatedAsc));
    };

    // Backup to realtime every 30s — skipped while the tab is hidden,
    // and run straight away when you come back to the tab
    const poll = () => {
      if (document.hidden) return;
      refreshSubmissions();
      refreshApplications();
      refreshPool();
    };
    const pollInterval = setInterval(poll, 30000);
    document.addEventListener("visibilitychange", poll);

    const channel = supabase
      .channel("realtime-watch")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "staff_invoice_submissions",
          filter: `user_id=eq.${uid}`,
        },
        refreshSubmissions,
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "staff_applications",
          filter: `target_user_id=eq.${uid}`,
        },
        refreshApplications,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "staff_pool",
          filter: `user_id=eq.${uid}`,
        },
        refreshPool,
      )
      .subscribe();

    return () => {
      clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", poll);
      supabase.removeChannel(channel);
    };
  }, [effectiveUserId]);

  // ── Setters — update screen + save only the rows that changed ──────────────
  // Pay and invoice days need to know closed days that aren't in the register
  setHolidayCalendar(holidays);

  // Latest list per table, so each save can work out exactly what changed
  const latest = useRef({});
  latest.current = {
    routes,
    invoices,
    staff,
    payments,
    remittances,
    allocations,
    poHistory,
    pupils,
    attendance,
    holidays,
    staffLicences,
    staffTraining,
    portalTokens,
    submissions,
    applications,
    billingRecipients,
    staffCharges,
    invoiceHolds,
    notes,
    monthCloses,
    expenses,
    vatReturns,
    payrollRuns,
    hmrcPayments,
    householdBills,
    mileageTrips,
    staffPool,
  };

  // ── Closed months (Month Close) ─────────────────────────────────────────
  // Changing attendance, allocations or invoices in a closed month asks for
  // a reason first (MonthLock registers the question). The reason goes in
  // the Audit log. Payments arriving on invoices don't count as a change.
  const monthLockRef = useRef(null);
  const lastLockCancel = useRef(0);
  const registerMonthLock = (fn) => {
    monthLockRef.current = fn;
  };
  const MON = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  // Closed months that a change from prev → next touches
  const closedMonthsTouched = (prev, next, toDb, ignore = []) => {
    const closes = (latest.current.monthCloses || []).filter(
      (c) => c.status === "closed",
    );
    if (closes.length === 0) return [];
    const closeOf = (r) =>
      r && closes.find((c) => c.month === r.month && c.year === r.year);
    const strip = (r) => {
      const o = { ...toDb(r, effectiveUserId) };
      ignore.forEach((k) => delete o[k]);
      return JSON.stringify(o);
    };
    const prevById = new Map(prev.map((r) => [r.id, r]));
    const seen = new Set();
    const hits = new Map();
    next.forEach((r) => {
      seen.add(r.id);
      const p = prevById.get(r.id);
      if (p === r || (p && strip(p) === strip(r))) return;
      [p, r].forEach((x) => {
        const c = closeOf(x);
        if (c) hits.set(c.id, c);
      });
    });
    prev.forEach((p) => {
      if (seen.has(p.id)) return;
      const c = closeOf(p);
      if (c) hits.set(c.id, c);
    });
    return [...hits.values()];
  };

  // Builds a setter for one table. Returns true when saved, false on failure.
  // On failure: shows an error and reloads that table, so the screen shows
  // what is really in the database.
  const makeSetter = (key, table, toDb, fromDb, setRaw, opts = {}) => {
    const {
      ownerCol = "user_id",
      allowDelete = true,
      entity = null,
      sort = null,
      lock = null, // { label, ignore: [db columns that don't count] }
    } = opts;
    const save = async (next, audit) => {
      const prev = latest.current[key] || [];
      // Offline: don't change the screen at all, say so straight away
      if (!navigator.onLine) {
        toast.error(
          "You're offline — your change wasn't saved. Reconnect and try again.",
          {
            duration: 10000,
          },
        );
        return false;
      }
      // Closed month? Ask why before changing anything
      let lockHits = [];
      let lockReason = null;
      if (lock && monthLockRef.current) {
        lockHits = closedMonthsTouched(prev, next, toDb, lock.ignore);
        if (lockHits.length) {
          lockReason = await monthLockRef.current({
            periods: lockHits,
            what: lock.label,
          });
          if (lockReason == null) {
            lastLockCancel.current = Date.now();
            return false;
          }
        }
      }
      latest.current[key] = next;
      setRaw(next);
      const { error } = await saveDiff(
        table,
        prev,
        next,
        toDb,
        effectiveUserId,
        ownerCol,
        allowDelete,
      );
      if (error) {
        console.error(`save ${table} failed:`, error);
        // Put the screen back straight away
        latest.current[key] = prev;
        setRaw(prev);
        toast.error(
          error.conflict
            ? "This was changed somewhere else (another person or another tab) since you opened it. The latest version has been loaded — please make your change again."
            : "Your change didn't save. Check your connection and try again.",
          { duration: error.conflict ? 15000 : 10000 },
        );
        // Then refresh from the database in the background, in case part of
        // it did save — only if nothing else has changed this table since
        fetchAll(table, ownerCol, effectiveUserId).then(({ data }) => {
          if (!data || latest.current[key] !== prev) return;
          const fresh = data.map(fromDb);
          if (sort) fresh.sort(sort);
          latest.current[key] = fresh;
          setRaw(fresh);
        });
        return false;
      }
      if (audit && entity)
        await addAuditEntry(
          audit.action,
          entity,
          audit.id,
          audit.label,
          audit.changes,
        );
      for (const c of lockHits)
        await addAuditEntry(
          "update",
          "month",
          c.id,
          `Changed ${lock.label} in closed month ${MON[c.month]} ${c.year}`,
          { Reason: lockReason },
        );
      return true;
    };
    // Register the save straight away, so a "saved" message waits for it
    return (next, audit) => trackSave(save(next, audit));
  };

  const setRoutes = makeSetter(
    "routes",
    "routes",
    routeToDb,
    routeFromDb,
    setRawRoutes,
    { entity: "route", sort: byCreatedAsc },
  );
  const setInvoices = makeSetter(
    "invoices",
    "invoices",
    invoiceToDb,
    invoiceFromDb,
    setRawInvoices,
    {
      entity: "invoice",
      // Payments arriving (remittances) and invoice notes don't need a reason
      lock: {
        label: "invoices",
        ignore: ["paid_amount", "status", "remittance_id", "notes"],
      },
    },
  );
  const setPayments = makeSetter(
    "payments",
    "payments",
    paymentToDb,
    paymentFromDb,
    setRawPayments,
    { entity: "payment" },
  );
  const setRemittances = makeSetter(
    "remittances",
    "remittances",
    remittanceToDb,
    remittanceFromDb,
    setRawRemittances,
    { sort: byCreatedDesc },
  );
  const setAllocations = makeSetter(
    "allocations",
    "allocations",
    allocationToDb,
    allocationFromDb,
    setRawAllocations,
    { lock: { label: "allocations" } },
  );
  const setPoHistory = makeSetter(
    "poHistory",
    "po_history",
    poHistoryToDb,
    poHistoryFromDb,
    setRawPoHistory,
  );
  const setPupils = makeSetter(
    "pupils",
    "children",
    childToDb,
    childFromDb,
    setRawPupils,
    { sort: byCreatedAsc },
  );
  // Attendance never deletes through the setter — removals go through deleteAttendanceRecords
  const setAttendance = makeSetter(
    "attendance",
    "attendance",
    attendanceToDb,
    attendanceFromDb,
    setRawAttendance,
    { allowDelete: false, lock: { label: "attendance" } },
  );
  const setHolidays = makeSetter(
    "holidays",
    "school_holidays",
    holidayToDb,
    holidayFromDb,
    setRawHolidays,
  );
  const setStaffLicences = makeSetter(
    "staffLicences",
    "staff_licences",
    staffLicenceToDb,
    staffLicenceFromDb,
    setRawStaffLicences,
    { sort: byCreatedAsc },
  );
  const setStaffTraining = makeSetter(
    "staffTraining",
    "staff_training",
    staffTrainingToDb,
    staffTrainingFromDb,
    setRawStaffTraining,
    { sort: byCreatedAsc },
  );
  const setPortalTokens = makeSetter(
    "portalTokens",
    "staff_portal_tokens",
    portalTokenToDb,
    portalTokenFromDb,
    setRawPortalTokens,
  );
  const setSubmissions = makeSetter(
    "submissions",
    "staff_invoice_submissions",
    submissionToDb,
    submissionFromDb,
    setRawSubmissions,
  );
  const setApplications = makeSetter(
    "applications",
    "staff_applications",
    applicationToDb,
    applicationFromDb,
    setRawApplications,
    { ownerCol: "target_user_id" },
  );
  const setBillingRecipients = makeSetter(
    "billingRecipients",
    "billing_recipients",
    billingRecipientToDb,
    billingRecipientFromDb,
    setRawBillingRecipients,
    { ownerCol: "owner_user_id", sort: byCreatedAsc },
  );
  const setStaffCharges = makeSetter(
    "staffCharges",
    "staff_charges",
    staffChargeToDb,
    staffChargeFromDb,
    setRawStaffCharges,
    { entity: "deduction", sort: byCreatedAsc },
  );
  const setInvoiceHolds = makeSetter(
    "invoiceHolds",
    "invoice_holds",
    invoiceHoldToDb,
    invoiceHoldFromDb,
    setRawInvoiceHolds,
    { entity: "hold", sort: byCreatedAsc },
  );
  const setNotes = makeSetter(
    "notes",
    "notes",
    noteToDb,
    noteFromDb,
    setRawNotes,
    { entity: "note", sort: byCreatedAsc },
  );
  const setMonthCloses = makeSetter(
    "monthCloses",
    "month_closes",
    monthCloseToDb,
    monthCloseFromDb,
    setRawMonthCloses,
    { entity: "month", sort: byCreatedAsc },
  );
  const setExpenses = makeSetter(
    "expenses",
    "expenses",
    expenseToDb,
    expenseFromDb,
    setRawExpenses,
    {
      entity: "expense",
      sort: (a, b) => (b.date || "").localeCompare(a.date || ""),
    },
  );
  const setVatReturns = makeSetter(
    "vatReturns",
    "vat_returns",
    vatReturnToDb,
    vatReturnFromDb,
    setRawVatReturns,
    {
      entity: "vat",
      sort: (a, b) => (b.periodKey || "").localeCompare(a.periodKey || ""),
    },
  );
  const setPayrollRuns = makeSetter(
    "payrollRuns",
    "payroll_runs",
    payrollToDb,
    payrollFromDb,
    setRawPayrollRuns,
    {
      entity: "payroll",
      sort: (a, b) => b.year - a.year || b.month - a.month,
      lock: { label: "payroll" },
    },
  );
  const setHmrcPayments = makeSetter(
    "hmrcPayments",
    "hmrc_payments",
    hmrcPaymentToDb,
    hmrcPaymentFromDb,
    setRawHmrcPayments,
    {
      entity: "hmrc",
      sort: (a, b) => (b.paidDate || "").localeCompare(a.paidDate || ""),
    },
  );
  const setHouseholdBills = makeSetter(
    "householdBills",
    "household_bills",
    billToDb,
    billFromDb,
    setRawHouseholdBills,
    {
      entity: "bill",
      sort: (a, b) => (b.billDate || "").localeCompare(a.billDate || ""),
    },
  );
  const setMileageTrips = makeSetter(
    "mileageTrips",
    "mileage_trips",
    tripToDb,
    tripFromDb,
    setRawMileageTrips,
    {
      entity: "trip",
      sort: (a, b) => (b.tripDate || "").localeCompare(a.tripDate || ""),
    },
  );
  const setStaffPool = makeSetter(
    "staffPool",
    "staff_pool",
    poolToDb,
    poolFromDb,
    setRawStaffPool,
    { entity: "pool", sort: byCreatedAsc },
  );

  const saveStaff = makeSetter(
    "staff",
    "staff",
    staffToDb,
    staffFromDb,
    setRawStaff,
    { entity: "staff", sort: byCreatedAsc },
  );
  const setStaff = async (data, audit) => {
    const ok = await saveStaff(data, audit);
    if (!ok) return false;
    // Keep portal token staff names in sync with staff name changes
    const tokens = latest.current.portalTokens || [];
    const needsUpdate = tokens.some((token) => {
      const match = data.find((s) => s.id === token.staffId);
      return match && match.name !== token.staffName;
    });
    if (needsUpdate) {
      return setPortalTokens(
        tokens.map((token) => {
          const match = data.find((s) => s.id === token.staffId);
          return match ? { ...token, staffName: match.name } : token;
        }),
      );
    }
    return true;
  };

  const removeAttendance = async (ids) => {
    if (!ids || ids.length === 0) return true;
    // The screen change just before this was cancelled at the closed-month
    // question — don't delete in the database either
    if (Date.now() - lastLockCancel.current < 5000) return false;
    if (!navigator.onLine) {
      toast.error(
        "You're offline — attendance wasn't deleted. Reconnect and try again.",
      );
      return false;
    }
    for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
      const { error } = await supabase
        .from("attendance")
        .delete()
        .eq("user_id", effectiveUserId)
        .in("id", ids.slice(i, i + DELETE_CHUNK));
      if (error) {
        console.error("attendance delete failed:", error);
        toast.error("Attendance records weren't deleted. Please try again.");
        return false;
      }
    }
    return true;
  };
  const deleteAttendanceRecords = (ids) => trackSave(removeAttendance(ids));

  const addAuditEntry = async (
    action,
    entity,
    entityId,
    entityLabel,
    changes = null,
  ) => {
    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      action,
      entity,
      entityId,
      entityLabel,
      changes,
      createdAt: Date.now(),
    };
    setRawAuditLog((log) => [entry, ...log]);
    const { error } = await supabase
      .from("audit_log")
      .insert(auditToDb(entry, effectiveUserId));
    if (error) console.error("audit_log insert failed:", error);
  };

  const saveSettings = async (data) => {
    if (!navigator.onLine) {
      toast.error(
        "You're offline — settings weren't saved. Reconnect and try again.",
      );
      return false;
    }
    const prevSettings = settings;
    setRawSettings(data);
    const { error } = await supabase
      .from("settings")
      .upsert(
        { id: effectiveUserId, user_id: effectiveUserId, data },
        { onConflict: "id" },
      );
    if (error) {
      console.error("settings save failed:", error);
      setRawSettings(prevSettings);
      toast.error("Settings didn't save. Please try again.");
      return false;
    }
    return true;
  };
  const setSettings = (data) => trackSave(saveSettings(data));

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50 dark:bg-gray-950">
        <div className="text-sm text-gray-400 dark:text-gray-500">
          Loading your data…
        </div>
      </div>
    );
  }

  return (
    <AppContext.Provider
      value={{
        saveState,
        routes,
        setRoutes,
        invoices,
        setInvoices,
        staff,
        setStaff,
        payments,
        setPayments,
        remittances,
        setRemittances,
        allocations,
        setAllocations,
        poHistory,
        setPoHistory,
        auditLog,
        addAuditEntry,
        registerMonthLock,
        pupils,
        setPupils,
        attendance,
        setAttendance,
        deleteAttendanceRecords,
        holidays,
        setHolidays,
        settings,
        setSettings,
        staffLicences,
        setStaffLicences,
        staffTraining,
        setStaffTraining,
        portalTokens,
        setPortalTokens,
        submissions,
        setSubmissions,
        applications,
        setApplications,
        billingRecipients,
        setBillingRecipients,
        staffCharges,
        setStaffCharges,
        invoiceHolds,
        setInvoiceHolds,
        notes,
        setNotes,
        monthCloses,
        setMonthCloses,
        expenses,
        setExpenses,
        vatReturns,
        setVatReturns,
        payrollRuns,
        setPayrollRuns,
        hmrcPayments,
        setHmrcPayments,
        householdBills,
        setHouseholdBills,
        mileageTrips,
        setMileageTrips,
        staffPool,
        setStaffPool,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be inside AppProvider");
  return ctx;
};
