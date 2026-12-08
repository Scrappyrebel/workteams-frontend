"use client";
import {useState} from "react";
import {reviewQueue} from "../../../../lib/agencyQueue.mjs";
const steps=["Client intake and scope","Site walkthrough and access","Tools, supplies and responsible party","Required skills and current credentials","Onboarding and agreement records","Client rate confirmation","Offer response and replacement plan","Site contact and escalation instructions","Client feedback and incident follow-up","Invoice review and assignment closeout"];
function Handoff({row}){
 const [notes,set]=useState({});
 const summary=[row.name,row.date,row.role,...row.issues,...steps.map(s=>s+" — "+(notes[s]?.trim()||"Review pending"))].join("\n");
 return <details><summary>{row.name} · {row.date||"Date pending"} · {row.role} · {row.issues.length} checks flagged</summary>
 <p>Accepted or working in loaded records {row.confirmed}. Additional confirmations needed {row.gap??"unknown"}.</p>
 <p>{row.issues.join(" · ")||"No automatic flags. Verify the original records before dispatch."}</p>
 <p>Working notes only. Copy before leaving or filtering. Keep sensitive details in authorized records. No assignments, approvals or payments change here.</p>
 {steps.map(s=><label key={s} style={{display:"block"}}>{s}<textarea value={notes[s]||""} onChange={e=>set({...notes,[s]:e.target.value})}/></label>)}
 <label>Copy manager handoff<textarea readOnly rows={9} value={summary} onFocus={e=>e.target.select()}/></label></details>;
}
export default function AgencyReview({company,requests,assignments}){
 const [q,search]=useState(""),[mode,filter]=useState("All");
 const rows=reviewQueue(company,requests,assignments);
 const visible=rows.filter(r=>[r.name,r.date,r.role,...r.issues].join(" ").toLowerCase().includes(q.trim().toLowerCase())&&(mode==="All"||mode==="Flagged"&&r.issues.length||r.issues.includes(mode)));
 return <details className="card"><summary>Staffing review and manager handoffs ({rows.length} active requests loaded)</summary>
 <p>Based on loaded records only. Outstanding offers do not count as accepted. Check original requests before dispatch.</p>
 <label>Find client, date or service<input value={q} onChange={e=>search(e.target.value)}/></label>
 <label>Review queue<select value={mode} onChange={e=>filter(e.target.value)}>{["All","Flagged",...new Set(rows.flatMap(r=>r.issues))].map(s=><option key={s}>{s}</option>)}</select></label>
 <p>{visible.length} matching requests</p>
 {rows.map(row=><div key={row.id} hidden={!visible.includes(row)}><Handoff row={row}/></div>)}</details>;
}
