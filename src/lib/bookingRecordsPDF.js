// The booking records as a PDF, landscape A4, for a licensing officer.

import jsPDF from "jspdf";
import { headingsOf, ukDay } from "./bookingRecords";

const LEFT = 10;
const RIGHT = 287;
const BOTTOM = 196;
const COLUMNS = [
  { title: "Booked", w: 20 },
  { title: "Journey", w: 21 },
  { title: "Route", w: 14 },
  { title: "Hirer", w: 32 },
  { title: "Collected from", w: 58 },
  { title: "Taken to", w: 58 },
  { title: "Driver and licence", w: 32 },
  { title: "Vehicle and licence", w: 26 },
  { title: "Fare", w: 16, right: true },
];

export function bookingRecordsFile(
  records,
  { settings = {}, council, from, to, names, takenBy, order, fileName },
) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const company = settings.companyName || "";
  const period = `${ukDay(from)} to ${ukDay(to)}`;
  let y = 0;

  const titles = () => {
    doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(60);
    doc.setFillColor(238, 240, 243).rect(LEFT, y, RIGHT - LEFT, 7, "F");
    let x = LEFT;
    COLUMNS.forEach((c) => {
      doc.text(c.title, c.right ? x + c.w - 1.5 : x + 1.5, y + 4.7, {
        align: c.right ? "right" : "left",
      });
      x += c.w;
    });
    y += 7;
  };

  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(20);
  doc.text("Private hire booking records", LEFT, 16);
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(70);
  const hirers = [...new Set(records.map((r) => r.hirer).filter(Boolean))];
  const one = hirers.length === 1 && records.find((r) => r.hirer === hirers[0]);
  const lines = [
    [
      company && `Operator: ${company}`,
      council && `Licensed by: ${council}`,
      `Journeys: ${period}`,
    ],
    [
      one &&
        `Hirer: ${[one.hirer, one.hirerAddress.replace(/\s*\n\s*/g, ", "), one.hirerPhone].filter(Boolean).join(", ")}`,
    ],
    [takenBy && `Bookings taken and arranged by: ${takenBy}`],
  ]
    .map((l) => l.filter(Boolean).join("   |   "))
    .filter(Boolean)
    .flatMap((l) => doc.splitTextToSize(l, RIGHT - LEFT));
  doc.text(lines, LEFT, 22.5);
  y = 22.5 + lines.length * 4.2 + 1;
  titles();

  // One heading for each driver or route, repeated on the next page
  const headings = headingsOf(records, order);
  let heading = "";
  const writeHeading = (text) => {
    doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(20);
    doc.text(text, LEFT + 1.5, y + 6);
    y += 8.5;
    doc.setDrawColor(150).line(LEFT, y, RIGHT, y);
  };

  records.forEach((r) => {
    const cells = [
      [ukDay(r.bookedOn), r.bookedOn.slice(11, 16)],
      [
        ukDay(r.date),
        [r.time, r.leg && `${r.leg.toUpperCase()} run`]
          .filter(Boolean)
          .join(", "),
      ],
      [r.route],
      [r.hirer],
      [
        r.from,
        names && r.passengers.length
          ? `Passengers: ${r.passengers.join(", ")}`
          : "",
      ],
      [r.to],
      [r.driver, r.driverLicence],
      [r.vehicle, r.vehicleLicence],
      [r.fare ? `£${r.fare.toFixed(2)}` : ""],
    ];
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(30);
    const wrapped = cells.map((c, i) =>
      c
        .filter(Boolean)
        .flatMap((t) => doc.splitTextToSize(t, COLUMNS[i].w - 3)),
    );
    const height = Math.max(...wrapped.map((w) => w.length), 1) * 3.4 + 3;
    const starts = headings[r.key];
    if (y + height + (starts ? 8.5 : 0) > BOTTOM) {
      doc.addPage();
      y = 10;
      titles();
      if (heading && !starts) writeHeading(`${heading} (continued)`);
    }
    if (starts) {
      heading = starts;
      writeHeading(heading);
    }
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(30);
    let x = LEFT;
    wrapped.forEach((w, i) => {
      const c = COLUMNS[i];
      if (w.length)
        doc.text(w, c.right ? x + c.w - 1.5 : x + 1.5, y + 4, {
          align: c.right ? "right" : "left",
        });
      x += c.w;
    });
    y += height;
    doc.setDrawColor(222).line(LEFT, y, RIGHT, y);
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p).setFont("helvetica", "normal").setFontSize(8);
    doc.setTextColor(110);
    doc.text(
      [company, period, `${records.length} journeys`]
        .filter(Boolean)
        .join("   |   "),
      LEFT,
      203,
    );
    doc.text(`Page ${p} of ${pages}`, RIGHT, 203, { align: "right" });
  }
  return new File([doc.output("blob")], fileName, { type: "application/pdf" });
}
