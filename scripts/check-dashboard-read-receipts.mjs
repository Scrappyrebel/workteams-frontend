async function exercise(source,mode,role="owner"){
const code=source.slice(source.indexOf("  useEffect(() =>"), source.indexOf("\n  return (\n    <div>")).replace(/\n  if \(loading \|\| !company\) return <p>Loading…<\/p>;/,"");
let result={},setters=[],calls=[],cleanups=[];const company={id:"fiction",timezone:"America/Chicago"},member={id:"emp",role};let released;const delayed=new Promise(r=>released=r);
const supabase=()=>({from(table){let q={table,filters:[],options:{},columns:""};const obj={select(columns,options={}){q.columns=columns;q.options=options;return obj},eq(...args){q.filters.push(["eq",...args]);return obj},gte(...args){q.filters.push(["gte",...args]);return obj},is(...args){q.filters.push(["is",...args]);return obj},in(...args){q.filters.push(["in",...args]);return obj},then(resolve,reject){calls.push(q);let data=[],count=0,error=null;if(mode==="error"){data=null;count=null;error={message:"offline"}}if(mode==="partial"){count=1002;if(q.options.head!==true){data=table==="shifts"?[{id:"s",member_id:"emp",shift_date:"2026-12-28",start_time:"08:00:00"}]:[{id:"t",member_id:"emp",clock_in:"2026-12-28T08:00:00",clock_out:"2026-12-28T09:00:00"}]}}if(mode==="bad"&&!q.options.head&&table==="time_entries"){data=[{id:"t",member_id:"other",clock_in:"invalid",clock_out:"invalid"}];count=1}if(mode==="valid"&&!q.options.head&&table==="time_entries"){data=[{id:"t",member_id:"emp",clock_in:"2026-12-28T08:00:00Z",clock_out:"2026-12-28T09:30:00Z"}];count=1}const value={data,count,error};return (mode==="cancel"?delayed.then(()=>value):Promise.resolve(value)).then(resolve,reject)}};return obj}});
const env={supabase,chicagoToday:()=>"2026-12-28",formatTime12h:x=>x,loading:false,company,member,useEffect:f=>{const c=f();if(c)cleanups.push(c)},...Object.fromEntries(["alerts","alertsLoading","counts","countsLoading"].map(k=>["set"+k[0].toUpperCase()+k.slice(1),v=>{result[k]=v;setters.push(k)}]))};
new Function(...Object.keys(env),code)(...Object.values(env));
if(mode==="cancel"){await Promise.resolve();cleanups.forEach(f=>f());const before=setters.length;released();for(let i=0;i<100;i++)await Promise.resolve();if(setters.length!==before)throw Error("stale setters")}
else for(let i=0;i<100;i++)await Promise.resolve();
return {result,calls,setters}
}
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../app/app/[companyId]/page.js",import.meta.url),"utf8");
const bad=await exercise(source,"error");assert.equal(bad.result.alerts,null);assert.deepEqual(bad.result.counts,{shiftsToday:null,clockedInNow:null,completedHours:null,pendingRequests:null,openWorkOrders:null});assert.equal(bad.result.alertsLoading,false);assert.equal(bad.result.countsLoading,false);
const partial=await exercise(source,"partial");assert.deepEqual(partial.result.counts,{shiftsToday:1002,clockedInNow:null,completedHours:null,pendingRequests:1002,openWorkOrders:1002});assert.equal(partial.result.alerts,null);
const empty=await exercise(source,"empty","employee");assert.deepEqual(empty.result.alerts,[]);assert.deepEqual(empty.result.counts,{shiftsToday:0,clockedInNow:null,completedHours:0,pendingRequests:0,openWorkOrders:0});
for(const q of empty.calls){assert.deepEqual(q.filters[0],["eq","company_id","fiction"]);assert.ok(q.filters.some(f=>f[0]==="eq" && f[1]===(q.table==="work_orders"?"assigned_to":"member_id") && f[2]==="emp"));}assert.equal(empty.calls.length,6);
const malformed=await exercise(source,"bad","employee");assert.equal(malformed.result.alerts,null);assert.equal(malformed.result.counts.completedHours,null);
const valid=await exercise(source,"valid","employee");assert.equal(valid.result.counts.completedHours,1.5);
const cancelled=await exercise(source,"cancel");assert.deepEqual(cancelled.setters,["alerts","alertsLoading","counts","countsLoading"]);
assert.match(source,/key=\{JSON.stringify\(\[company.id, member.id, member.role, company.timezone\]\)\}/);assert.doesNotMatch(source,/All clear/);assert.match(source,/Company or team membership could not be verified/);assert.match(source,/Alerts unavailable/);
console.log("PASS: errors unavailable; partial counts not mistaken for complete time rows; true-empty employee; query scope; malformed rows; valid 1.5 hours; cancellation; keyed render and neutral alert copy.");
