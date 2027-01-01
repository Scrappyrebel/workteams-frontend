import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { chooseAssignedShift, assignmentDay, previousAssignmentDay, hasShiftAttendance } from "../lib/attendance-shifts.mjs";
import { lateReasonForClockOut } from "../lib/late-clock-reason.mjs";
import { devicePunchTime } from "../lib/local-shift.mjs";
import { watchdogPlan } from "../lib/open-shift-watchdog.mjs";

let checks=0;
const pass=(name)=>{checks++;console.log("ok - "+name)};
const tz="America/Chicago";
const early={id:"a",company_id:"c",member_id:"m",location_id:"one",shift_date:"2026-12-31",start_time:"08:00:00",end_time:"09:00:00"};
const overlap={...early,id:"b",location_id:"two"};
const sameSite={...early,id:"c"};
const past="2027-01-02T20:00:00Z";
assert.equal(chooseAssignedShift([early],past,new Set(),tz),null);
assert.equal(chooseAssignedShift([early],past,new Set(),tz,"a").id,"a");
assert.equal(chooseAssignedShift([early],past,new Set(["a"]),tz,"a"),null);
assert.equal(chooseAssignedShift([early],"2026-12-31T05:59:59Z",new Set(),tz,"a"),null);
assert.equal(chooseAssignedShift([early],"2026-12-31T06:00:00Z",new Set(),tz,"a").id,"a");
assert.equal(chooseAssignedShift([early],"2027-01-01T05:59:59Z",new Set(),tz).id,"a");
pass("no elapsed cutoff on assigned day; historical requires explicit unworked ID, future day blocked");
assert.equal(chooseAssignedShift([early,overlap],past,new Set(["a"]),tz,"b").id,"b");
assert.equal(chooseAssignedShift([early,sameSite],past,new Set(["a"]),tz,"c").id,"c");
assert.equal(assignmentDay("2027-01-01T05:30:00Z",tz),"2026-12-31");
assert.equal(assignmentDay("2027-01-01T05:30:00Z","America/New_York"),"2027-01-01");
assert.equal(previousAssignmentDay("2027-01-01"),"2026-12-31");
pass("identical planned windows at distinct or same sites, exact ID/date zones");
const actual={company_id:"c",member_id:"m",location_id:"one",shift_id:"a",assigned_clock_policy:true,clock_in:past,clock_out:"2027-01-02T21:00:00Z"};
assert.equal(hasShiftAttendance(early,[actual],actual.clock_out,tz),true);
assert.equal(hasShiftAttendance(overlap,[actual],actual.clock_out,tz),false);
assert.equal(hasShiftAttendance(sameSite,[{...actual,clock_in:"2026-12-31T14:05:00Z",clock_out:"2026-12-31T14:10:00Z"}],"2026-12-31T14:15:00Z",tz),false);
pass("new late attendance credits only explicitly linked assignment, not overlapping job");
for(const bad of ["","  ",undefined,42,"x".repeat(501),"x\0y"])assert.equal(lateReasonForClockOut({late_reason_required:true},bad).ok,false);
assert.deepEqual(lateReasonForClockOut({late_reason_required:true},"  Roads closed  "),{ok:true,reason:"Roads closed"});
assert.deepEqual(lateReasonForClockOut({late_reason_required:false},"ignored"),{ok:true,reason:null});
pass("reason required only for persisted late status; bounded nonempty value");
const cin=Date.parse(past), staleEnd=Date.parse("2026-12-31T15:00:00Z");
assert.equal(watchdogPlan({clockInMs:cin,scheduledEndMs:staleEnd,nowMs:cin+5*60000,assignedClockPolicy:true}).state,"ok");
assert.equal(watchdogPlan({clockInMs:cin,scheduledEndMs:staleEnd,nowMs:cin+5*60000,assignedClockPolicy:true}).capAtMs,cin+16*3600000);
assert.equal(watchdogPlan({clockInMs:cin,scheduledEndMs:staleEnd,nowMs:cin+16*3600000,assignedClockPolicy:true}).state,"autoclose");
pass("past end cannot auto-close before actual arrival; original open-age watchdog cap retained");

