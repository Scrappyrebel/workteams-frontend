const present = (value) => String(value || "").trim().length > 0;

export function tempOfferReadiness(offer = {}) {
  const blockers = [];
  if (!present(offer.tempMemberId)) blockers.push("worker is missing");
  if (!present(offer.clientName)) blockers.push("client name is missing");
  if (!present(offer.siteAddress)) blockers.push("site address is missing");
  if (!present(offer.shiftDate)) blockers.push("shift date is missing");
  if (!present(offer.startTime) || !present(offer.endTime)) blockers.push("shift start and end are required");
  if (!(Number(offer.payRate) > 0)) blockers.push("pay rate must be greater than zero");
  if (!present(offer.reportTo)) blockers.push("report-to contact is missing");
  if (!present(offer.accessInfo)) blockers.push("site access instructions are missing");
  if (offer.respondBy && offer.shiftDate && offer.startTime) {
    const deadline = new Date(offer.respondBy);
    const start = new Date(`${offer.shiftDate}T${offer.startTime}`);
    if (!Number.isNaN(deadline.getTime()) && !Number.isNaN(start.getTime()) && deadline >= start) blockers.push("response deadline must be before shift start");
  }
  return { ready: blockers.length === 0, blockers };
}

export function tempOfferResponseState(offer = {}, now = new Date()) {
  if (offer.status !== "offered") return { open: false, expired: false, reason: "offer is no longer open" };
  if (offer.respond_by) {
    const deadline = new Date(offer.respond_by);
    if (!Number.isNaN(deadline.getTime()) && deadline.getTime() < now.getTime()) return { open: false, expired: true, reason: "offer response deadline passed" };
  }
  return { open: true, expired: false, reason: "" };
}
