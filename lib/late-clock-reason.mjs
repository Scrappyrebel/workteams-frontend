// Ordinary employee clock-out requires a reason only for a persisted
// late arrival. No client flag can turn the server requirement off.
export function lateReasonForClockOut(entry, reason) {
  if (entry?.late_reason_required !== true) return { ok: true, reason: null };
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text || text.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return { ok: false, error: "Enter one reason for your late arrival (1–500 characters) before finishing. Your original finishing tap is retained for retry." };
  }
  return { ok: true, reason: text };
}
