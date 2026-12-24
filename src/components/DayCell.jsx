// What's inside an Attendance day: who drove, then anything else worth
// knowing in small words. Shared by every Attendance view so a day always
// reads the same way.
//
// lines: [{ text, tone }] — tone "quiet" (the usual PA, a no-run reason),
// "info" (something different: a price, a cover PA, last day) or "alert"
// (something to fix: no PA, no price).
const TONE = {
  quiet: "font-medium opacity-90",
  info: "font-semibold text-gray-900 dark:text-white",
  alert: "font-semibold bg-red-600 text-white rounded px-1",
};

export default function DayCell({ label, lines = [], hasNote = false }) {
  return (
    <>
      <span className="block leading-tight break-words">{label}</span>
      {lines.map((l) => (
        <span
          key={l.text}
          className={`block max-w-full mx-auto w-fit truncate text-[10px] leading-[1.3] ${TONE[l.tone] || TONE.info}`}
        >
          {l.text}
        </span>
      ))}
      {hasNote && (
        <span
          aria-label="Has a note"
          className="absolute top-0 right-0 border-t-[10px] border-l-[10px] border-t-gray-700 dark:border-t-white border-l-transparent pointer-events-none"
        />
      )}
    </>
  );
}
