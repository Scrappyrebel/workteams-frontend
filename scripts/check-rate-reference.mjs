import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {rateLookupInput,providerReferences,checkedRateResponse} from "../lib/rate-reference.mjs";
const route=readFileSync(new URL("../app/api/rate-lookup/route.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace("export async function POST","async function POST");
const valid={companyId:"sample-company",area:"Testville, MO",frequency:"weekly",jobType:"commercial"};
const row={title:"Sample public guide",url:"https://example.com/guide",description:"Reference price"};
function fixture({body=valid,provider="you",reply,ok=true}={}){
 let calls=0;
 const sb={auth:{getUser:async()=>({data:{user:{id:"user"}},error:null})},from(){const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{role:"owner"}})};return q;}};
 const mockFetch=async (url,options)=>{calls++;return {ok,status:ok?200:503,json:async()=>reply??(provider==="you"?{results:{web:[row]}}:{web:{results:[row]}})};};
 const process={env:provider==="you"?{YOUCOM_API_KEY:"fixture"}:{BRAVE_SEARCH_API_KEY:"fixture"}};
 const run=new Function("createClient","checkRateLimit","clientIp","rateLookupInput","providerReferences","process","fetch",route+"\nreturn POST;")(()=>sb,()=>({ok:true}),()=>"",rateLookupInput,providerReferences,process,mockFetch);
 return {run:()=>run(new Request("https://example.com/api/rate-lookup",{method:"POST",headers:{Authorization:"Bearer fixture"},body:JSON.stringify(body)})),calls:()=>calls};
}
for(const provider of ["you","brave"])test("confirmed "+provider+" references retain source, title and query",async()=>{
 const f=fixture({provider});const r=await f.run();const v=await r.json();assert.equal(v.ok,true);assert.equal(f.calls(),2);assert.equal(v.results.length,2);assert.equal(v.results[0].snippet,row.description);assert.equal(v.results[0].url,row.url);assert.ok(v.results[0].query.includes(valid.area));assert.deepEqual(checkedRateResponse(r,v),v.results);
});
for(const body of [{...valid,area:9},{...valid,frequency:[]},{...valid,jobType:{}},{...valid,companyId:5},null,[],{...valid,area:" "}])test("ordinary invalid fields report form error without external request: "+JSON.stringify(body),async()=>{
 const f=fixture({body});const r=await f.run();assert.equal(r.status,400);assert.equal((await r.json()).ok,false);assert.equal(f.calls(),0);
});
for(const provider of ["you","brave"]){
 test("real empty "+provider+" results are distinguishable from failure",async()=>{
  const f=fixture({provider,reply:provider==="you"?{results:{web:[]}}:{web:{results:[]}}});const r=await f.run();const v=await r.json();assert.deepEqual(v,{ok:true,results:[]});
 });
 test("missing "+provider+" results do not look like a verified empty search",async()=>{const f=fixture({provider,reply:{}});const v=await (await f.run()).json();assert.deepEqual(v,{ok:false,error:"search_failed"});});
}
test("provider failure is not an empty result",async()=>{const f=fixture({ok:false});assert.equal((await(await f.run()).json()).error,"search_failed");});
test("invalid source shape refused",()=>{assert.throws(()=>providerReferences({results:{web:[{title:3,url:"https://example.com"}]}},"you","sample"));});
test("UI refuses wrong status or incomplete list",()=>{assert.equal(checkedRateResponse({ok:false},{ok:true,results:[]}),null);assert.equal(checkedRateResponse({ok:true},{ok:true}),null);assert.equal(checkedRateResponse({ok:true},{ok:true,results:[{}]}),null);assert.deepEqual(checkedRateResponse({ok:true},{ok:true,results:[]}),[]);});
test("actual rate lookup uses explicit response check, scoped component, and pending guard",()=>{
 const ui=readFileSync(new URL("../components/RateLookup.js",import.meta.url),"utf8");
 for(const n of ["checkedRateResponse(res,json)","if (!a || inFlight.current) return;","if (!active()) return;","areaRef.current=e.target.value;","key={JSON.stringify([props.companyId,props.frequency,props.jobType])}","inFlight.current=false;"])assert.ok(ui.includes(n),n);
 assert.equal((ui.match(/fetch\("\/api\/rate-lookup"/g)||[]).length,1);
});
