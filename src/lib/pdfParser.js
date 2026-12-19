import * as pdfjsLib from "pdfjs-dist";
import { readRemittance } from "./remittanceReader";

// Use CDN worker – reliable across Vite setups
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

async function extractText(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  let txt = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const pg = await pdf.getPage(i);
    const ct = await pg.getTextContent();
    txt += ct.items.map((x) => x.str).join(" ") + "\n";
  }
  return txt;
}

/** An invoice line for the PA ("PA", "PA escort"…): same days as the route */
export const isPaLine = (description = "") => /^PA\b/i.test(description.trim());

/**
 * Parse a Crown Cars invoice PDF.
 * Returns structured invoice data ready to save.
 */
export async function parseInvoicePDF(file) {
  const txt = await extractText(file);

  // Core identifiers
  // keeps a revision suffix such as "1500-R1" (B-30)
  const invoiceNumber =
    txt.match(/Invoice Number\s+(\d+(?:-?R\d+)?)/i)?.[1]?.trim() || "";
  const poNumber =
    txt.match(/Purchase Order Number\s+([\w\d]+)/i)?.[1]?.trim() || "";

  // Date: DD/MM/YYYY → ISO
  const dateStr = txt.match(/(\d{2}\/\d{2}\/\d{4})/)?.[1] || "";
  let invoiceDate = null;
  let month = new Date().getMonth();
  let year = new Date().getFullYear();
  if (dateStr) {
    const [d, m, y] = dateStr.split("/");
    invoiceDate = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    month = parseInt(m) - 1;
    year = parseInt(y);
  }

  // Route line: "Route 50540 Philpots taxi 22 116.88 £2,571.36"
  // Non-greedy name capture stops at qty + unit price
  const routeLine = txt.match(
    /Route\s+([A-Za-z0-9]+(?:[-/][A-Za-z0-9]+)*)\s+(.*?)\s+(\d+)\s+([\d.]+)\s+£([\d,]+\.\d{2})/,
  );
  const routeNumber = routeLine?.[1] || "";
  const routeName = routeLine?.[2]?.trim() || "";
  const unitPrice = routeLine ? parseFloat(routeLine[4]) : 0;
  const lineAmount = routeLine ? parseFloat(routeLine[5].replace(/,/g, "")) : 0;

  // Every line of the table: "<description> <qty> <unit price> £<amount>",
  // from the route line down to Net Total — e.g. a route line plus a PA line,
  // or a line before and after a price change
  const lines = [];
  const start = routeLine ? txt.indexOf(routeLine[0]) : -1;
  const endAt = txt.search(/Net Total/i);
  if (start >= 0) {
    const table = txt.slice(start, endAt > start ? endAt : undefined);
    const lineRe =
      /(\S.*?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+£([\d,]+\.\d{2})/g;
    let m;
    while ((m = lineRe.exec(table)) !== null) {
      lines.push({
        description: m[1].trim(),
        qty: parseFloat(m[2]),
        unitPrice: parseFloat(m[3]),
        amount: parseFloat(m[4].replace(/,/g, "")),
      });
    }
  }
  // Days = the route's own lines; a PA line is the same days again
  const dayLines = lines.filter((l) => !isPaLine(l.description));
  const daysWorked = dayLines.length
    ? dayLines.reduce((s, l) => s + l.qty, 0)
    : routeLine
      ? parseInt(routeLine[3])
      : 0;

  // Net total
  const netTotal = parseFloat(
    txt.match(/Net Total\s+£([\d,]+\.\d{2})/i)?.[1]?.replace(/,/g, "") ||
      lineAmount,
  );

  // VAT
  const vat = parseFloat(
    txt.match(/\bVAT\s+£([\d,]+\.\d{2})/)?.[1]?.replace(/,/g, "") || "0",
  );

  // Final total: last "Total £..." in doc (skips "Net Total")
  const allTotals = [...txt.matchAll(/\bTotal\s+£([\d,]+\.\d{2})/g)];
  const total =
    allTotals.length > 0
      ? parseFloat(allTotals[allTotals.length - 1][1].replace(/,/g, ""))
      : netTotal + vat;

  return {
    invoiceNumber,
    poNumber,
    invoiceDate,
    month,
    year,
    routeNumber,
    routeName,
    daysWorked,
    unitPrice,
    netTotal,
    vat,
    total,
    lines: lines.length > 1 ? lines : [],
    status: "unpaid",
    paidAmount: 0,
    fileName: file.name,
  };
}

/**
 * The text of a PDF as lines, as they look on the page: pieces of text at the
 * same height are one line, read left to right. (extractText runs a page
 * together, which is fine for invoices but loses which amount sits beside
 * which invoice number on a remittance.)
 */
async function extractLines(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const lines = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const pg = await pdf.getPage(i);
    const ct = await pg.getTextContent();
    const rows = [];
    ct.items
      .filter((x) => x.str && x.str.trim())
      .forEach((x) => {
        const y = x.transform[5];
        const h = Math.abs(x.transform[3]) || x.height || 10;
        // Same line when the baselines are within a third of the text height
        const row = rows.find((r) => Math.abs(r.y - y) <= h / 3);
        if (row) row.items.push(x);
        else rows.push({ y, items: [x] });
      });
    rows
      .sort((a, b) => b.y - a.y) // top of the page first
      .forEach((r) =>
        lines.push(
          r.items
            .sort((a, b) => a.transform[4] - b.transform[4])
            .map((x) => x.str.trim())
            .join(" "),
        ),
      );
  }
  return lines;
}

/**
 * Read a remittance advice PDF — known layouts exactly, anything else with
 * the general reader (see lib/remittanceReader). knownInvoices: your invoice
 * numbers. Always checked by you before it's saved.
 */
export async function parseRemittancePDF(file, { knownInvoices = [] } = {}) {
  const lines = await extractLines(file);
  return { ...readRemittance(lines, { knownInvoices }), fileName: file.name };
}
