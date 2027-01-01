import { lateReasonForClockOut } from "../lib/late-clock-reason.mjs";
// Isolated synthetic clock scenario tests; no production network, DB or credentials.
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {devicePunchTime} from "../lib/local-shift.mjs";
import {boundedPunchWait,submitConfirmedPunch,UnconfirmedPunchError} from "../lib/direct-punch.mjs";

const base = Date.parse("2026-12-15T23:01:54.284Z");
const iso = x => new Date(x).toISOString();
function responseError(punch,now,start) {
  try {
    devicePunchTime(punch.tappedAt,now,start);
    return null;
  } catch (cause) {
    return Object.assign(new Error(cause.message),{
      status:cause.retryable?503:400,
      timestampReview:{...cause.details,code:cause.code},
    });
  }
}
const page = readFileSync(new URL("../app/app/[companyId]/time/page.js", import.meta.url),"utf8");
const handlers = page.slice(page.indexOf("  async function clockIn("),page.indexOf("  async function finalizeProofUpload("));
function fixture({type="in",delta=0,storedDuringWait=false,failRecheck=false,remainAhead=false,loseAnswer=false,abortWhileWaiting=false}={}) {
  const out=type==="out";
  const tapMs = base+(out?600_000:0);
  let now=tapMs-delta;
  const start={id:"open",clock_in:iso(base),location_id:"site",company_id:"company",member_id:"member",clock_out:null};
  let saved=out?{...start}:null, open=out?start:null, failedTap=null, duration=null;
  const writes=[], posts=[], waits=[], waiting=[], confirmations=[], ui=[];
  const punchAttemptRef={current:null};
  function store(p) {
    saved=out?{...saved,clock_out:p.tappedAt}:{id:p.id,clock_in:p.tappedAt,clock_out:null,location_id:p.locationId};
    writes.push(p.tappedAt);
    return saved;
  }
  const args={
    boundedPunchWait, submitConfirmedPunch:opts=>submitConfirmedPunch({...opts,wait:async(ms,signal)=>{
      waits.push(ms);
      if (abortWhileWaiting) { punchAttemptRef.current.abort();signal.throwIfAborted(); }
      if (!remainAhead) now+=ms;
      if (storedDuringWait) store(posts[0]);
      // Calls while eligible for automatic retry emulate repeated taps and a
      // stale Retry control; they must be ignored by the actual page handlers.
      await Promise.all([fn.clockIn(),fn.clockOut(),fn.retryFailedTap()]);
    }}),
    company:{id:"company"},member:{id:"member"},requestedPunchChannel:"mobile_app",
    shiftLoading:false,shiftError:"",myShifts:[{id:"shift", location_id:"site"}],locationId:"site",shiftId:"shift",lateReasonValue:"",lateReasonForClockOut,legacyPending:[],assignmentReadRef:{current:0},setShiftLoading:()=>{},runLegacyDrain:async()=>{},confirmedClosedProofRef:{current:new Set()},entryProofRefs:{current:new Map()},
    get failedTap(){return failedTap;},get open(){return open;}, punchAttemptRef,
    setBusy:b=>ui.push(["busy",b]),setFailedTap:t=>{failedTap=t;},
    setWaitingForServerClock:b=>waiting.push(b),
    setOpen:x=>{open=x;ui.push(["open",x?.clock_in ?? null]);},
    locations:[{id:"site",lat:1,lng:2}],geoEnforced:true,haversineMeters:()=>0,
    getPosition:async()=>({lat:1,lng:2}),hats:[],clockInHat:null,
    sendPunchDirect:async p=>{
      posts.push({...p});
      const e=responseError(p,now,out?start.clock_in:null);
      if(e)throw e;
      const value=store(p);
      if(loseAnswer)throw new Error("fixture response lost after saved row");
      return value;
    },
    confirmPunchDirect:async (p,posted,opts)=>{
      confirmations.push(opts?.requireRead?"pre-resend":"readback");
      if(opts?.requireRead&&failRecheck)throw new Error("fixture DB read failed");
      return (out?saved?.clock_out:saved?.clock_in)===p.tappedAt?saved:null;
    },
    load:async()=>{},setLastShiftLength:x=>{duration=x;},
    setProofEntry:()=>{},setProofNotice:()=>{},clockedOutEntryIdRef:{current:null},
    proofRef:{current:null},api:async()=>({}),alert:()=>assert.fail("unexpected alert"),
    // Provide the browser's tap time to the unchanged Date() capture.
    Date: class extends Date {constructor(...x){super(...(x.length?x:[tapMs]));}},
    crypto:{randomUUID:()=>"original-punch-id"},AbortController,
  };
  const fn = new Function("scope", "with (scope) {\n"+handlers+"\nreturn {clockIn,clockOut,retryFailedTap};\n}")(args);
  return {fn,posts,writes,waits,waiting,confirmations,ui,tapMs,punchAttemptRef,
    get failed(){return failedTap;},get duration(){return duration;}, get open(){return open;}};
}
for (const type of ["in","out"]) {
  const method = type==="in"?"clockIn":"clockOut";
  test(type+" one tap settles only the original time from read-back",async()=>{
    const f=fixture({type});
    await f.fn[method]();
    assert.equal(f.posts.length,1);assert.deepEqual(f.writes,[iso(f.tapMs)]);
    assert.deepEqual(f.waits,[]);assert.deepEqual(f.confirmations,["readback"]);
    assert.equal(f.failed,null);
    if(type==="in")assert.equal(f.open.clock_in,iso(f.tapMs));else {assert.equal(f.open,null);assert.equal(f.duration,"10 min");}
  });
  test(type+" skew: one automatic resend, duplicate manual/repeated taps cannot overlap",async()=>{
    const f=fixture({type,delta:840});
    const action=f.fn[method]();
    await Promise.all([f.fn[method](),f.fn.retryFailedTap(),action]);
    assert.deepEqual(f.waits,[1090]);assert.equal(f.posts.length,2);assert.deepEqual(f.posts[0],f.posts[1]);
    assert.deepEqual(f.writes,[iso(f.tapMs)]);
    assert.deepEqual(f.confirmations,["readback","pre-resend","readback"]);
    assert.equal(f.failed,null);assert.ok(f.waiting.includes(true));assert.equal(f.waiting.at(-1),false);
    const confirmed=f.ui.filter(([k])=>k==="open");assert.equal(confirmed.length,1);
    if(type==="in")assert.equal(f.open.clock_in,iso(f.tapMs));else {assert.equal(f.open,null);assert.equal(f.duration,"10 min");}
  });
  test(type+" skips resend when original record is found after waiting",async()=>{
    const f=fixture({type,delta:1,storedDuringWait:true});
    await f.fn[method]();assert.equal(f.posts.length,1);assert.equal(f.failed,null);
  });
  test(type+" does not resend when the required check fails",async()=>{
    const f=fixture({type,delta:1,failRecheck:true});
    await f.fn[method]();assert.equal(f.posts.length,1);assert.match(f.failed.message,/No automatic resend/);
  });
  test(type+" after second refusal remains unconfirmed, no loop or timestamp substitution",async()=>{
    const f=fixture({type,delta:10,remainAhead:true});
    await f.fn[method]();assert.equal(f.posts.length,2);assert.equal(f.writes.length,0);
    assert.equal(f.failed.at,iso(f.tapMs));assert.equal(f.failed.id,"original-punch-id");
    assert.doesNotMatch(f.failed.message,/will retry automatically/);
    assert.equal(f.waits.length,1);assert.equal(f.ui.filter(([k])=>k==="open").length,0);
  });
  test(type+" larger clock difference goes to review rather than auto-retry",async()=>{
    const f=fixture({type,delta:60_001});
    await f.fn[method]();assert.equal(f.posts.length,1);assert.equal(f.waits.length,0);
    assert.match(f.failed.message,/management review/);assert.equal(f.failed.at,iso(f.tapMs));
  });
  test(type+" lost resend response still confirms only from its one recorded write",async()=>{
    const f=fixture({type,delta:25,loseAnswer:true});
    await f.fn[method]();assert.equal(f.posts.length,2);assert.deepEqual(f.writes,[iso(f.tapMs)]);assert.equal(f.failed,null);
  });
  test(type+" navigation/scope change during wait does not send later",async()=>{
    const f=fixture({type,delta:1,abortWhileWaiting:true});
    await f.fn[method]();assert.equal(f.posts.length,1);assert.ok(f.waiting.includes(true));assert.equal(f.punchAttemptRef.current,null);
  });
}
test("unrelated 503 does not cause a clock retry",async()=>{
  const err=Object.assign(new Error("unrelated unavailable"),{status:503});
  let sends=0;
  await assert.rejects(()=>submitConfirmedPunch({send:async()=>{sends++;throw err;},confirm:async()=>null,wait:()=>assert.fail("cannot retry")}),e=>e===err);
  assert.equal(sends,1);
});

