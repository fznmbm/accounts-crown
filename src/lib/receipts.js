// Expense receipts — stored privately in this site's own B2 bucket through
// the receipt-url edge function. The browser never holds a storage key:
// it asks the function for a short-lived link, then uploads/opens with it.
import { supabase } from "./supabase";
import { CONFIG } from "../config";
import { reportAddonCheck } from "./licence";

export const RECEIPT_ACCEPT = "image/*,application/pdf";
const MAX_BYTES = 10 * 1024 * 1024;
const TARGET_BYTES = 300 * 1024;
const MAX_SIDE = 1600;

// Friendly messages for each kind of failure
export const RECEIPT_MESSAGES = {
  not_configured:
    "Receipt storage isn't connected yet — your system provider will set this up. You can still save the expense without a receipt.",
  cors: "Receipt storage is almost set up, but uploads from this site aren't allowed yet (CORS step). Please tell your system provider.",
  offline:
    "Couldn't reach receipt storage. Check your internet connection and try again.",
  error: "Something went wrong with receipt storage. Please try again.",
};

class ReceiptError extends Error {
  constructor(reason, message) {
    super(message || RECEIPT_MESSAGES[reason] || RECEIPT_MESSAGES.error);
    this.reason = reason;
  }
}

async function ownerId() {
  if (CONFIG.ownerUserId) return CONFIG.ownerUserId;
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id || null;
}

// Calls the receipt-url edge function. Throws ReceiptError on failure.
async function callFn(action, payload = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new ReceiptError("error", "Please sign in again.");
  let res;
  try {
    res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/receipt-url`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ action, ownerId: await ownerId(), ...payload }),
      },
    );
  } catch {
    throw new ReceiptError("offline");
  }
  // 404 = function not deployed on this project yet
  if (res.status === 404) throw new ReceiptError("not_configured");
  const body = await res.json().catch(() => ({}));
  if (body.code === "not_configured") throw new ReceiptError("not_configured");
  if (!res.ok)
    throw new ReceiptError("error", body.error || RECEIPT_MESSAGES.error);
  return body;
}

// ── Photo shrinking ────────────────────────────────────────────
function canvasToBlob(canvas, quality) {
  return new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
}

// Returns a smaller JPEG for photos; PDFs and anything the browser can't
// read (e.g. HEIC on some phones) are returned unchanged.
export async function shrinkImage(file) {
  if (!file.type.startsWith("image/")) return file;
  if (file.size <= TARGET_BYTES && file.type === "image/jpeg") return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file; // can't decode here — upload the original
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // transparent PNGs → white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  let blob = null;
  for (const q of [0.8, 0.7, 0.6, 0.5, 0.4]) {
    blob = await canvasToBlob(canvas, q);
    if (blob && blob.size <= TARGET_BYTES) break;
  }
  if (!blob || blob.size >= file.size) return file;
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

// ── Platform "Connected ✓" report (once per browser session) ───
const REPORTED_KEY = "cc_receipts_reported";
function report(ok) {
  try {
    if (ok && sessionStorage.getItem(REPORTED_KEY) === "1") return;
    if (ok) sessionStorage.setItem(REPORTED_KEY, "1");
    else sessionStorage.removeItem(REPORTED_KEY);
  } catch {
    /* storage blocked — report anyway */
  }
  reportAddonCheck(CONFIG.licenceKey, "accounts", ok);
}

async function putFile(url, file) {
  let res;
  try {
    res = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
  } catch {
    // The browser blocks the request outright when the bucket's CORS rule
    // doesn't allow this site — it shows up here as a network error
    throw new ReceiptError(navigator.onLine === false ? "offline" : "cors");
  }
  if (!res.ok)
    throw new ReceiptError(
      "error",
      `Upload failed (${res.status}). Please try again.`,
    );
}

// ── Public API ─────────────────────────────────────────────────

// Uploads a receipt. Returns { path, name } to save on the expense.
export async function uploadReceipt(original) {
  if (!original) throw new ReceiptError("error", "No file chosen.");
  const okType =
    original.type.startsWith("image/") || original.type === "application/pdf";
  if (!okType)
    throw new ReceiptError("error", "Please choose a photo or a PDF.");
  const file = await shrinkImage(original);
  if (file.size > MAX_BYTES)
    throw new ReceiptError("error", "File too large — 10 MB maximum.");
  const { url, path } = await callFn("upload", {
    contentType: file.type,
    size: file.size,
  });
  try {
    await putFile(url, file);
  } catch (e) {
    if (e.reason === "cors") report(false);
    throw e;
  }
  report(true);
  return { path, name: original.name || file.name };
}

// Opens a receipt in a new tab. The tab is opened straight away (before
// waiting for the link) so phones don't treat it as a pop-up and block it.
export async function openReceipt(path) {
  const tab = window.open("", "_blank");
  try {
    const { url } = await callFn("view", { path });
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

// Downloads a receipt as a Blob (for the VAT pack ZIP). Uses the same
// short-lived view link; the bucket's CORS rule allows s3_get.
export async function fetchReceipt(path) {
  const { url } = await callFn("view", { path });
  let res;
  try {
    res = await fetch(url);
  } catch {
    throw new ReceiptError("cors");
  }
  if (!res.ok) throw new ReceiptError("error", "Couldn't download a receipt.");
  return res.blob();
}

// Deletes a receipt from storage. A missing file counts as deleted.
export async function deleteReceipt(path) {
  if (!path) return;
  await callFn("delete", { path });
}

// Full check: link → upload a tiny image → delete it. Proves the secrets,
// the bucket key and the CORS rule all work, and reports to the platform.
// Returns { ok: true } or { ok: false, reason, message }.
export async function testReceiptStorage() {
  // 1×1 white PNG
  const bytes = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    ),
    (c) => c.charCodeAt(0),
  );
  const file = new File([bytes], "test.png", { type: "image/png" });
  try {
    const { url, path } = await callFn("upload", {
      contentType: file.type,
      size: file.size,
      test: true,
    });
    await putFile(url, file);
    await callFn("delete", { path });
    try {
      sessionStorage.removeItem(REPORTED_KEY);
    } catch {
      /* ignore */
    }
    report(true);
    return { ok: true };
  } catch (e) {
    const reason = e.reason || "error";
    // "Not connected yet" is expected before setup — don't mark it as failed
    if (reason !== "not_configured" && reason !== "offline") report(false);
    return { ok: false, reason, message: e.message };
  }
}
