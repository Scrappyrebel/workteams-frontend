import assert from "node:assert/strict";
import fs from "node:fs";
import {lateReasonForClockOut} from "../lib/late-clock-reason.mjs";
const pass=name=>console.log("ok - "+name);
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
