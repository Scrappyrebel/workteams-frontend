import assert from "node:assert/strict";
import fs from "node:fs";
import { chooseAssignedShift, hasShiftAttendance, isPastClockInWindow } from "../lib/attendance-shifts.mjs";

const fixture = { id:"shift-1", company_id:"company-1", member_id:"worker-1", location_id:"site-1", shift_date:"2026-12-31", start_time:"08:00:00", end_time:"10:00:00" };
const time = (minutes) => new Date(Date.parse("2026-12-31T14:00:00Z")+minutes*60000);
for (const m of [0,30,31,59,60,60.0001,61]) {
  const at = time(m);
  assert.equal(Boolean(chooseAssignedShift([fixture],at)),m<=60);
  assert.equal(isPastClockInWindow(fixture,at),m>60);
  assert.equal(hasShiftAttendance(fixture,[{...fixture,shift_id:fixture.id,clock_in:at.toISOString()}],at),m<=60);
}
const overnight={...fixture,shift_date:"2026-12-30",start_time:"23:50:00",end_time:"02:00:00"};
assert.equal(Boolean(chooseAssignedShift([overnight],"2026-12-31T06:50:00Z")),true);
assert.equal(Boolean(chooseAssignedShift([overnight],"2026-12-31T06:50:01Z")),false);

const source = fs.readFileSync("app/api/time/late-clock-in-alert/route.js","utf8");
const route = source.replace(/^import .*;$/gm,"").replace("export async function POST","async function POST");
let now = time(61);
class FixedDate extends Date { constructor(...args){super(...(args.length?args:[now.getTime()]));} static now(){return now.getTime();} }
const initial = () => ({
  company_members:[{id:"worker-1",company_id:"company-1",user_id:"u",display_name:"Worker",role:"employee"},
    {id:"manager-1",company_id:"company-1",role:"admin"},{id:"owner-1",company_id:"company-1",role:"owner"},
    {id:"other-manager",company_id:"company-2",role:"admin"},{id:"supervisor",company_id:"company-1",role:"supervisor"}],
  shifts:[fixture,{...fixture,id:"different-worker",member_id:"worker-2"},{...fixture,id:"different-company",company_id:"company-2"}],
  companies:[{id:"company-1",timezone:"America/Chicago"}], locations:[{id:"site-1",company_id:"company-1",name:"Site"}],
  time_entries:[], emergency_alerts:[], push_subscriptions:[
    {member_id:"manager-1",company_id:"company-1",endpoint:"mock-manager"},
    {member_id:"owner-1",company_id:"company-1",endpoint:"mock-owner"},
    {member_id:"other-manager",company_id:"company-2",endpoint:"mock-other"},
    {member_id:"supervisor",company_id:"company-1",endpoint:"mock-supervisor"}],
});
function harness({readFailure=null, pushReady=true, pushFails=false}={}) {
  const db=initial(), deliveries=[];
  function query(table) {
    let filters=[], pending=null, limit=Infinity;
    const q={
      select(){return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},
      in(k,v){filters.push(r=>v.includes(r[k]));return q;},limit(n){limit=n;return q;},
      insert(v){assert.equal(table,"emergency_alerts");pending=v;return q;},
      async result(single) {
        if (readFailure===table) return {error:{message:"simulated read failure"}};
        if (pending) {
          if(db[table].some(r=>r.company_id===pending.company_id&&r.dedupe_key===pending.dedupe_key))
            return {error:{code:"23505"}};
          const row={id:"alert-1",...pending};db[table].push(row);return {data:row};
        }
        const rows=db[table].filter(r=>filters.every(f=>f(r))).slice(0,limit);
        return {data:single?rows[0]||null:rows};
      },
      maybeSingle(){return q.result(true);},single(){return q.result(true);},
      then(resolve,reject){return q.result(false).then(resolve,reject);}
    };return q;
  }
  const createClient=(_url,key)=>key==="anon"?{auth:{getUser:async()=>({data:{user:{id:"u"}}})}}:{from:query};
  const push=async(sub)=>{if(pushFails)throw new Error("simulated push failure");deliveries.push(sub.endpoint);return {ok:true};};
  const post = new Function("NextResponse","createClient","checkRateLimit","clientIp","sendPush","pushConfigured","appUrlFrom","isPastClockInWindow","Date","process","console",route+"\nreturn POST")(
    {json:(data,opts)=>({data,status:opts?.status||200})}, createClient, ()=>({ok:true}), ()=>"test", push, ()=>pushReady, ()=>"https://example.invalid",
    isPastClockInWindow, FixedDate, {env:{NEXT_PUBLIC_SUPABASE_ANON_KEY:"anon",SUPABASE_SERVICE_ROLE_KEY:"service"}}, {error(){},warn(){}});
  const call=(body={companyId:"company-1",shiftId:"shift-1"},token=true)=>post({headers:{get:()=>token?"Bearer fake":""},json:async()=>body});
  return {call,db,deliveries};
}
let h=harness();
assert.equal((await h.call(undefined,false)).status,401);
assert.equal((await h.call({companyId:"company-2",shiftId:"different-company"})).status,403);
assert.equal((await h.call({companyId:"company-1",shiftId:"different-worker"})).status,404);
assert.equal((await h.call({companyId:"company-1",shiftId:"different-company"})).status,404);
now=time(60);assert.equal((await h.call()).status,409);
now=time(61);const [one,two]=await Promise.all([h.call(),h.call()]);
assert.equal(one.status,200);assert.equal(two.status,200);
assert.equal(h.db.emergency_alerts.length,1);
assert.equal(h.db.emergency_alerts[0].audience,"leaders");
assert.deepEqual(h.deliveries.sort(),["mock-manager","mock-owner"]);
assert.equal(h.db.time_entries.length,0);
assert.equal((await h.call()).data.duplicate,true);
assert.equal(h.deliveries.length,2);
h=harness({readFailure:"shifts"});assert.equal((await h.call()).status,503);assert.equal(h.db.emergency_alerts.length,0);
h=harness({pushReady:false});const offline=await h.call();assert.equal(offline.data.ok,true);assert.equal(offline.data.pushed,0);assert.equal(h.db.emergency_alerts.length,1);
h=harness({pushFails:true});assert.equal((await h.call()).data.ok,true);assert.equal(h.db.emergency_alerts.length,1);
h=harness();h.db.time_entries.push({id:"p",company_id:"company-1",member_id:"worker-1",shift_id:"shift-1"});assert.equal((await h.call()).status,409);
const page=fs.readFileSync("app/app/[companyId]/time/page.js","utf8");
assert.ok(page.includes("setMyShifts(relevant)")&&!page.includes("setMyShifts(valid)"));
assert.ok(page.includes("!clockableAtLocation")&&page.includes("Notify my manager")&&page.includes("!priorTap &&"));
console.log("Late clock-in: exact hour boundary, overnight, attendance, authorization, durable dedupe, manager delivery and no punch writes passed.");
