// Normal, parallel clock requests from two independent synthetic sessions.
// The actual API route bodies run against one disposable Postgres (PGlite)
// with the verified production primary key and partial unique index shape.
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {chooseAssignedShift} from "../lib/attendance-shifts.mjs";
import {devicePunchTime} from "../lib/local-shift.mjs";

const inAt="2026-12-15T23:01:54.284Z",outAt="2026-12-15T23:11:54.284Z";
const first="00000000-0000-4000-8000-000000000001",second="00000000-0000-4000-8000-000000000002";
const otherIn="2026-12-15T23:01:55.284Z",otherOut="2026-12-15T23:11:55.284Z";
const db=new PGlite();
await db.exec(`create table time_entries(id uuid primary key, company_id text not null, member_id text not null, location_id text not null, shift_id text, clock_in timestamptz not null, clock_out timestamptz, clock_in_lat decimal, clock_in_lng decimal, clock_out_lat decimal, clock_out_lng decimal, clock_in_role text, pay_rate_applied numeric, punch_channel text, upload_pending boolean, punch_revision integer default 0);
create unique index time_entries_one_open_per_member on time_entries(company_id,member_id) where clock_out is null;`);
let rendezvous=null;
let writeAttempts=0;
function parallelWrites() {
 let arrived=0, release;
 const ready=new Promise(resolve=>{release=resolve;});
 rendezvous=async()=>{
  if(++arrived===2)release();
  await ready;
 };
}
function from(table){
 let op="select",data;
 const where=[];
 const filters={select(){return this;},eq(k,v){where.push([k,v]);return this;},is(k,v){where.push([k,v]);return this;},in(){return this;},order(){return this;},limit(){return this;},
  insert(v){op="insert";data=v;return this;},update(v){op="update";data=v;return this;},
  single(){return run(true);},maybeSingle(){return run(true);},then(a,b){return run(false).then(a,b);},
 };
 async function run(single){
  if(table!=="time_entries"){
   const rows={
    company_members:[{id:"synthetic-member",company_id:"synthetic-co"}],
    companies:[{id:"synthetic-co",tier:"starter",timezone:"America/Chicago"}],
    locations:[{id:"synthetic-site",company_id:"synthetic-co",name:"Synthetic Site",require_geofence:false}],
    shifts:[{id:"synthetic-shift",shift_date:"2026-12-15",start_time:"17:00",end_time:"19:00"}],
   }[table]||[];
   return {data:single?rows[0]??null:rows,error:null};
  }
  const args=[];
  const bind=v=>{args.push(v);return "$"+args.length;};
  const conds=()=>where.map(([k,v])=>v===null?k+" is null":k+"="+bind(v)).join(" and ")||"true";
  let sql;
  if(op==="insert"){
   sql="insert into time_entries("+Object.keys(data).join(",")+") values("+Object.values(data).map(bind).join(",")+") returning *";
  }else if(op==="update"){
   sql="update time_entries set "+Object.entries(data).map(([k,v])=>k+"="+bind(v)).join(",")+" where "+conds()+" returning *";
  }else sql="select * from time_entries where "+conds();
  if(op!=="select"){writeAttempts++;await rendezvous?.();}
  try {
   const r=await db.query(sql,args);
   // PostgREST serializes native timestamps to ISO strings.
   const json=JSON.parse(JSON.stringify(r.rows));
   return {data:single?json[0]??null:json,error:null};
  }
  catch(error){return {error,data:null};}
 }
 return filters;
}
const activeAuth={auth:{getUser:async()=>({data:{user:{id:"synthetic-user"}}})}};
function sessionHandler(kind) {
 const source=readFileSync(new URL("../app/api/time/clock-"+kind+"/route.js",import.meta.url),"utf8")
  .replace(/^import .*;\n/gm,"").replace("export async function POST","async function POST");
 return new Function("devicePunchTime","NextResponse","createClient","checkRateLimit","clientIp","entitledTier","canUse","chooseAssignedShift","console",
   source+"\nreturn POST;")(devicePunchTime,{json:(body,o)=>({status:o?.status||200,body})},
   (_url,_key,config)=>config?activeAuth:{from},()=>({ok:true}),()=>"fixture",()=> "starter",()=>false,
   chooseAssignedShift,{error:()=>{}});
}
const req=(k,id,at,tab,entryId)=>new Request("http://fixture.invalid/api/time/clock-"+k,{method:"POST",headers:{Authorization:"Bearer fake-session-"+tab,"Content-Type":"application/json"},
 body:JSON.stringify({companyId:"synthetic-co",locationId:"synthetic-site",punchId:id,tappedAt:at,...(entryId?{entryId}:{})})});
const rows=async()=>(await db.query("select * from time_entries")).rows;
async function reset(){await db.exec("truncate time_entries");rendezvous=null;writeAttempts=0;}
await test("two sessions racing clock-in with different IDs leave one DB row",async()=>{
 await reset();parallelWrites();
 const r=await Promise.all([sessionHandler("in")(req("in",first,inAt,1)),sessionHandler("in")(req("in",second,otherIn,2))]);
 assert.equal(writeAttempts,2);
 assert.equal(r.filter(x=>x.status===200).length,1);
 const entries=await rows();assert.equal(entries.length,1);
 const saved=entries[0];assert.equal(saved.clock_in.toISOString(),saved.id===first?inAt:otherIn);
 rendezvous=null;
 const replay=await sessionHandler("in")(req("in",saved.id,saved.clock_in.toISOString(),2));
 assert.equal(replay.status,200);assert.equal(writeAttempts,2,"same ID replay makes no new database write");
 const conflict=await sessionHandler("in")(req("in",saved.id,saved.id===first?otherIn:inAt,2));
 assert.equal(conflict.status,409);assert.equal(writeAttempts,2,"timestamp conflict cannot overwrite the existing row");
});
await test("two sessions racing clock-in with the same ID leave one DB row",async()=>{
 await reset();parallelWrites();
 const r=await Promise.all([sessionHandler("in")(req("in",first,inAt,1)),sessionHandler("in")(req("in",first,inAt,2))]);
 assert.equal(writeAttempts,2);assert.equal(r.filter(x=>x.status===200).length,1);
 const entries=await rows();assert.equal(entries.length,1);assert.equal(entries[0].id,first);assert.equal(entries[0].clock_in.toISOString(),inAt);
});
await test("two sessions racing clock-out cannot overwrite the first saved finish",async()=>{
 await reset();
 assert.equal((await sessionHandler("in")(req("in",first,inAt,1))).status,200);
 writeAttempts=0;parallelWrites();
 const r=await Promise.all([sessionHandler("out")(req("out",first,outAt,1,first)),sessionHandler("out")(req("out",second,otherOut,2,first))]);
 assert.equal(writeAttempts,2);assert.equal(r.filter(x=>x.status===200).length,1);
 const entries=await rows();
 assert.equal(entries.length,1);assert.equal(entries[0].clock_in.toISOString(),inAt);
 const finish=entries[0].clock_out.toISOString();
 assert.equal(finish,r.find(x=>x.status===200).body.entry.clock_out);
 rendezvous=null;
 assert.equal((await sessionHandler("out")(req("out",second,finish===outAt?otherOut:outAt,2,first))).status,409);
 assert.equal(writeAttempts,2);assert.equal((await rows())[0].clock_out.toISOString(),finish);
});
await db.close();
