// Only used after the existing company-scoped walkthrough parent read.
// Keep the same child query and stable ordering; fail on inconsistent counts,
// incomplete pages, duplicate IDs or an unexpected parent. No writes.
import { readInspectionRelatedRows } from "./inspection-related-read.mjs";

export function readWalkthroughAreas(sb, walkthroughId) {
  if (!walkthroughId) throw new Error("Walkthrough identity unavailable");
  return readInspectionRelatedRows(() => sb.from("walkthrough_areas")
    .select("*", { count: "exact" })
    .eq("walkthrough_id", walkthroughId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id"), row => row.walkthrough_id === walkthroughId);
}
