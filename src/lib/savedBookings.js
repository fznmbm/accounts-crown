// The copy of a month's booking records kept when the month is closed. Only
// read by the Booking records page, so it isn't loaded with the rest.

import { bookingRecords, withSaved } from "./bookingRecords";
import { supabase } from "./supabase";

const two = (n) => String(n).padStart(2, "0");

/** [{ month, year, records, savedAt }] for the months between two dates */
export async function loadSavedBookings(userId, from, to) {
  const { data, error } = await supabase
    .from("booking_records")
    .select("month, year, records, updated_at")
    .eq("user_id", userId)
    .gte("year", Number(from.slice(0, 4)))
    .lte("year", Number(to.slice(0, 4)));
  if (error) throw error;
  const inRange = (m) => {
    const k = `${m.year}-${two(m.month + 1)}`;
    return k >= from.slice(0, 7) && k <= to.slice(0, 7);
  };
  return (data || []).filter(inRange).map((m) => ({
    month: m.month,
    year: m.year,
    records: m.records || [],
    savedAt: m.updated_at,
  }));
}

/**
 * Keeps a month's records. Details already saved for the month stay as they
 * were, unless `replace`. Returns false if it failed.
 */
export async function saveBookings(
  userId,
  month,
  year,
  data,
  { replace } = {},
) {
  const start = `${year}-${two(month + 1)}`;
  const from = `${start}-01`;
  const to = `${start}-31`;
  try {
    const had = replace ? [] : await loadSavedBookings(userId, from, to);
    const records = withSaved(
      bookingRecords({ ...data, from, to }),
      had[0]?.records || [],
    );
    const { error } = await supabase
      .from("booking_records")
      .upsert(
        { user_id: userId, month, year, records },
        { onConflict: "user_id,year,month" },
      );
    if (error) throw error;
    return true;
  } catch (e) {
    console.error("booking_records:", e);
    return false;
  }
}
