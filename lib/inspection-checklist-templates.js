// Company-owned inspection checklist templates (migration 084).
//
// Inspections have always run on one standard checklist — the same
// 8 items for every company, location and kind of site — and the
// starter plans only re-order or focus those items. Migration 084
// adds storage for a company's own templates: a named, ordered list
// of checklist item labels, optionally labelled with a site type in
// the company's own words and optionally linked to one location.
//
// Everything here is fail-soft, the established pattern (068/073/
// 075/076): until migration 084 has run the table simply is not
// there, the calls below fail quietly, and inspections save and
// render exactly as they always have — the standard checklist is
// always the fallback, and a template is only ever used for an
// inspection whose inspector picked it at start. Existing sections
// and their stored labels are never rewritten by anything here:
// sections saved from a template store the template's labels as
// their checklist, in the same shape they have always stored them.

export const MAX_TEMPLATE_ITEMS = 40;
export const MAX_TEMPLATE_ITEM_LENGTH = 160;
export const MAX_TEMPLATE_NAME_LENGTH = 120;

// Clean a raw list of would-be item labels (an array of strings, or
// one-per-line text from the template form) into the stored shape:
// trimmed, non-empty, at most MAX_TEMPLATE_ITEM_LENGTH characters
// each, de-duplicated case-insensitively (first spelling wins), and
// capped at MAX_TEMPLATE_ITEMS entries, order preserved.
export function sanitizeTemplateItems(raw) {
  const lines = Array.isArray(raw) ? raw : String(raw || "").split("\n");
  const seen = new Set();
  const items = [];
  for (const line of lines) {
    const label = String(line || "").trim().slice(0, MAX_TEMPLATE_ITEM_LENGTH);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(label);
    if (items.length >= MAX_TEMPLATE_ITEMS) break;
  }
  return items;
}

// Normalise one stored template row for the page: items always an
// array of clean label strings, whatever jsonb handed back.
export function normalizeChecklistTemplate(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: String(row.name || "").trim(),
    site_type: row.site_type ? String(row.site_type).trim() : "",
    location_id: row.location_id || null,
    items: sanitizeTemplateItems(Array.isArray(row.items) ? row.items : []),
    created_at: row.created_at || null,
  };
}

// Load the company's templates, oldest first. Any failure — above
// all the table not existing yet — returns { templates: [], available:
// false } and the caller renders the standard-checklist behaviour
// exactly as it did before migration 084.
export async function loadChecklistTemplates(sb, companyId) {
  try {
    const { data, error } = await sb
      .from("inspection_checklist_templates")
      .select("id, name, site_type, location_id, items, created_at")
      .eq("company_id", companyId)
      .order("created_at", { ascending: true });
    if (error || !data) return { templates: [], available: false };
    return {
      templates: data.map(normalizeChecklistTemplate).filter((t) => t && t.name),
      available: true,
    };
  } catch {
    return { templates: [], available: false };
  }
}

// Validate a new form without silently shortening or discarding checklist
// lines. Legacy stored rows continue to use their existing normalizer.
export function validateTemplateDraft({ companyId, name, siteType, locationId, itemsText, createdBy, locations }) {
  if (typeof companyId !== "string" || !companyId || typeof createdBy !== "string" || !createdBy)
    return { error: "Your company or inspector is unavailable. Reopen inspections." };
  if (typeof name !== "string" || !name.trim()) return { error: "Name the template first." };
  const cleanName = name.trim();
  if (cleanName.length > MAX_TEMPLATE_NAME_LENGTH) return { error: "Template name must be 120 characters or fewer." };
  if (typeof siteType !== "string" || typeof locationId !== "string" || !Array.isArray(locations))
    return { error: "Check your template location and site type." };
  if (locationId && !locations.some(location => location.id === locationId))
    return { error: "Choose a location from the loaded company locations." };
  if (typeof itemsText !== "string") return { error: "Enter checklist items one per line." };
  const items = itemsText.split("\n").map(line => line.trim()).filter(Boolean);
  if (!items.length) return { error: "Add at least one checklist item — one item per line." };
  if (items.length > MAX_TEMPLATE_ITEMS) return { error: "Use no more than 40 checklist items per template." };
  if (items.some(item => item.length > MAX_TEMPLATE_ITEM_LENGTH))
    return { error: "Each checklist item must be 160 characters or fewer." };
  if (new Set(items.map(item => item.toLowerCase())).size !== items.length)
    return { error: "Remove duplicate checklist items before saving." };
  return { row: { company_id: companyId, name: cleanName, site_type: siteType.trim() || null,
    location_id: locationId || null, items, created_by: createdBy } };
}

export async function saveChecklistTemplate(sb, draft) {
  const validated = validateTemplateDraft(draft);
  if (validated.error) return validated;
  const row = validated.row;
  const uncertain = { error: "Could not confirm that the template saved. Check the saved templates before trying again." };
  try {
    const { data, error } = await sb
      .from("inspection_checklist_templates")
      .insert(row)
      .select("id, company_id, name, site_type, location_id, items, created_by, created_at")
      .single();
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205")
        return { error: "Checklist templates are unavailable in this database. Your draft is retained." };
      return uncertain;
    }
    if (!data || typeof data.id !== "string" || !data.id ||
        data.company_id !== row.company_id || data.created_by !== row.created_by ||
        data.name !== row.name || data.site_type !== row.site_type || data.location_id !== row.location_id ||
        !Array.isArray(data.items) || data.items.length !== row.items.length ||
        data.items.some((item, index) => item !== row.items[index])) return uncertain;
    return { template: normalizeChecklistTemplate(data) };
  } catch {
    return uncertain;
  }
}

// Delete one template (RLS allows owner / admin only). Deleting a
// template never touches inspections already recorded with it —
// their sections stored the labels themselves.
export async function deleteChecklistTemplate(sb, templateId) {
  try {
    const { error } = await sb.from("inspection_checklist_templates").delete().eq("id", templateId);
    if (error) return { error: "Could not delete that template: " + error.message };
    return {};
  } catch {
    return { error: "Could not delete that template." };
  }
}

// Count stored per-item results per inspection (migration 076) for
// the list: how many items were recorded with an outcome or score,
// and how many were marked Issue. Any failure — above all the 076
// table not existing yet — returns {} and the list renders exactly
// as it did before.
export async function loadInspectionResultCounts(sb, inspectionIds) {
  try {
    const ids = [...new Set((inspectionIds || []).filter(Boolean))];
    if (ids.length === 0) return {};
    const { data, error } = await sb
      .from("inspection_checklist_results")
      .select("inspection_id, outcome")
      .in("inspection_id", ids);
    if (error || !data) return {};
    const counts = {};
    for (const r of data) {
      if (!counts[r.inspection_id]) counts[r.inspection_id] = { resulted: 0, issues: 0 };
      counts[r.inspection_id].resulted += 1;
      if (r.outcome === "issue") counts[r.inspection_id].issues += 1;
    }
    return counts;
  } catch {
    return {};
  }
}
