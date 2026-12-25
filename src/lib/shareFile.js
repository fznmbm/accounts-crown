// ── Sending a file to someone ───────────────────────────────────────────────
// Websites can't attach a file to a WhatsApp chat by themselves. Phones and
// tablets can: their share screen passes the PDF to WhatsApp or email. On a
// computer the file is downloaded and the chat opens, ready to attach it.

/** UK mobile → WhatsApp format (07… → 447…), or "" when it isn't a number */
export const waNumber = (phone) => {
  let d = String(phone || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "44" + d.slice(1);
  return d.length >= 10 ? d : "";
};

/** Whether files are passed on by the share screen (touch devices only) */
const canShare = (file) =>
  window.matchMedia?.("(pointer: coarse)").matches &&
  !!navigator.canShare?.({ files: [file] });

export const downloadFile = (file) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/**
 * `text` is optional: leave it out to send the file alone.
 * Returns "shared", "cancelled" or "downloaded" (attach it in the chat)
 */
export async function sendFile({ file, text, phone }) {
  if (canShare(file)) {
    try {
      await navigator.share(text ? { files: [file], text } : { files: [file] });
      return "shared";
    } catch (e) {
      if (e.name === "AbortError") return "cancelled";
    }
  }
  downloadFile(file);
  const number = waNumber(phone);
  const message = text
    ? `?text=${encodeURIComponent(`${text} (PDF attached)`)}`
    : "";
  window.open(
    number || message
      ? `https://wa.me/${number}${message}`
      : "https://web.whatsapp.com/",
    "_blank",
  );
  return "downloaded";
}
