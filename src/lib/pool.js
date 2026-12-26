// ── Staff pool helpers ──────────────────────────────────────────────────────
// Used by the Staff pool page and by the public link people use to add
// themselves.

export const POOL_ROLES = [
  { value: "driver", label: "Driver" },
  { value: "pa", label: "Passenger assistant" },
  { value: "driver_pa", label: "Both" },
];

export const EMPTY_PERSON = {
  name: "",
  phone: "",
  role: "driver",
  postcode: "",
  area: "",
  town: "",
  lat: null,
  lng: null,
  vehicleType: "",
  licence: "",
  notes: "",
};

/** Last 10 digits: the same number however it's typed (07…, +44 7…) */
export const phoneKey = (phone) =>
  String(phone || "")
    .replace(/\D/g, "")
    .slice(-10);

/** The contact log in words */
export const CONTACT_HOW = {
  call: "Called",
  whatsapp: "WhatsApp",
  note: "Note",
};

/** "Crawley licence", "No licence yet" or "" */
export const licenceText = (licence) =>
  licence === "none" ? "No licence yet" : licence ? `${licence} licence` : "";

/** "Ifield, Crawley" */
export const placeText = (p) =>
  [...new Set([p.area, p.town].filter(Boolean))].join(", ");

/** "rh110nn" → "RH11 0NN", or "" while it isn't a whole postcode */
export const tidyPostcode = (text) => {
  const c = String(text || "")
    .toUpperCase()
    .replace(/\s+/g, "");
  return /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(c)
    ? `${c.slice(0, -3)} ${c.slice(-3)}`
    : "";
};

/**
 * Where a postcode is: { postcode, area, town, lat, lng }, or null when there
 * is no such postcode. Throws when the lookup itself isn't working.
 * The area is the village or parish; in towns without one, the ward (Ifield).
 */
export async function findPostcode(postcode) {
  const res = await fetch(
    `https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`,
    { signal: AbortSignal.timeout(8000) },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Postcode lookup: ${res.status}`);
  const { result: r } = await res.json();
  const town = r.admin_district || "";
  const parish = r.parish || "";
  const useParish = parish && !/unparished/i.test(parish) && parish !== town;
  return {
    postcode: r.postcode,
    area: (useParish ? parish : r.admin_ward) || town,
    town,
    lat: r.latitude ?? null,
    lng: r.longitude ?? null,
  };
}