const db = new PGlite();
const uuid=(n)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [co,other,member,outsider,loc1,loc2,locOther,sa,sb,sc,sd,se,sf,oldId]=Array.from({length:14},(_,i)=>uuid(i+1));
try {
  // Minimal disposable schema matching the relevant production column
  // shapes and both existing uniqueness constraints. No connection to
  // an actual database. Apply exact proposal text here with COMMIT ONLY.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.companies(id uuid primary key, timezone text not null);
    create table public.company_members(id uuid primary key, company_id uuid references public.companies(id), display_name text);
    create table public.locations(id uuid primary key,company_id uuid references public.companies(id),name text);
    create table public.shifts(id uuid primary key, company_id uuid references public.companies(id), member_id uuid references public.company_members(id), location_id uuid references public.locations(id), shift_date date not null, start_time time not null,end_time time not null);
    create table public.time_entries(id uuid primary key default gen_random_uuid(),company_id uuid references public.companies(id),member_id uuid references public.company_members(id),location_id uuid references public.locations(id),shift_id uuid references public.shifts(id),clock_in timestamptz not null, clock_out timestamptz,notes text,upload_pending boolean default false);
    create unique index time_entries_one_open_per_member on public.time_entries(company_id,member_id) where clock_out is null;
    create table public.emergency_alerts(id uuid primary key default gen_random_uuid(),company_id uuid references public.companies(id),sender_member_id uuid references public.company_members(id),audience text not null,category text,message text,location_name text,dedupe_key text);
    create unique index emergency_alerts_company_dedupe_idx on public.emergency_alerts(company_id,dedupe_key) where dedupe_key is not null;
    grant all on all tables in schema public to service_role;
    insert into public.companies values ('${co}','America/Chicago'),('${other}','America/New_York');
    insert into public.company_members values ('${member}','${co}','Crew A'),('${outsider}','${other}','Crew B');
    insert into public.locations values ('${loc1}','${co}','Job one'),('${loc2}','${co}','Job two'),('${locOther}','${other}','Other tenant');
    insert into public.shifts values
      ('${sa}','${co}','${member}','${loc1}','2026-12-31','08:00','09:00'),
      ('${sb}','${co}','${member}','${loc2}','2026-12-31','08:00','09:00'),
      ('${sc}','${co}','${member}','${loc1}','2027-01-02','15:00','16:00'),
      ('${sd}','${co}','${member}','${loc1}','2027-01-03','08:00','09:00'),
      ('${se}','${other}','${outsider}','${locOther}','2026-12-31','08:00','09:00'),
      ('${sf}','${co}','${member}','${loc1}','2026-12-30','08:00','09:00');
    insert into public.time_entries(id,company_id,member_id,location_id,shift_id,clock_in,clock_out,notes)
    values('${oldId}','${co}','${member}','${loc1}','${sf}','2026-12-30T14:00:00Z','2026-12-30T15:00:00Z','unchanged history');
  `);
  const proposal=fs.readFileSync(new URL("../docs/review/20270101020400_unified_clock_policy.REVIEW.sql",import.meta.url),"utf8");
  assert.match(proposal,/rollback;\s*$/);
  await db.exec(proposal); // default ROLLBACK leaves database untouched
  assert.equal((await db.query("select count(*)::int as n from information_schema.columns where table_name='time_entries' and column_name='late_reason'")).rows[0].n,0);
  await db.exec(proposal.replace(/rollback;\s*$/,"commit;"));
  pass("review SQL defaults to rollback and leaves historical table unchanged by default");
  const q=(sql, params=[])=>db.query(sql,params);
  const rows=(sql,params=[])=>q(sql,params).then(r=>r.rows);
  const add=(n,shift,site,at,company=co,worker=member)=>q("insert into public.time_entries(id,company_id,member_id,location_id,shift_id,clock_in,assigned_clock_policy) values($1,$2,$3,$4,$5,$6,true) returning *",[uuid(n),company,worker,site,shift,at]);
  await assert.rejects(add(30,sa,locOther,past),/does not belong/);
  await assert.rejects(add(31,se,locOther,past),/does not belong/);
  await assert.rejects(add(32,sa,loc1,past,co,outsider),/does not belong/);
  await assert.rejects(add(33,sd,loc1,past),/Future workday/);
  await assert.rejects(add(34,sf,loc1,past),/already has a punch/);
  pass("native trigger rejects wrong tenant/member/location, future, and used historical assignment");
  const first=(await add(40,sa,loc1,past)).rows[0];
  assert.equal(first.late_reason_required,true);
  assert.equal(new Date(first.clock_in).toISOString(),new Date(past).toISOString());
  assert.equal(new Date(first.scheduled_start_snapshot).toISOString(),"2026-12-31T14:00:00.000Z");
  assert.equal(new Date(first.scheduled_end_snapshot).toISOString(),"2026-12-31T15:00:00.000Z");
  let alerts=await rows("select * from public.emergency_alerts");
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].id,first.late_alert_id);
  assert.equal(alerts[0].company_id,co);assert.equal(alerts[0].sender_member_id,member);assert.equal(alerts[0].audience,"leaders");
  pass("days-late punch and one exact same-company manager alert commit together");
  await assert.rejects(add(41,sb,loc2,"2027-01-02T20:02:00Z"),/one_open_per_member/);
  assert.equal((await rows("select * from public.emergency_alerts")).length,1);
  await assert.rejects(q("update public.time_entries set late_reason='pretend' where id=$1",[first.id]),/written once/);
  await assert.rejects(q("update public.time_entries set late_reason_required=false where id=$1",[first.id]),/immutable/);
  await assert.rejects(q("update public.time_entries set clock_out=$2,late_reason='  ' where id=$1",[first.id,"2027-01-02T20:20:00Z"]),/written once/);
  await q("update public.time_entries set clock_out=$2,late_reason=$3,upload_pending=true where id=$1",[first.id,"2027-01-02T20:20:00Z","First job took longer"]);
  await assert.rejects(q("update public.time_entries set late_reason='changed' where id=$1",[first.id]),/written once/);
  const second=(await add(42,sb,loc2,"2027-01-02T20:21:00Z")).rows[0];
  assert.equal(second.late_reason_required,true);
  assert.equal((await rows("select * from public.emergency_alerts")).length,2);
  assert.equal((await rows("select upload_pending from public.time_entries where id=$1",[first.id]))[0].upload_pending,true);
  pass("native unique one-open guard; reason snapshot immutable; next overlapping job clocks in while first proof is pending");
  await assert.rejects(add(43,sa,loc1,"2027-01-02T20:22:00Z"),/already has a punch/);
  await q("update public.time_entries set clock_out=$2,late_reason=$3,upload_pending=true where id=$1",[second.id,"2027-01-02T20:30:00Z","First job ended after schedule"]);
  const onTime=(await add(44,sc,loc1,"2027-01-02T20:50:00Z")).rows[0];
  assert.equal(onTime.late_reason_required,false);assert.equal(onTime.late_alert_id,null);
  assert.equal((await rows("select * from public.emergency_alerts")).length,2);
  assert.equal((await rows("select notes,late_reason_required from public.time_entries where id=$1",[oldId]))[0].notes,"unchanged history");
  pass("same assignment cannot punch again; early arrival creates no alert; existing historical record unchanged");

  // Run the real employee POST source (only framework/auth transport
  // adapter injected) against the actual disposable SQL triggers.
  await q("update public.time_entries set clock_out=$2 where id=$1",[onTime.id,"2027-01-02T21:30:00Z"]);
  const userId=uuid(90), otherUser=uuid(91), routeA=uuid(92), routeB=uuid(93);
  await db.exec(`
    alter table public.company_members add column user_id uuid, add column role text;
    update public.company_members set user_id='${userId}',role='employee' where id='${member}';
    update public.company_members set user_id='${otherUser}',role='employee' where id='${outsider}';
    alter table public.companies add column tier text default 'plus',add column subscription_status text default 'active';
    alter table public.locations add column lat numeric default 38,add column lng numeric default -90,
      add column geofence_radius_m integer default 300,add column require_geofence boolean default true,
      add column employee_clock_mode text default 'mobile_app';
    alter table public.time_entries add column clock_in_lat numeric,add column clock_in_lng numeric,
      add column clock_out_lat numeric,add column clock_out_lng numeric,add column clock_in_role text,
      add column pay_rate_applied numeric,add column punch_channel text,add column punch_revision integer default 0;
    insert into public.shifts values
      ('${routeA}','${co}','${member}','${loc1}','2026-12-29','08:00','09:00'),
      ('${routeB}','${co}','${member}','${loc2}','2026-12-29','08:00','09:00');
  `);
  let authed=userId;
  const nativeAdapter={auth:{getUser:async()=>({data:{user:authed?{id:authed}:null}})},from(table){
    const parts=[], params=[];let selection="*",kind="select",values=null,order="",limit="";
    const param=v=>{params.push(v);return "$"+params.length;};
    const query={
      select(cols="*"){selection=cols;return this;},
      eq(k,v){parts.push(k+"="+param(v));return this;},
      is(k,v){assert.equal(v,null);parts.push(k+" is null");return this;},
      in(k,list){parts.push(k+" in ("+list.map(param).join(",")+")");return this;},
      limit(n){limit=" limit "+Number(n);return this;},
      order(k,opts){order=" order by "+k+(opts.ascending?" asc":" desc");return this;},
      insert(v){kind="insert";values=v;return this;},
      update(v){kind="update";values=v;return this;},
      async exec(one=false,required=false){
        try{
          const where=parts.length?" where "+parts.join(" and "):"";
          let sql;
          if(kind==="insert"){const keys=Object.keys(values);sql="insert into public."+table+"("+keys.join(",")+") values("+keys.map(k=>param(values[k])).join(",")+") returning "+selection;}
          else if(kind==="update"){const keys=Object.keys(values);sql="update public."+table+" set "+keys.map(k=>k+"="+param(values[k])).join(",")+where+" returning "+selection;}
          else sql="select "+selection+" from public."+table+where+order+limit;
          const records=await rows(sql,params);
          if(one && (records.length>1 || (required&&!records.length)))return {data:null,error:{code:"PGRST116",message:"Wrong cardinality"}};
          return {data:one?(records[0]||null):records,error:null};
        }catch(e){return {data:null,error:e};}
      },
      async maybeSingle(){return this.exec(true);},
      async single(){return this.exec(true,true);},
      then(resolve,reject){return this.exec().then(resolve,reject);}
    };
    return query;
  }};
  const readRoute=name=>fs.readFileSync(new URL("../app/api/time/"+name+"/route.js",import.meta.url),"utf8").replace(/^import .*;\n/gm,"").replace("export async function POST","async function POST");
  const callbacks=[],pushed=[];
  const serverNow=Date.parse("2027-01-03T23:00:00Z");
  const stamped=(v,_now,prior)=>devicePunchTime(v,serverNow,prior);
  const response={json:(body,opts={})=>({body,status:opts.status||200})};
  const clockIn=new Function("devicePunchTime","NextResponse","after","createClient","checkRateLimit","clientIp","entitledTier","canUse","chooseAssignedShift","pushLateArrival",readRoute("clock-in")+"; return POST")(
    stamped,response,fn=>callbacks.push(fn),()=>nativeAdapter,()=>({ok:true}),()=>"",()=> "plus",()=>true,chooseAssignedShift,async(_s,e)=>pushed.push(e.id));
  const clockOut=new Function("lateReasonForClockOut","devicePunchTime","NextResponse","createClient","checkRateLimit","clientIp",readRoute("clock-out")+"; return POST")(
    lateReasonForClockOut,stamped,response,()=>nativeAdapter,()=>({ok:true}),()=>"");
  const req=body=>({headers:{get:()=> "Bearer test"},json:async()=>body});
  const arrival={companyId:co,locationId:loc1,shiftId:routeA,punchId:uuid(94),tappedAt:"2027-01-03T20:43:53Z",lat:38,lng:-90};
  authed=null;assert.equal((await clockIn(req(arrival))).status,401);authed=otherUser;assert.equal((await clockIn(req(arrival))).status,403);authed=userId;
  assert.equal((await clockIn(req({...arrival,locationId:loc2}))).status,403);
  assert.equal((await clockIn(req({...arrival,lat:36}))).status,403);
  assert.equal((await clockIn(req({...arrival,shiftId:null}))).status,403);
  const inResult=await clockIn(req(arrival));
  assert.equal(inResult.status,200,JSON.stringify(inResult));
  assert.equal(inResult.body.entry.shift_id,routeA);
  assert.equal(inResult.body.entry.late_reason_required,true);
  assert.equal(new Date(inResult.body.entry.clock_in).toISOString(),new Date(arrival.tappedAt).toISOString());
  assert.equal(callbacks.length,1);
  await callbacks[0]();
  assert.deepEqual(pushed,[arrival.punchId]);
  const repeated=await clockIn(req(arrival));assert.equal(repeated.status,200);assert.equal(callbacks.length,1,"idempotent retry never schedules duplicate push");
  assert.equal((await clockIn(req({...arrival,shiftId:routeB}))).status,409);
  const otherJob={...arrival,locationId:loc2,shiftId:routeB,punchId:uuid(95),tappedAt:"2027-01-03T21:01:00Z"};
  assert.equal((await clockIn(req(otherJob))).status,409);
  pass("real clock-in API + SQL: only own explicit past assignment, GPS enforced, no duplicate notification/replay, active punch blocks");
  const finish={companyId:co,entryId:arrival.punchId,punchId:uuid(96),tappedAt:"2027-01-03T21:00:00Z",lat:38,lng:-90};
  assert.equal((await clockOut(req(finish))).status,422);
  assert.equal((await rows("select clock_out from public.time_entries where id=$1",[arrival.punchId]))[0].clock_out,null);
  assert.equal((await clockOut(req({...finish,lateReason:"  "}))).status,422);
  authed=otherUser;assert.equal((await clockOut(req({...finish,lateReason:"not mine"}))).status,403);authed=userId;
  const closed=await clockOut(req({...finish,lateReason:"First job ran longer"}));
  assert.equal(closed.status,200,JSON.stringify(closed));
  assert.equal(new Date(closed.body.entry.clock_out).toISOString(),new Date(finish.tappedAt).toISOString());
  assert.equal(closed.body.entry.late_reason,"First job ran longer");
  assert.equal(closed.body.entry.upload_pending,true);
  assert.equal((await clockOut(req({...finish,lateReason:"First job ran longer"}))).status,200);
  assert.equal((await clockOut(req({...finish,lateReason:"Changed reason"}))).status,409);
  assert.equal((await clockOut(req({...finish,tappedAt:"2027-01-03T21:05:00Z",lateReason:"First job ran longer"}))).status,409);
  const next=await clockIn(req(otherJob));
  assert.equal(next.status,200,JSON.stringify(next));
  assert.equal(next.body.entry.shift_id,routeB);
  assert.equal((await rows("select upload_pending from public.time_entries where id=$1",[arrival.punchId]))[0].upload_pending,true);
  assert.equal((await rows("select count(*)::int n from public.emergency_alerts")).at(0).n,4);
  pass("real clock-out API + SQL: reason refusal leaves tap unrecorded, original timestamp/ID survives retry, proof pending preserved, next identical planned window clocks in");

  if(process.env.WORKTEAMS_COMPAT_PAGE){
    // Execute the retained stage-A page's real send and finishing click
    // functions against the *activated* native route. The page remains
    // in the same closure before the server's late flag is returned and
    // after a missing-reason tap. No reload or reinitialization.
    const stage=fs.readFileSync(process.env.WORKTEAMS_COMPAT_PAGE,"utf8");
    const stageSend=stage.slice(stage.indexOf("  async function sendPunchDirect("),stage.indexOf("  // Read-back:"));
    const stageOut=stage.slice(stage.indexOf("  async function clockOut(original = null) {"),stage.indexOf("  // Re-run a tap"));
    const send=new Function("api",stageSend+";return sendPunchDirect")(async(path,body)=>{
      if(path!=="/api/time/clock-out")throw Error("Unexpected stage route");
      const result=await clockOut(req(body));if(result.status!==200)throw Error(result.body.error);return result.body;
    });
    let failedTap=null,reason="",stageTime=Date.parse("2027-01-03T21:20:00Z");
    const scope={
      open:next.body.entry,company:{id:co},member:{id:member},get failedTap(){return failedTap},get lateReasonValue(){return reason},
      lateReasonForClockOut,setFailedTap:value=>{failedTap=value},setBusy:()=>{},setShiftLoading:()=>{},setLastShiftLength:()=>{},
      getPosition:async()=>({lat:38,lng:-90}),legacyPending:[],runLegacyDrain:async()=>{},
      submitConfirmedPunch:async({send,confirm})=>{const posted=await send();return confirm(posted);},
      sendPunchDirect:send,confirmPunchDirect:async(punch)=>{
        const [actual]=await rows("select * from public.time_entries where id=$1 and company_id=$2 and member_id=$3",[punch.entryId,co,member]);
        assert.equal(new Date(actual.clock_out).toISOString(),new Date(punch.tappedAt).toISOString());
        assert.equal(actual.late_reason,punch.lateReason);return actual;
      },
      setWaitingForServerClock:()=>{},punchAttemptRef:{current:null},assignmentReadRef:{current:0},clockedOutEntryIdRef:{current:null},
      confirmedClosedProofRef:{current:new Set()},entryProofRefs:{current:new Map()},proofRef:{current:null},
      setOpen:()=>{},setProofEntry:()=>{},setProofNotice:()=>{},api:async()=>({ok:true}),load:async()=>{},boundedPunchWait:async(run)=>run(),
      crypto:{randomUUID:()=>uuid(97)},AbortController,
      Date:class extends Date{constructor(...args){super(...(args.length?args:[stageTime]));}},
    };
    const stageFinish=new Function("scope","with(scope){"+stageOut+";return clockOut}")(scope);
    await stageFinish();
    assert.equal(failedTap.at,"2027-01-03T21:20:00.000Z");
    assert.equal((await rows("select clock_out from public.time_entries where id=$1",[otherJob.punchId]))[0].clock_out,null);
    reason="Previous site took longer";stageTime+=600000;
    await stageFinish(failedTap);
    const [actual]=await rows("select * from public.time_entries where id=$1",[otherJob.punchId]);
    assert.equal(new Date(actual.clock_out).toISOString(),"2027-01-03T21:20:00.000Z");
    assert.equal(actual.late_reason,reason);assert.equal(actual.upload_pending,true);
    pass("retained exact stage-A UI sends required reason to activated real native route without reload, original finish time preserved");
  }
} finally { await db.close(); }
// The exact page click handler preserves the first finishing tap and GPS
// while the worker supplies the late reason. A legacy outbox tap takes
// priority over any new tap — it must not be replaced with current time.
const page=fs.readFileSync(process.env.WORKTEAMS_COMPAT_PAGE || new URL("../app/app/[companyId]/time/page.js",import.meta.url),"utf8");
const source=page.slice(page.indexOf("  async function clockOut(original = null) {"),page.indexOf("  // Re-run a tap"));
function pageFixture({legacy=false}={}){
  const open={id:"open",company_id:"co",member_id:"worker",location_id:"site",late_reason_required:true};
  const sent=[],drained=[];let failed=null,gpsCalls=0,reason="",clock=Date.parse("2027-01-01T17:00:00Z");
  const scope={
    open,company:{id:"co"},member:{id:"worker"},get failedTap(){return failed;},
    get lateReasonValue(){return reason;},lateReasonForClockOut,
    setFailedTap:value=>{failed=value},setBusy:()=>{},setLastShiftLength:()=>{},
    getPosition:async()=>{gpsCalls++;return {lat:38+gpsCalls,lng:-90};},
    legacyPending:legacy?[{id:"old",type:"out",entryId:"open",companyId:"co",memberId:"worker",tappedAt:"2027-01-01T16:41:00Z"}]:[],
    runLegacyDrain:async(value)=>drained.push(value),
    submitConfirmedPunch:async({send})=>send(),sendPunchDirect:async(p)=>{sent.push({...p});return {id:"open",clock_in:"2027-01-01T15:00:00Z",clock_out:p.tappedAt};},
    confirmPunchDirect:async()=>null,setWaitingForServerClock:()=>{},
    punchAttemptRef:{current:null},assignmentReadRef:{current:0},setShiftLoading:()=>{},clockedOutEntryIdRef:{current:null},confirmedClosedProofRef:{current:new Set()},
    entryProofRefs:{current:new Map()},proofRef:{current:null},setOpen:()=>{},
    setProofEntry:()=>{},setProofNotice:()=>{},api:async()=>({ok:true}),load:async()=>{},boundedPunchWait:async(run)=>run(),
    crypto:{randomUUID:()=>"preserved-first-tap"},AbortController,
    Date:class extends Date{constructor(...args){super(...(args.length?args:[clock]));}},
  };
  const clockOut=new Function("scope","with(scope){"+source+";return clockOut}")(scope);
  return {clockOut,sent,drained,get failed(){return failed},get gpsCalls(){return gpsCalls},setReason(v){reason=v},advance(){clock+=30*60000}};
}
const ui=pageFixture();
await ui.clockOut();assert.equal(ui.sent.length,0);assert.equal(ui.gpsCalls,1);
assert.equal(ui.failed.id,"preserved-first-tap");assert.equal(ui.failed.at,"2027-01-01T17:00:00.000Z");
ui.advance();ui.setReason("  Earlier job ran long  ");
await ui.clockOut(ui.failed);
assert.equal(ui.sent.length,1);assert.equal(ui.sent[0].tappedAt,"2027-01-01T17:00:00.000Z");
assert.equal(ui.sent[0].lateReason,"Earlier job ran long");
assert.equal(ui.sent[0].lat,39);assert.equal(ui.gpsCalls,1);
pass("real page handler retains first blocked finishing tap's original timestamp/ID/location, saves one reason on retry");
const legacyUi=pageFixture({legacy:true});
legacyUi.setReason("Legacy reason");await legacyUi.clockOut();
assert.equal(legacyUi.sent.length,0);assert.equal(legacyUi.gpsCalls,0);
assert.deepEqual(legacyUi.drained,[{entryId:"open",reason:"Legacy reason"}]);
assert.match(page,/confirm: \(punch\) => confirmPunchDirect\(scopedPunch\(punch\), null\)/);
pass("real page handler prioritizes legacy original finishing punch with reason rather than making new clock-out");
assert.match(page,/evidenceEntries\.filter/);
assert.match(page,/\.\.\.proofEntries/);
assert.match(page,/key=\{evidenceEntry.id\}/);
assert.match(page,/entryProofRefs.current.get\(entryId\)/);
pass("source guards retain distinct keyed proof panels for overlapping completed/open jobs and per-entry completion");
console.log(`Unified assigned clock ${checks} groups passed (framework-independent behavior and disposable PostgreSQL triggers).`);
