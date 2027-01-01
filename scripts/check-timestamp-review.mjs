import { lateReasonForClockOut } from "../lib/late-clock-reason.mjs";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { devicePunchTime } from '../lib/local-shift.mjs';
import { createPunchOutbox, createMemoryStorage } from '../lib/punch-outbox.mjs';

const now=Date.parse('2026-12-02T02:18:00.000Z');
for (const value of ['invalid','2026-12-01T20:18:00',null,123])
 assert.throws(()=>devicePunchTime(value,now),e=>e.code==='invalid_timestamp'&&!e.retryable);
assert.throws(()=>devicePunchTime('2026-12-02T02:18:00.001Z',now),e=>e.retryable&&e.code==='ahead_of_server'&&e.details.clockDifferenceMs===1);
assert.throws(()=>devicePunchTime('2026-12-02T02:19:00.001Z',now),e=>!e.retryable&&e.code==='ahead_of_server');
assert.throws(()=>devicePunchTime('2026-12-02T02:17:00Z',now,'2026-12-02T02:17:01Z'),e=>e.code==='before_clock_in');
assert.throws(()=>devicePunchTime('2026-12-02T02:18:00Z',now,'invalid'),e=>e.code==='invalid_clock_in');
assert.equal(devicePunchTime('2026-12-01T20:18:00-06:00',now),'2026-12-02T02:18:00.000Z');
console.log('ok - timestamp reasons distinguish invalid, reversed and future punches; timezone is explicit; future protection stays strict');

