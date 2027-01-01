import { sendPush, pushConfigured } from "./push";
import { appUrlFrom } from "./app-url";

// Persisted alert is created atomically by the DB; this is an optional
// additional phone delivery for the newly recorded punch. No unrelated
// companies, anonymous recipients or raw employee reasons are included.
export async function pushLateArrival(sb, entry, locationName, req) {
  if (!entry?.late_reason_required || !pushConfigured()) return;
  const { data: targets, error } = await sb.from("company_members")
    .select("id").eq("company_id", entry.company_id)
    .in("role", ["owner", "admin", "manager", "supervisor"]);
  if (error) throw error;
  const ids = (targets || []).map(row => row.id).filter(id => id !== entry.member_id);
  if (!ids.length) return;
  const { data: subs, error: subError } = await sb.from("push_subscriptions")
    .select("id, endpoint, p256dh, auth").eq("company_id", entry.company_id).in("member_id", ids);
  if (subError) throw subError;
  for (const sub of subs || []) {
    await sendPush(sub, {
      title: "Late employee arrival",
      body: `An employee has clocked in late at ${String(locationName || "their assigned location").slice(0, 100)}. See the manager alerts.`,
      tag: `late-arrival-${entry.id}`,
      url: `${appUrlFrom(req)}/app/${entry.company_id}/time`,
    });
  }
}
