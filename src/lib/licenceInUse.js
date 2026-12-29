// Which licence a driver works under, for drivers with more than one.
// Each licence keeps the days they started using it (`usedFrom`), so older
// journeys still show the licence that was in use then.

/** "Used since the start", before any date we have. */
export const START = "2000-01-01";

/** Every change for one driver, oldest first: [{ date, id }] */
export const licenceChanges = (licences) =>
  licences
    .flatMap((l) => (l.usedFrom || []).map((date) => ({ date, id: l.id })))
    .sort((a, b) => a.date.localeCompare(b.date));

/**
 * The licence a driver was using on a day. Null when we can't tell: they have
 * none, or more than one and nobody has said which. Never a guess.
 */
export function licenceOn(licences, date) {
  if (licences.length < 2) return licences[0] || null;
  const last = licenceChanges(licences)
    .filter((c) => c.date <= date)
    .pop();
  return licences.find((l) => l.id === last?.id) || null;
}

/** The driver's licences with this one used from a day. */
export function startUsing(licences, id, date) {
  return licences.map((l) => {
    const days = (l.usedFrom || []).filter((d) => d !== date);
    return { ...l, usedFrom: l.id === id ? [...days, date].sort() : days };
  });
}

/** The driver's licences without the change made on a day. */
export const removeChange = (licences, date) =>
  licences.map((l) => ({
    ...l,
    usedFrom: (l.usedFrom || []).filter((d) => d !== date),
  }));