// Exercise real route with the existing outbox. Simulate response loss after
// commit and an app restart, keeping the original device timestamp unchanged.
const source=readFileSync(new URL('../app/api/time/clock-out/route.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export async function POST','async function POST');
let serverNow=now,online=true,updates=0,loseReply=false;
let entry={id:'entry',company_id:'company',member_id:'member',clock_in:'2026-12-02T00:29:53.432Z',clock_out:null,punch_revision:0};
const sb={auth:{getUser:async()=>({data:{user:{id:'user'}}})},from(table){
 const filters=[];let values=null;
 const q={select(){return this},eq(k,v){filters.push(r=>r[k]===v);return this},is(k,v){filters.push(r=>(r[k]??null)===v);return this},update(v){values=v;return this},async maybeSingle(){
   const row=table==='company_members'?{id:'member',company_id:'company',user_id:'user'}:entry;
   if(!filters.every(f=>f(row)))return {data:null};
   if(values){Object.assign(entry,values);updates++;}
   return {data:{...row}};
 }};return q;
}};
const post=new Function('lateReasonForClockOut','devicePunchTime','NextResponse','createClient','checkRateLimit','clientIp','Date',source+'\nreturn POST;')(
 lateReasonForClockOut,devicePunchTime,{json:(body,options)=>({body,status:options?.status||200})},()=>sb,()=>({ok:true}),()=>'',class extends Date { static now(){return serverNow} });
const storage=createMemoryStorage();
const send=async p=>{
 const response=await post({headers:{get:()=> 'Bearer x'},json:async()=>({companyId:p.companyId,entryId:p.entryId,punchId:p.id,tappedAt:p.tappedAt,offlineAtTap:true})});
 if(response.status!==200){const error=new Error(response.body.error);error.permanent=response.status===400;error.timestampReview={...response.body.timestampReview,code:response.body.code};throw error;}
 if(loseReply){loseReply=false;throw Error('response lost');}
 return response.body.entry;
};
const make=()=>createPunchOutbox({storage,send,canSend:()=>online,now:()=>now+4000,drainIntervalMs:0,backoffMs:[999999]});
let box=make();const original=await box.enqueue({type:'out',companyId:'company',memberId:'member',entryId:'entry'});
await box.drainOnce();assert.equal(entry.clock_out,null);assert.equal(box.snapshot().records[0].status,'queued');assert.equal(box.snapshot().records[0].lastTimestampReview.code,'ahead_of_server');box.stop();
serverNow=now+5000;loseReply=true;box=make();await box.load();await box.drainOnce();box.stop();
assert.equal(entry.clock_out,original.tappedAt);assert.equal(updates,1);
box=make();await box.load();await box.drainOnce();box.stop();
assert.equal(box.snapshot().records.length,0);assert.equal(updates,1);assert.equal(entry.clock_out,original.tappedAt);
console.log('ok - real clock-out route queues phone skew, survives restart and lost reply, and saves exactly one unchanged original');

const db=new PGlite();
const company='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const manager='00000000-0000-4000-8000-000000000003',worker='00000000-0000-4000-8000-000000000004',eid='00000000-0000-4000-8000-000000000005';
await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create table companies(id uuid primary key);
 create table company_members(id uuid primary key,company_id uuid,user_id uuid,role text);
 create table time_entries(id uuid primary key,company_id uuid,member_id uuid,clock_in timestamptz,clock_out timestamptz,punch_revision integer default 0,upload_pending boolean default false);
 create table shift_videos(id uuid primary key,time_entry_id uuid);
 create table comm_book(id uuid primary key,time_entry_id uuid);
 insert into companies values('${company}'),('${other}');
 insert into company_members values('${manager}','${company}','${manager}','manager'),('${worker}','${company}','${worker}','cleaner');
 grant select on company_members to authenticated;
 insert into time_entries(id,company_id,member_id,clock_in) values('${eid}','${company}','${worker}','2026-12-02T00:29:53Z');
 insert into shift_videos values('${eid}','${eid}');insert into comm_book values('${eid}','${eid}');
`);
await db.exec(readFileSync(new URL('../supabase/migrations/20261202034500_timestamp_exception_review.sql',import.meta.url),'utf8'));
const review=(overrides={})=>db.query('select (public.review_clock_out_timestamp($1,$2,$3,$4,$5,$6,$7)).*',[
 overrides.company||company,eid,overrides.revision??0,'2026-12-02T02:18:04Z','punch-original',overrides.time||'2026-12-02T02:18:04Z',overrides.reason??'Verified original saved punch with employee']);
await db.exec(`set role authenticated;set test.uid='${worker}'`);
await assert.rejects(()=>review(),/manager required/);
await db.exec(`set test.uid='${manager}'`);
await assert.rejects(()=>review({company:other}),/manager required/);
await assert.rejects(()=>review({revision:1}),/Entry changed/);
await assert.rejects(()=>review({reason:''}),/reason required/);
await assert.rejects(()=>review({time:'2026-12-01T00:00:00Z'}),/finishing time/);
await assert.rejects(()=>review({time:'2999-01-01T00:00:00Z'}),/finishing time/);
await db.exec(`reset role;create function reject_review() returns trigger language plpgsql as $$begin raise exception 'audit unavailable';end$$;
 create trigger reject_review before insert on time_punch_reviews for each row execute function reject_review();set role authenticated;`);
await assert.rejects(()=>review(),/audit unavailable/);
await db.exec('reset role');
assert.equal((await db.query('select clock_out from time_entries')).rows[0].clock_out,null);
await db.exec('drop trigger reject_review on time_punch_reviews;set role authenticated');
await review();await review();
assert.equal((await db.query('select count(*)::int n from time_punch_reviews')).rows[0].n,1);
await assert.rejects(()=>review({time:'2026-12-02T02:19:00Z'}),/already closed/);
await assert.rejects(()=>db.exec("update time_punch_reviews set reason='tamper'"),/permission denied/);
await db.exec(`set test.uid='${worker}'`);
assert.equal((await db.query('select * from time_punch_reviews')).rows.length,0);
await db.exec('reset role');
const result=(await db.query('select clock_out::text,upload_pending from time_entries')).rows[0];
assert.match(result.clock_out,/2026-12-02 02:18:04/);assert.equal(result.upload_pending,false);
assert.equal((await db.query('select count(*)::int n from shift_videos')).rows[0].n,1);
assert.equal((await db.query('select count(*)::int n from comm_book')).rows[0].n,1);
console.log('ok - SQL manager/tenant authorization, explicit original/reason, revision conflict, timestamp bounds, duplicate review and audit privacy enforced; video/book/proof status preserved');
await db.close();
