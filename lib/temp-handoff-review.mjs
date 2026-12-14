// Internal staffing-only draft preparation. Uses existing authorized reads,
// never writes or sends anything, and never grants dispatch permission.
import { buildCustomerHandoff } from './temp-customer-handoff.mjs';
import { tempClientReadiness, tempAgreementReadiness } from './temp-client-readiness.mjs';
import { tempOrderReadiness } from './temp-order-readiness.mjs';
import { tempDispatchReadiness } from './temp-dispatch-readiness.mjs';
import { laneGateStatus, mergeTestRecords, testRecordsFromSkills, testRecordsFromTableRows } from './temp-tests.js';

const clean = v => typeof v === 'string' ? v.trim() : '';
const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const validTime = v => /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v || '');
const validZone = v => {
  if (!clean(v) || !v.includes('/')) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: v }); return true; } catch { return false; }
};
const positive = v => Number.isFinite(Number(v)) && Number(v) > 0;
const money = v => '$' + Number(v).toFixed(2);
const complete = (result, label) => {
  if (result.error || !Array.isArray(result.data) || result.count !== result.data.length || result.data.length >= 500)
    throw new Error(`Unable to verify complete ${label}; refresh before preparing a draft.`);
  return result.data;
};
const one = (rows, label) => {
  if (rows.length !== 1) throw new Error(`Exactly one current ${label} is required.`);
  return rows[0];
};
const sorted = rows => [...rows].sort((a,b) => String(a.id).localeCompare(String(b.id)));
export const HANDOFF_MAX_AGE_MS = 5 * 60_000;
export const HANDOFF_DRAFT_MAX_AGE_MS = 60_000;

// All reads use the caller's existing authenticated Supabase client and
// existing RLS. The scope checks here are draft integrity checks, not auth.
export async function readHandoffSnapshot(db, companyId, orderId) {
  if (!companyId || !orderId) throw new Error('Select an order first.');
  const read = (table, cols, filters, ids) => {
    let q = db.from(table).select(cols, {count:'exact'});
    for (const [key,value] of Object.entries(filters)) q = q.eq(key,value);
    if (ids) q = q.in(ids[0], ids[1]);
    return q.order('id').limit(500);
  };
  const order = one(complete(await read('temp_job_requests',
    'id,company_id,client_profile_id,customer_name,customer_email,site_address,status,engagement_type,staffing_type,cleaners_needed,hours_requested,job_date,shift_start,shift_end,recurring_days,recurring_until,on_site_contact_name,on_site_contact_phone,job_details,bill_rate_confirmed,quoted_cents,updated_at',
    {company_id:companyId,id:orderId}), 'order records'), 'order');
  if (order.company_id !== companyId || order.id !== orderId)
    throw new Error('Current company order is required.');
  // Legacy/public orders may have no client_profile_id. Do not guess or
  // persist a link: require a unique exact company-scoped match on name,
  // email AND worksite plus the manager's explicit review.
  if (!order.client_profile_id && ![order.customer_name,order.customer_email,order.site_address].every(clean))
    throw new Error('Order has no linked profile or complete exact-match details.');
  const profileFilters = order.client_profile_id ? {company_id:companyId,id:order.client_profile_id} :
    {company_id:companyId,business_name:order.customer_name,email:order.customer_email,site_address:order.site_address};
  const profile = one(complete(await read('temp_client_profiles',
    'id,company_id,business_name,contact_first,contact_last,email,phone,site_address,site_city,on_site_contact_name,on_site_contact_phone,task_checklist,off_limits,access_info,parking_info,hazards,ppe_required,payment_terms,bg_check_required,drug_test_required,do_not_return,updated_at',
    profileFilters),'client profiles'),'matching client profile');
  if (profile.company_id !== companyId || (order.client_profile_id && profile.id !== order.client_profile_id))
    throw new Error('Current company client profile is required.');
  const [assignments, agreements, rates] = await Promise.all([
    read('temp_assignments','id,job_request_id,member_id,status,updated_at',{job_request_id:orderId}),
    read('temp_client_agreements','id,company_id,client_profile_id,client_legal_name,client_contact_name,client_contact_email,client_billing_address,status,payment_terms,markup_percent,ot_bill_multiplier,min_hours_per_shift,duties,signed_at,updated_at',{company_id:companyId,client_profile_id:profile.id,status:'signed'}),
    order.engagement_type === 'direct_hire' ? Promise.resolve({data:[],count:0}) : read('temp_rate_confirmations','id,company_id,job_request_id,client_profile_id,agreement_id,version,status,client_name,client_email,site_address,job_date,shift_start,shift_end,headcount,hours_requested,bill_rate,ot_bill_multiplier,min_hours_per_shift,payment_terms,bg_check_required,drug_test_required,issued_at,updated_at',{company_id:companyId,job_request_id:orderId,status:'issued'})
  ]);
  const linked = complete(assignments,'assignments');
  if (linked.some(a => a.job_request_id !== orderId || !clean(a.member_id))) throw new Error('Assignment linkage is incomplete.');
  const members = [...new Set(linked.filter(a=>a.status==='accepted').map(a=>a.member_id))].sort();
  const workerRead = (table,cols,key) => members.length ? read(table,cols,{company_id:companyId},[key,members]) : Promise.resolve({data:[],count:0});
  const [roster, applications, skills, tests] = await Promise.all([
    workerRead('company_members','id,company_id,display_name,role','id'),
    workerRead('temp_applications','id,company_id,member_id,status,bg_check_consent,bg_check_status,drug_test_status,staffing_types,separated_at,created_at,updated_at','member_id'),
    workerRead('temp_member_skills','id,company_id,member_id,skill,created_at','member_id'),
    workerRead('temp_test_records','id,company_id,member_id,test_key,passed,score,created_at,expires_at','member_id')
  ]);
  const snapshot = {
    order, assignments:sorted(linked),
    profile,
    agreement:one(complete(agreements,'signed agreements'),'signed agreement'),
    rate:order.engagement_type==='direct_hire' ? null : one(complete(rates,'issued rates'),'issued rate confirmation'),
    roster:sorted(complete(roster,'worker roster')),
    applications:sorted(complete(applications,'worker applications')),
    skills:sorted(complete(skills,'worker skill records')),
    tests:sorted(complete(tests,'worker test records'))
  };
  return snapshot;
}