const confirmationSource = page.slice(page.indexOf("  async function confirmPunchDirect("),page.indexOf("  // ---- Legacy drain"));
function realConfirm(punch,lookup) {
 const source = () => ({from:()=>({select(){return this;},eq(){return this;},maybeSingle:lookup})});
 const confirm = new Function("supabase",confirmationSource+";return confirmPunchDirect")(source);
 return (posted, options)=>confirm(punch,posted,options);
}
for(const kind of ["in","out"]) {
 for(const when of ["before","during"]) {
  test(kind+" stored time conflict "+when+" wait stops automatic resend using real read-back handler",async()=>{
   const original={type:kind,id:"original",entryId:"entry",companyId:"co",memberId:"emp",locationId:"site",tappedAt:iso(base)};
   const conflicting={id:kind==="in"?"original":"entry",company_id:"co",member_id:"emp",location_id:"site",clock_in:iso(base-1200),clock_out:kind==="out"?iso(base-1):null};
   let sends=0,waits=0, lookups=0;
   await assert.rejects(()=>submitConfirmedPunch({
    send:async()=>{sends++;throw responseError(original,base-10,kind==="out"?conflicting.clock_in:null);},
    confirm:realConfirm(original,async()=>({data:++lookups===1&&when==="during"?null:conflicting,error:null})),
    wait:async()=>{waits++;},
   }),e=>e.code==="punch_conflict"&&/No automatic resend/.test(e.message));
   assert.equal(sends,1);assert.equal(waits,when==="before"?0:1);
  });
 }
}
test("lost response and failed confirmation are unconfirmed, not definitely unsaved",async()=>{
 await assert.rejects(()=>submitConfirmedPunch({
   send:async()=>{throw new Error("fixture response lost");},
   confirm:async()=>{throw new Error("fixture DB inaccessible");},
 }),e=>e instanceof UnconfirmedPunchError&&/may already have saved/.test(e.message)&&!/not saved/i.test(e.message));
});
