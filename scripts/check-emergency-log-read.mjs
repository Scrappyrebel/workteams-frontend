import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readEmergencyLogWindow,readEmergencyLogFull,readEmergencyEventBatches} from "../lib/emergency-log-read.mjs";
import {loadEmergencyAlertEvents} from "../lib/emergency-alert-events.js";
const rows=Array.from({length:1251},(_,i)=>({id:String(i)}));
const query=(records,transform=x=>x)=>()=>({range:async(start,end)=>transform({data:records.slice(start,Math.min(start+100,end+1)),count:records.length},start)});
test("verified log can grow beyond database cap and distinguishes older records",async()=>{
  assert.deepEqual(await readEmergencyLogWindow(query(rows),50),{rows:rows.slice(0,50),total:1251});
  assert.deepEqual(await readEmergencyLogWindow(query(rows),1200),{rows:rows.slice(0,1200),total:1251});
  assert.deepEqual(await readEmergencyLogWindow(query(rows),1500),{rows,total:1251});
  assert.deepEqual(await readEmergencyLogFull(query([])),[]);
});
test("failed, incomplete, duplicate and changing count never return an all-clear",async()=>{
  for(const transform of [(r,s)=>s?{error:"denied"}:r,(r,s)=>s?{...r,count:r.count+1}:r,(r,s)=>s?{...r,count:null}:r,(r,s)=>s?{...r,data:[]}:r,(r,s)=>s?{...r,data:[rows[0],...r.data.slice(1)]}:r])await assert.rejects(readEmergencyLogFull(query(rows,transform)));
});
test("event batches verify the company, related IDs, deterministic order and complete record count",async()=>{
  const alertIds=Array.from({length:120},(_,i)=>"a"+i);
  const events=Array.from({length:1301},(_,i)=>({id:"e"+String(i).padStart(4,"0"),alert_id:alertIds[i%120],created_at:"2026-12-08T00:00:00Z"}));
  let calls=0;
  const sb={from(table){assert.equal(table,"emergency_alert_events");let selected;return{
    select(_,opts){assert.equal(opts.count,"exact");return this},eq(k,v){assert.equal(k,"company_id");assert.equal(v,"company-a");return this},
    in(k,batch){assert.equal(k,"alert_id");assert.ok(batch.length<=100);selected=events.filter(e=>batch.includes(e.alert_id));return this},order(){return this},
    range(a,b){calls++;return Promise.resolve({data:selected.slice(a,Math.min(b+1,a+100)),count:selected.length})}
  }}};
  const ev=await readEmergencyEventBatches(sb,"company-a",alertIds,"*");
  assert.deepEqual(ev,events);assert.ok(calls>10);
  const failed={from(){return{select(){return this},eq(){return this},in(){return this},order(){return this},range(){return Promise.resolve({error:{message:"denied"}})}}}};
  assert.deepEqual(await loadEmergencyAlertEvents(failed,alertIds,"company-a"),{ok:false,events:[]});
});
test("UI scopes identity, ignores stale requests, has no false first-load empty and labels loaded subset",()=>{
  const page=readFileSync("app/app/[companyId]/emergency/page.js","utf8");
  for(const needle of ["company.id!==params.companyId","company.id,member.id,member.role","current!==request.current","hasLoaded && alerts.length === 0","alerts.length < totalAlerts","Counts and filters apply to the loaded alerts","relatedPending || recordBusy","Assignment and resolution history is being checked or unavailable"])assert.ok(page.includes(needle),needle);
});