export function snapshotKey(snapshot) { return JSON.stringify(snapshot); }

// The manager-entered fields are review-only: no persisted approval is
// inferred from a roster name, a company-wide timezone, or a quote.
export function reviewHandoff(s, companyId, input = {}, now = new Date()) {
  const blockers = [];
  const hold = reason => blockers.push(reason);
  const fail = () => ({ ready:false, blockers:[...new Set(blockers)], text:null, workers:[] });
  if (!s?.order || !companyId || s.order.company_id !== companyId) { hold('Order scope is unavailable.'); return fail(); }
  const {order:o, profile:p, agreement:g, rate:r} = s;
  const scope = row => row && row.company_id === companyId;
  if (!scope(p) || (o.client_profile_id ? p.id !== o.client_profile_id : (!clean(o.customer_email) || p.email !== o.customer_email || p.business_name !== o.customer_name || p.site_address !== o.site_address)) || !scope(g) || g.client_profile_id !== p.id ||
      ![s.roster,s.applications,s.skills,s.tests,s.assignments].every(Array.isArray) ||
      [...s.roster,...s.applications,...s.skills,...s.tests].some(row=>!scope(row)) ||
      s.assignments.some(a=>a.job_request_id!==o.id || !clean(a.member_id))) {
    hold('Linked records do not match the selected company and order.'); return fail();
  }
  if (!['temp','temp_to_hire','direct_hire'].includes(o.engagement_type)) hold('Unknown engagement type.');
  if (!['pending','quoted','paid','assigned','in_progress'].includes(o.status)) hold('Order is no longer open.');
  const direct = o.engagement_type === 'direct_hire';
  blockers.push(...tempOrderReadiness(o).blockers,...tempClientReadiness(p).blockers,...tempAgreementReadiness(g).blockers);
  if (g.status!=='signed' || !g.signed_at) hold('A signed agreement is required.');
  if (clean(p.business_name)!==clean(o.customer_name) || clean(p.site_address)!==clean(o.site_address))
    hold('Order and client profile names or worksites differ; reconcile them in intake.');
  if (!clean(o.customer_email) || clean(o.customer_email).toLowerCase()!==clean(g.client_contact_email).toLowerCase())
    hold('Order recipient does not match the signed agreement contact.');
  if (!clean(o.on_site_contact_name) || !clean(o.on_site_contact_phone) ||
      clean(o.on_site_contact_name)!==clean(p.on_site_contact_name) || clean(o.on_site_contact_phone)!==clean(p.on_site_contact_phone))
    hold('Verify the same worksite contact on the order and client profile.');
  if (!clean(o.job_details)) hold('Approved duties are missing from the order.');
  if (!clean(p.ppe_required)) hold('Record PPE requirements, including an explicit none if applicable.');
  const requested = Number(o.cleaners_needed);
  if (!Number.isSafeInteger(requested) || requested < 1) hold('Invalid requested worker count.');
  const ids = new Set(), accepted = [];
  const known = new Set(['offered','accepted','declined','completed','no_show']);
  for (const a of s.assignments) {
    if (!known.has(a.status) || ids.has(a.member_id)) hold('Ambiguous assignment records; reconcile before generating.');
    ids.add(a.member_id);
    if (a.status==='completed') hold('Completed assignments require a separate closeout review.');
    if (a.status==='accepted') accepted.push(a);
  }
  if (accepted.length>requested) hold('Accepted coverage exceeds requested coverage.');
  if (!direct) {
    if (o.recurring_days?.length || o.recurring_until) hold('Recurring work requires individually verified dated coverage; prepare separate dated orders.');
    if (!validDate(o.job_date) || !validTime(o.shift_start) || !validTime(o.shift_end) || o.shift_start===o.shift_end) hold('A valid dated shift with distinct start/end times is required.');
    if (!scope(r) || r.job_request_id!==o.id || r.client_profile_id!==p.id || r.agreement_id!==g.id ||
        r.status!=='issued' || !r.issued_at || r.client_name!==o.customer_name || r.client_email!==o.customer_email ||
        r.site_address!==o.site_address || r.job_date!==o.job_date || r.shift_start!==o.shift_start || r.shift_end!==o.shift_end ||
        Number(r.headcount)!==requested || Number(r.hours_requested)!==Number(o.hours_requested) ||
        !positive(r.bill_rate) || Number(r.bill_rate)!==Number(o.bill_rate_confirmed) ||
        !positive(r.min_hours_per_shift) || !(Number(r.ot_bill_multiplier)>=1) || !clean(r.payment_terms)) hold('The issued rate confirmation must match this order and signed agreement.');
  } else if (!positive(o.quoted_cents)) hold('Direct-hire placement fee is missing.');
  if (!validZone(input.timeZone)) hold('Verify the worksite IANA time zone, e.g. America/Chicago.');
  if (!clean(input.agencyContact)) hold('Verify the agency contact and escalation details.');
  if (!direct && !clean(input.breaks)) hold('Verify agreed breaks (or explicitly enter none).');
  if (direct && !validDate(input.placementDate)) hold('Verify the agreed proposed placement start date.');
  if (input.detailsVerified!==true) hold('Manager must verify recipient, duties, access, safety, dates and pricing against current approved records.');
  if (input.revision===true && !clean(input.supersedes)) hold('Identify the earlier confirmation being superseded.');
  const localParts = validZone(input.timeZone) ? Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:input.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value])) : null;
  const localToday = localParts ? `${localParts.year}-${localParts.month}-${localParts.day}` : now.toISOString().slice(0,10);
  const date = direct ? input.placementDate : o.job_date;

  let endDate = o.job_date;
  if (!direct && validDate(o.job_date) && validTime(o.shift_start) && validTime(o.shift_end) && o.shift_end < o.shift_start) {
    endDate = new Date(Date.parse(o.job_date)+86400000).toISOString().slice(0,10);
  }
  if (direct && validDate(date) && date < localToday) hold('Past placements need closeout review instead of a new confirmation.');
  if (!direct && validDate(endDate) && (endDate < localToday || (endDate === localToday && localParts && validTime(o.shift_end) && o.shift_end.slice(0,5) <= `${localParts.hour}:${localParts.minute}`))) hold('This shift has ended; use closeout review.');
  const validityDate = [localToday,date,endDate].filter(validDate).sort().at(-1);
  const workers = accepted.map(a => {
    const matches = s.roster.filter(m=>m.id===a.member_id && m.role==='employee');
    const apps = s.applications.filter(m=>m.member_id===a.member_id);
    const member = matches.length===1 ? matches[0] : null;
    const app = apps.length===1 ? apps[0] : null;
    const records = mergeTestRecords(testRecordsFromSkills(s.skills.filter(m=>m.member_id===a.member_id)),testRecordsFromTableRows(s.tests.filter(m=>m.member_id===a.member_id)));
    const lane = o.staffing_type;
    const laneGate = laneGateStatus(records,lane,validityDate);
    const ready = app && member && clean(member.display_name) && !app.separated_at &&
      ['cleaning','office','manufacturing','hospitality','general_labor'].includes(lane) &&
      app.staffing_types?.includes(lane) && !p.do_not_return?.some(entry=>[a.member_id,member.display_name].some(v=>clean(v).toLowerCase()===clean(entry).toLowerCase())) &&
      tempDispatchReadiness({application:app,request:{bg_check_required:p.bg_check_required || r?.bg_check_required,drug_test_required:p.drug_test_required || r?.drug_test_required},laneGate}).ready;
    if (!ready) hold('At least one accepted worker needs current readiness or identity review.');
    // No automatic name disclosure. Manager must confirm the exact recorded
    // display name is approved for this customer for this draft snapshot.
    const approved = ready && input.approvedNames?.[a.member_id]===member.display_name;
    if (!approved) hold('Customer-approved display names must be explicitly verified.');
    return {id:a.member_id,name:member?.display_name || '',ready:!!ready,approved:!!approved};
  });
  if (blockers.length) return {...fail(),workers};
  const billing = direct ? `${money(o.quoted_cents/100)} placement fee; ${g.payment_terms}` :
    `${money(r.bill_rate)}/hour per worker; overtime ${r.ot_bill_multiplier}x; minimum ${r.min_hours_per_shift} hours; ${r.payment_terms}; rate confirmation #${r.version}`;
  const formatted = buildCustomerHandoff({
    reference:o.id,clientName:o.customer_name,siteAddress:o.site_address,
    reportTo:`${o.on_site_contact_name} (${o.on_site_contact_phone})`,
    duties:o.job_details + (clean(p.off_limits) ? `; limits: ${p.off_limits}` : ''),
    billingTerms:billing,agencyContact:input.agencyContact,workerCount:requested,status:o.status,
    staffingType:o.engagement_type,shiftDate:o.job_date,startTime:o.shift_start,
    endTime:endDate!==o.job_date ? `${o.shift_end} on ${endDate}` : o.shift_end,timeZone:input.timeZone,
    accessInfo:[p.access_info,p.parking_info].filter(clean).join('; '),
    safetyInstructions:`Hazards: ${p.hazards}; PPE: ${p.ppe_required}; site training: ${g.duties.site_training}; PPE responsibility: ${g.duties.ppe}; injury reporting: ${g.duties.injury_reporting}`
  },workers.map(w=>({orderReference:o.id,workerId:w.id,status:'accepted',customerDisplayName:w.name})));
  if (!formatted.ready) return {...formatted,workers};
  let text = formatted.text;
  if (direct) text = text.replace('Confirmed workers:', 'Accepted candidates:') + `\nProposed placement date: ${input.placementDate} (${input.timeZone})\nAccess: ${[p.access_info,p.parking_info].filter(clean).join('; ')}\nSafety: Hazards: ${p.hazards}; PPE: ${p.ppe_required}; site training: ${g.duties.site_training}; PPE responsibility: ${g.duties.ppe}; injury reporting: ${g.duties.injury_reporting}\nPlacement has not been marked completed.`;
  else text += `\nAgreed breaks: ${input.breaks}`;
  if (input.revision) text = `Revised draft — supersedes reference: ${input.supersedes}\n` + text;
  return {...formatted,kind:direct && formatted.confirmed?'placement_confirmation':formatted.kind,workers,text:
    `INTERNAL DRAFT — NOT SENT OR AUTHORIZED FOR DISPATCH\n${direct?'Direct hire':o.engagement_type==='temp_to_hire'?'Temp-to-hire':'Temporary staffing'}\nRecipient: ${g.client_contact_name} <${g.client_contact_email}>\n${text}\nPlease acknowledge receipt after authorized release. Changes require a revised confirmation.`};
}
