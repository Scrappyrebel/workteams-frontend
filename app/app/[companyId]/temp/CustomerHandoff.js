"use client";

import {useEffect,useRef,useState} from "react";
import {supabase} from "../../../../lib/supabase";
import {HANDOFF_MAX_AGE_MS,HANDOFF_DRAFT_MAX_AGE_MS,readHandoffSnapshot,reviewHandoff,snapshotKey} from "../../../../lib/temp-handoff-review.mjs";

const emptyForm = () => ({timeZone:"",agencyContact:"",breaks:"",placementDate:"",detailsVerified:false,revision:false,supersedes:"",approvedNames:{}});

// Manager-only internal order panel (mounted by the existing manager view).
// All input is deliberately session-only; no customer messages or writes.
export default function CustomerHandoff({companyId,orderId}) {
  const [snapshot,setSnapshot] = useState(null);
  const [form,setForm] = useState(emptyForm);
  const [draft,setDraft] = useState(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const generation = useRef(0);
  const running = useRef(false);
  const invalidate = () => {
    generation.current++;
    running.current=false;
    setBusy(false);
    setDraft(null);
    setSnapshot(null);
    setForm(emptyForm());
  };
  useEffect(() => {
    const hide = () => { if(document.hidden) invalidate(); };
    document.addEventListener("visibilitychange",hide);
    return () => {generation.current++;document.removeEventListener("visibilitychange",hide);};
  },[]);
  useEffect(()=>{
    if(!snapshot)return;
    const timer=setTimeout(()=>{invalidate();setMessage("Review expired. Reload current records before preparing a draft.");},HANDOFF_MAX_AGE_MS);
    return ()=>clearTimeout(timer);
  },[snapshot]);

  useEffect(()=>{
    if(!draft)return;
    const timer=setTimeout(()=>{invalidate();setMessage("Draft expired. Recheck current records before preparing another draft.");},HANDOFF_DRAFT_MAX_AGE_MS);
    return ()=>clearTimeout(timer);
  },[draft]);

  async function load(generate=false) {
    if(running.current)return;
    const prior=snapshot;
    const input=form;
    if(!generate){setSnapshot(null);setForm(emptyForm());}
    const id=++generation.current;
    running.current=true;setBusy(true);setMessage("");setDraft(null);
    try {
      const fresh=await readHandoffSnapshot(supabase(),companyId,orderId);
      if(id!==generation.current)return;
      if(generate && prior && snapshotKey(prior)===snapshotKey(fresh)){
        const result=reviewHandoff(fresh,companyId,input);
        setSnapshot(fresh);
        if(result.ready)setDraft(result.text);
        else setMessage("Draft on hold: "+result.blockers.join("; "));
      }else{
        setSnapshot(fresh);setForm(emptyForm());
        if(generate)setMessage("Records changed. Review the new snapshot and verify details again.");
      }
    }catch(e){
      if(id!==generation.current)return;
      setSnapshot(null);setForm(emptyForm());
      setMessage(e instanceof Error?e.message:"Could not verify current records.");
    }finally{
      if(id===generation.current){running.current=false;setBusy(false);}
    }
  }
  const edit=(key,value)=>{setDraft(null);setForm(f=>({...f,[key]:value}));};
  const review=snapshot?reviewHandoff(snapshot,companyId,form):null;
  const direct=snapshot?.order.engagement_type==="direct_hire";
  return <details className="card" style={{marginTop:10,padding:12}} onToggle={e=>{if(!e.currentTarget.open)invalidate();}}>
    <summary style={{cursor:"pointer",fontWeight:600}}>Customer handoff — internal draft</summary>
    <p style={{fontSize:13}}>Load and verify current client, assignment and pricing records. This view does not send messages, record acknowledgments, authorize placement or change assignments. Review expires after five minutes; generated drafts expire after one minute.</p>
    <button type="button" className="btn-ghost" disabled={busy} onClick={()=>load()}>{busy?"Checking…":"Load current records"}</button>
    {message&&<p role="status" style={{color:"var(--warn, #9a6700)"}}>{message}</p>}
    {snapshot&&<fieldset disabled={busy} style={{border:"none",padding:0,margin:0,minWidth:0}}>
      <p>{snapshot.order.client_profile_id ? "Linked client profile" : "Exact company-scoped client match (not a saved order link)"}</p>
      <p><strong>{snapshot.order.customer_name}</strong> · {direct?"Direct hire":snapshot.order.engagement_type==="temp_to_hire"?"Temp-to-hire":"Temporary staffing"}<br/>{snapshot.order.site_address}</p>
      <p>Requested: {snapshot.order.cleaners_needed} · {review.workers.length} accepted record(s) available for review.</p>
      <details><summary>Recorded customer details to verify</summary>
        <p>Recipient: {snapshot.agreement.client_contact_name} · {snapshot.agreement.client_contact_email}</p>
        <p>Site contact: {snapshot.order.on_site_contact_name} · {snapshot.order.on_site_contact_phone}</p>
        <p>Duties: {snapshot.order.job_details} · Limits: {snapshot.profile.off_limits || "Not recorded"}</p>
        <p>Access: {snapshot.profile.access_info} · Parking: {snapshot.profile.parking_info || "Not recorded"}</p>
        <p>Client restrictions: {snapshot.profile.do_not_return?.length ? "Review the do-not-return list in client intake before proceeding." : "No do-not-return entries on file."}</p>
        <p>Hazards: {snapshot.profile.hazards} · PPE: {snapshot.profile.ppe_required || "Not recorded"}</p>
        {!direct&&<p>Shift: {snapshot.order.job_date} · {snapshot.order.shift_start}–{snapshot.order.shift_end}</p>}
        <p>{direct?"Proposed placement fee: $"+(Number(snapshot.order.quoted_cents)/100).toFixed(2):"Issued bill rate: $"+Number(snapshot.rate?.bill_rate).toFixed(2)+"/hr per worker"} · Payment terms: {direct?snapshot.agreement.payment_terms:snapshot.rate?.payment_terms}</p>
      </details>
      <div style={{display:"grid",gap:10,marginTop:12}}>
        <label>Verified worksite time zone <input style={{width:"100%"}} value={form.timeZone} onChange={e=>edit("timeZone",e.target.value)} placeholder="America/Chicago (example)"/></label>
        <label>Verified agency contact and escalation <input style={{width:"100%"}} value={form.agencyContact} onChange={e=>edit("agencyContact",e.target.value)}/></label>
        {direct?<label>Agreed proposed placement date <input type="date" value={form.placementDate} onChange={e=>edit("placementDate",e.target.value)}/></label>:
          <label>Agreed breaks <input style={{width:"100%"}} value={form.breaks} onChange={e=>edit("breaks",e.target.value)}/></label>}
        {review.workers.map(w=><label key={w.id} style={{display:"flex",gap:8,alignItems:"flex-start"}}>
          <input type="checkbox" disabled={!w.ready} checked={w.approved} onChange={e=>edit("approvedNames",{...form.approvedNames,[w.id]:e.target.checked?w.name:""})}/>
          <span>{w.name||"Unverified worker identity"} — {w.ready?"I verified this exact display name is approved for this customer.":"Worker readiness review required."}</span>
        </label>)}
        <label><input type="checkbox" checked={form.detailsVerified} onChange={e=>edit("detailsVerified",e.target.checked)}/> I verified the intended recipient, duties and limits, worksite and local time, access, safety, and agreed billing terms, client restrictions, and worker eligibility against the current approved records.</label>
        <label><input type="checkbox" checked={form.revision} onChange={e=>edit("revision",e.target.checked)}/> This draft revises an earlier confirmation</label>
        {form.revision&&<label>Earlier confirmation reference <input style={{width:"100%"}} value={form.supersedes} onChange={e=>edit("supersedes",e.target.value)}/></label>}
      </div>
      {!review.ready&&<div role="status" style={{marginTop:10}}><strong>Draft on hold</strong><ul>{review.blockers.map(b=><li key={b}>{b}</li>)}</ul></div>}
      <button type="button" className="btn-primary" style={{marginTop:10}} disabled={!review.ready||busy} onClick={()=>load(true)}>Recheck records and prepare draft</button>
    </fieldset>}
    {draft&&<div><h4>Internal preview — not sent</h4><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontFamily:"inherit",padding:12}}>{draft}</pre></div>}
  </details>;
}
