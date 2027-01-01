import { lateReasonForClockOut } from "../lib/late-clock-reason.mjs";
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {devicePunchTime} from '../lib/local-shift.mjs';
import {createPunchOutbox,createMemoryStorage} from '../lib/punch-outbox.mjs';
import {proofRequired} from '../lib/proof-policy.js';
const source=readFileSync(new URL('../app/api/time/clock-out/complete/route.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export async function POST','async function POST');
const normalPath='company/entry/walkthrough-1.webm',photoPath='company/entry/book-signature.jpg';
const videoBytes=Uint8Array.from([0x1a,0x45,0xdf,0xa3,1,2,3,4]);
function setup({closed=true,damaged=false,video=true,book=false,failWrite=false,failRead=false,outsider=false,validateOnly=false,inspectOnly=false}={}){
 const tables={company_members:[{id:'worker',company_id:'company',user_id:'user'}],time_entries:[{id:'entry',member_id:outsider?'other':'worker',company_id:'company',location_id:'site',clock_in:'2026-11-24T12:00:00Z',clock_out:closed?'2026-11-24T14:00Z':null,upload_pending:true}],companies:[{id:'company',industry_key:'janitorial_cleaning',require_walkthrough_video:video,require_book_photo:book}],locations:[{id:'site',company_id:'company'}],shift_proof_overrides:[],shift_videos:[{id:'video',time_entry_id:'entry',company_id:'company',member_id:'worker',video_url:normalPath,file_size_bytes:videoBytes.length,notes:damaged?'VIDEO PROOF NEEDS REVIEW: frozen':''}],comm_book:[]};
 let writes=0;const objects=new Map([[normalPath,{bytes:videoBytes}]]),requested=[],parts=new Map();
 const sb={auth:{getUser:async()=>({data:{user:{id:'user'}}})},storage:{from(bucket){assert.ok(['shift-videos','inspection-photos'].includes(bucket));return {
  info:async path=>({data:objects.has(path)?{size:objects.get(path).size||objects.get(path).bytes.length}:null,error:objects.has(path)?null:Error('missing stored object')}),
  download:async path=>({data:objects.has(path)?new Blob([objects.get(path).bytes]):null,error:objects.has(path)?null:Error('missing index')}),
  createSignedUrl:async path=>{requested.push(path);return {data:{signedUrl:'https://private.example/'+encodeURIComponent(path)}};},
 };}},from(table){let values=null;const filters=[];
  const q={select(){return this},eq(k,v){filters.push(r=>r[k]===v);return this},is(k,v){filters.push(r=>(r[k]??null)===v);return this},not(k,op,v){filters.push(r=>(r[k]??null)!==v);return this},limit(){return this},update(v){values=v;return this},async execute(single){const rows=tables[table].filter(r=>filters.every(f=>f(r)));
   if(values){writes++;if(failWrite)return {error:new Error('write failed')};rows.forEach(r=>Object.assign(r,values));}
   if(table==='time_entries'&&writes&&failRead&&!values)return {error:new Error('receipt failed')};
   return {data:single?rows[0]||null:rows,error:null};},maybeSingle(){return this.execute(true)},then(a,b){return this.execute(false).then(a,b)}};return q;}};
 const fetcher=async(url,options)=>{
  const address=new URL(url),path=decodeURIComponent(address.pathname.slice(1));const item=address.hostname==='b2.example'?parts.get(path):objects.get(path);
  if(!item)return new Response('missing',{status:404});
  if(options.method==='HEAD')return new Response(null,{headers:{'content-length':String(item.size||item.bytes.length),'x-amz-version-id':item.version||''}});
  return new Response(item.bytes,{status:206});
 };
 const config={appKey:'synthetic-private-key'};
 const handler=new Function('NextResponse','createClient','checkRateLimit','clientIp','NO_COMMUNICATION_BOOK_NOTE','proofRequired','fetch','createHmac','timingSafeEqual','readPrivateB2MediaConfig','presignPrivateB2Object',source+'\nreturn POST;')({json:(body,opts)=>({body,status:opts?.status||200,ok:!opts?.status||opts.status<400})},()=>sb,()=>({ok:true}),()=>'', 'no book',proofRequired,fetcher,createHmac,timingSafeEqual,()=>config,({objectKey})=>({signedUrl:'https://b2.example/'+encodeURIComponent(objectKey)}));
 return {run:()=>handler(new Request('https://workteams.test/api/time/clock-out/complete',{method:'POST',headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:JSON.stringify({companyId:'company',entryId:'entry',validateOnly,inspectOnly})})),handler,sb,writes:()=>writes,tables,objects,requested,parts,config};
}
let cases=0;
async function check(t,status,label){const before=t.tables.time_entries[0].clock_out;const result=await t.run();assert.equal(result.status,status,label);assert.equal(t.tables.time_entries[0].clock_out,before);
 if(status===409||status===404)assert.equal(t.tables.time_entries[0].upload_pending,true);cases++;return result;}
for(const [options,status] of [[{closed:false},409],[{damaged:true},409],[{book:true},409],[{outsider:true},404],[{failWrite:true},500],[{failRead:true},500],[{},200],[{video:false,book:false},200]])await check(setup(options),status,JSON.stringify(options));
{
 const t=setup();t.objects.clear();await check(t,409,'missing saved video');
}
{
 const t=setup();t.tables.shift_videos[0].video_url='foreign/entry/walkthrough.webm';await check(t,409,'foreign storage path');assert.equal(t.requested.length,0);
}
{
 const t=setup();t.tables.shift_videos[0].file_size_bytes++;await check(t,409,'wrong video size');
}
{
 const t=setup();t.objects.set(normalPath,{bytes:new TextEncoder().encode('not a recording')});t.tables.shift_videos[0].file_size_bytes=t.objects.get(normalPath).bytes.length;await check(t,409,'non-video object');
}
function multipart(t){const path=normalPath+'.parts.json',base=normalPath,bytes=40*1024*1024+10,index={kind:'workteams-walkthrough-parts',version:1,mimeType:'video/webm',bytes,parts:[base+'.part-000.bin',base+'.part-001.bin']};
 t.tables.shift_videos[0].video_url=path;t.tables.shift_videos[0].file_size_bytes=bytes;t.objects.set(path,{bytes:new TextEncoder().encode(JSON.stringify(index))});
 t.objects.set(index.parts[0],{bytes:videoBytes,size:40*1024*1024});t.objects.set(index.parts[1],{bytes:Uint8Array.of(1),size:10});return {path,index};}
{
 const t=setup();multipart(t);await check(t,200,'all multipart recording parts verified');
}
{
 const t=setup(),{index}=multipart(t);t.objects.delete(index.parts[1]);await check(t,409,'missing final video part');
}
{
 const t=setup(),{index}=multipart(t);t.objects.get(index.parts[1]).size=9;await check(t,409,'short final video part');
}
{
 const t=setup(),{path,index}=multipart(t);index.parts[1]='foreign/object';t.objects.set(path,{bytes:new TextEncoder().encode(JSON.stringify(index))});await check(t,409,'foreign manifest part');assert.ok(!t.requested.includes('foreign/object'));
}
{
 const t=setup(),{path,index}=multipart(t);index.mimeType='video/mp4';t.objects.set(path,{bytes:new TextEncoder().encode(JSON.stringify(index))});await check(t,409,'declared container must match stored video');
}
function book(t,bytes=Uint8Array.from([0xff,0xd8,0xff,1,2])){t.tables.comm_book.push({id:'book',company_id:'company',member_id:'worker',time_entry_id:'entry',photo_url:photoPath});t.objects.set(photoPath,{bytes});}
{
 const t=setup({video:false,book:true});book(t);await check(t,200,'saved image is scoped and readable');
}
{
 const t=setup({video:false,book:true});book(t);t.objects.delete(photoPath);await check(t,409,'missing book image');
}
{
 const t=setup({video:false,book:true});book(t,new TextEncoder().encode('not a photograph'));await check(t,409,'non-image book attachment');
}
function privateB2(t,{badSignature=false,foreign=false,missing=false,changedVersion=false}={}){
 const index={kind:'workteams-b2-parts',version:1,mimeType:'video/webm',bytes:videoBytes.length,companyId:'company',memberId:'worker',entryId:foreign?'foreign-entry':'entry',parts:[{key:'workteams/company/entry/video/part-a',bytes:videoBytes.length,versionId:'saved-version'}],expiresAt:Date.now()+100000};
 const key=createHmac('sha256',t.config.appKey).update('workteams-b2-grants-v1').digest();
 const signature=createHmac('sha256',key).update(Buffer.from(JSON.stringify(index)).toString('base64url')).digest('base64url');
 const path='company/worker/b2-private.parts.json';t.tables.shift_videos[0].video_url=path;t.objects.set(path,{bytes:new TextEncoder().encode(JSON.stringify({...index,signature:badSignature?'forged':signature}))});
 if(!missing)t.parts.set(index.parts[0].key,{bytes:videoBytes,version:changedVersion?'changed-version':'saved-version'});
}
for(const [options,status] of [[{},200],[{badSignature:true},409],[{foreign:true},409],[{missing:true},409],[{changedVersion:true},409]]){const t=setup();privateB2(t,options);await check(t,status,'private B2 '+JSON.stringify(options));}

{
 const t=setup();t.tables.companies=[];await check(t,500,'missing company policy never waives proof');assert.equal(t.tables.time_entries[0].upload_pending,true);
}
{
 const t=setup();t.objects.clear();t.tables.shift_proof_overrides.push({company_id:'company',member_id:'worker',time_entry_id:'entry',proof_kind:'walkthrough',reason:' '});await check(t,409,'empty override cannot waive video');
}
{
 const t=setup();t.objects.clear();t.tables.shift_proof_overrides.push({company_id:'company',member_id:'worker',time_entry_id:'entry',proof_kind:'walkthrough',reason:'Camera failed; manager review requested'});await check(t,200,'recorded reason retains explicit management exception');assert.equal(t.tables.time_entries[0].proof_override_used,true);
}
console.log(`ok - ${cases} actual proof-finalization cases validate stored bytes, scope, container signatures, multipart completeness and signed private versions without changing finishing time; semantic notebook/frozen-frame quality is not certified`);

// Read-only online validation never stamps a clock-out or clears proof state.
for (const [options,status] of [[{closed:false,validateOnly:true},200],[{closed:false,validateOnly:true,book:true},409],[{closed:false,validateOnly:true,damaged:true},409]]) {
 const t=setup(options);await check(t,status,'online validation '+JSON.stringify(options));assert.equal(t.writes(),0);assert.equal(t.tables.time_entries[0].clock_out,null);
}
{
 const t=setup({closed:false,video:true,book:true,inspectOnly:true});
 const result=await t.run();assert.equal(result.status,200);assert.equal(result.body.verified.walkthrough,true);assert.equal(result.body.verified.book,false);assert.equal(result.body.proofReady,false);assert.equal(t.writes(),0);
 t.objects.clear();book(t);const other=await t.run();assert.equal(other.body.verified.walkthrough,false);assert.equal(other.body.verified.book,true);assert.equal(t.writes(),0);
}
for(const kind of ['walkthrough','book']){
 const t=setup({closed:false,validateOnly:true,video:kind==='walkthrough',book:kind==='book'});t.objects.clear();t.tables.shift_proof_overrides.push({company_id:'company',member_id:'worker',time_entry_id:'entry',proof_kind:kind,reason:'cannot upload'});await check(t,409,'online override cannot waive '+kind);assert.equal(t.writes(),0);
}
const outSource=readFileSync(new URL('../app/api/time/clock-out/route.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export async function POST','async function POST');
assert.ok(!outSource.includes('validateOnly: true'),'restored clock-out route has no proof pre-verification gate');
assert.ok(!outSource.includes('verifyClockOutProof('),'restored clock-out route never calls the completion verifier');
function clockOutRoute(t){return new Function('lateReasonForClockOut','devicePunchTime','NextResponse','createClient','checkRateLimit','clientIp',outSource+';return POST')(lateReasonForClockOut,devicePunchTime,{json:(body,opts)=>({body,status:opts?.status||200,ok:!opts?.status||opts.status<400})},()=>t.sb,()=>({ok:true}),()=>'');}
function requestOut(offlineAtTap=false){return new Request('https://workteams.test/api/time/clock-out',{method:'POST',headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:JSON.stringify({companyId:'company',entryId:'entry',punchId:'out-original',tappedAt:'2026-11-24T14:00:00.000Z',offlineAtTap})});}
// STAMP FIRST (restored 2026-12-11): with NO proof stored at all, an
// online clock-out stamps the entry and leaves upload_pending set —
// proof can never hold the punch hostage again. The old Dec 2 gate
// asserted 409 here; that behavior is removed on the owner's order.
{
 const t=setup({closed:false,video:true,book:true});t.objects.clear();const post=clockOutRoute(t);
 const result=await post(requestOut());assert.equal(result.status,200);assert.equal(result.body.entry.clock_out,'2026-11-24T14:00:00.000Z');assert.equal(t.tables.time_entries[0].upload_pending,true);assert.equal(t.writes(),1);
 await post(requestOut());assert.equal(t.writes(),1,'idempotent replay writes once');
}
{
 const t=setup({closed:false,video:true,book:true});t.objects.clear();const result=await clockOutRoute(t)(requestOut(true));assert.equal(result.status,200);assert.equal(result.body.entry.clock_out,'2026-11-24T14:00:00.000Z');assert.equal(t.tables.time_entries[0].upload_pending,true);
}
{
 const t=setup({closed:false,video:false,book:false});const result=await clockOutRoute(t)(requestOut());assert.equal(result.status,200);
}
{
 const t=setup({closed:false,video:true,book:true,outsider:true});assert.equal((await clockOutRoute(t)(requestOut(true))).status,404);assert.equal(t.writes(),0);
}
// Page click: stamp first, proof completion second, and an
// unconfirmed tap stays on screen (setFailedTap) with the shift open.
const page=readFileSync(new URL('../app/app/[companyId]/time/page.js',import.meta.url),'utf8');
const clickSource=page.slice(page.indexOf('  async function clockOut(original = null) {'),page.indexOf('  async function retryFailedTap'));
assert.ok(!clickSource.includes('hasAcceptedVideoProof')&&!clickSource.includes('hasAcceptedBookProof'),'page clock-out has no proof gate');
assert.ok(clickSource.indexOf('submitConfirmedPunch({')<clickSource.indexOf('await api("/api/time/clock-out/complete"'),'the stamp is submitted before proof completion runs');
{
 const {boundedPunchWait,submitConfirmedPunch}=await import('../lib/direct-punch.mjs');
 const calls=[];let failedTap=null;let opened='unset';
 const entry={id:'entry',clock_in:'2026-11-24T12:00:00.000Z',clock_out:'2026-11-24T14:00:00.000Z'};
 const invoke=new Function('open','company','member','failedTap','setBusy','setLastShiftLength','setFailedTap','getPosition','submitConfirmedPunch','sendPunchDirect','confirmPunchDirect','clockedOutEntryIdRef','setOpen','proofRef','setProofEntry','setProofNotice','api','load','punchAttemptRef','setWaitingForServerClock','boundedPunchWait','lateReasonValue','legacyPending','runLegacyDrain','confirmedClosedProofRef','entryProofRefs','lateReasonForClockOut','assignmentReadRef','setShiftLoading',clickSource+';return clockOut')(
  {id:'entry',location_id:'site'},{id:'company'},{id:'worker'},null,()=>{},()=>{},(v)=>{failedTap=v},async()=>({lat:1,lng:2}),submitConfirmedPunch,
  async(punch)=>{calls.push(['send',punch.type,punch.id||null,punch.tappedAt]);return entry;},
  async()=>entry,{current:null},(v)=>{opened=v},{current:{hasPendingUploads:()=>false,hasUnsavedRecording:()=>false,hasVerifiedVideo:()=>false}},()=>{},()=>{},
  async(path)=>{calls.push(['api',path]);return {ok:true};},async()=>{},{current:null},()=>{},boundedPunchWait,'',[],async()=>{}, {current:new Set()},{current:new Map()},lateReasonForClockOut,{current:0},()=>{});
 await invoke();
 assert.deepEqual(calls.map(c=>c[0]),['send','api'],'stamp first, completion after');
 assert.match(calls[0][2], /^[0-9a-f-]{36}$/i, 'direct tap sends a stable punch identity');
 assert.ok(Number.isFinite(Date.parse(calls[0][3])),'direct tap sends original timestamp');
 assert.equal(opened,null,'confirmed clock-out clears the open shift');
 assert.equal(failedTap,null);
}
{
 const {boundedPunchWait,submitConfirmedPunch}=await import('../lib/direct-punch.mjs');
 let failedTap=null;let opened='unset';
 const invoke=new Function('open','company','member','failedTap','setBusy','setLastShiftLength','setFailedTap','getPosition','submitConfirmedPunch','sendPunchDirect','confirmPunchDirect','clockedOutEntryIdRef','setOpen','proofRef','setProofEntry','setProofNotice','api','load','punchAttemptRef','setWaitingForServerClock','boundedPunchWait','lateReasonValue','legacyPending','runLegacyDrain','confirmedClosedProofRef','entryProofRefs','lateReasonForClockOut','assignmentReadRef','setShiftLoading',clickSource+';return clockOut')(
  {id:'entry',location_id:'site'},{id:'company'},{id:'worker'},null,()=>{},()=>{},(v)=>{failedTap=v},async()=>null,submitConfirmedPunch,
  async()=>{throw new Error('The connection timed out.');},
  async()=>null,{current:null},(v)=>{opened=v},{current:null},()=>{},()=>{},async()=>({ok:true}),async()=>{},{current:null},()=>{},boundedPunchWait,'',[],async()=>{}, {current:new Set()},{current:new Map()},lateReasonForClockOut,{current:0},()=>{});
 await invoke();
 assert.equal(failedTap?.type,'out','unconfirmed tap is preserved on screen for retry');
 assert.ok(failedTap?.id && Number.isFinite(Date.parse(failedTap?.at)), 'unconfirmed tap keeps original identity and instant');
 assert.equal(opened,'unset','an unconfirmed clock-out never clears the open shift');
}
console.log('ok - restored clock-out stamps first with no proof gate (route + page), completes proof afterward, and an unconfirmed tap stays visible with the shift open');

{
 const t=setup({video:true,inspectOnly:'false'});t.objects.clear();await check(t,409,'string inspection flags cannot bypass proof requirements');assert.equal(t.writes(),0);
}
