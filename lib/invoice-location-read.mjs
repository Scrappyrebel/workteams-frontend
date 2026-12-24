import { readSupplyRows } from "./supply-register-read.mjs";

// Migration 023 moves phone and private access notes to location_private.
// Never select the removed locations.client_phone column or private notes.
// Caller is the existing invoice owner/admin surface; RLS remains the
// server-side authority. A failed read is not a verified blank contact.
export async function readInvoiceLocations(sb, companyId, includeContact = true) {
  const failed = { data: null, error: { message: "Client locations could not be verified" } };
  if (!companyId) return failed;
  const sites = await readSupplyRows(() => sb.from("locations")
    .select("id, company_id, name, client_name", { count: "exact" })
    .eq("company_id", companyId).order("name").order("id"));
  if (sites.error || !Array.isArray(sites.data) || sites.data.some(r => r.company_id !== companyId)) return failed;
  const publicSites = sites.data.map(({ id, company_id, name, client_name }) => ({ id, company_id, name, client_name }));
  // Non-draft detail requires site labels, not private contact lookup.
  if (!includeContact) return { data: publicSites, error: null };
  const ids = new Set(publicSites.map(s => s.id));
  const contacts = await readSupplyRows(() => sb.from("location_private")
    .select("id:location_id, location_id, company_id, client_phone", { count: "exact" })
    .eq("company_id", companyId).order("location_id"));
  if (contacts.error || !Array.isArray(contacts.data) || contacts.data.some(r =>
      r.company_id !== companyId || r.id !== r.location_id || !ids.has(r.location_id) ||
      !Object.hasOwn(r, "client_phone") || (r.client_phone !== null && typeof r.client_phone !== "string"))) return failed;
  const byLocation = new Map(contacts.data.map(r => [r.location_id, r.client_phone]));
  return { data: publicSites.map(s => ({ ...s, client_phone: byLocation.get(s.id) || "" })), error: null };
}
