import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSupplyRows, missingSupplyReadColumn } from "../lib/supply-register-read.mjs";
const page=readFileSync("app/app/[companyId]/locations/page.js","utf8");
const start=page.includes("async function scopedRows")?page.indexOf("  async function scopedRows"):page.indexOf("  async function load()");
const loadSource=page.slice(start,page.indexOf("\n  useEffect(() =>",start));
const activitySource=page.slice(page.indexOf("  async function loadActivity"),page.indexOf("  function startEdit"));
const moneySource=page.includes("function moneyCents(")?page.slice(page.indexOf("function moneyCents("),page.indexOf("async function geocodeAddress")):"";
const site={company_id:"A",location_id:"L"}, base={company_id:"A"};
function fixtures(){return {
  locations:[{...base,id:"L",name:"Site A",notes:"legacy private",client_phone:"legacy phone"}],
  location_private:[{...site,notes:"FAKE GATE NOTE",client_phone:"FAKE PHONE"}],
  rate_areas:[{...base,id:"rate_A",name:"Area A"}],
  shifts:Array.from({length:42},(_,i)=>({...site,id:"shift"+String(i).padStart(2,"0"),member_id:"member"+(i%3),shift_date:"2026-12-25",start_time:"09:00",end_time:"10:00",department:"cleaning",position_name:"cleaner"})),
  team_directory:[0,1,2].map(i=>({...base,id:"member"+i,display_name:"Fake member "+i})),
  work_orders:Array.from({length:36},(_,i)=>({...site,id:"wo"+i,status:"open",title:"Fake job",priority:"normal",due_date:"2026-12-25"})),
  inspections:Array.from({length:30},(_,i)=>({...site,id:"insp"+i,inspection_date:"2026-12-23",created_at:"2026-12-23",score:5})),
  bids:Array.from({length:550},(_,i)=>({...site,id:"bid"+i,status:i%2===0?"accepted":"sent"})),
  invoices:Array.from({length:525},(_,i)=>({...site,id:"inv"+i,status:"issued",invoice_number:i,total:"1.23",amount_paid:"0.23",issue_date:"2026-12-23"}))
}}
function build(opts={}){
  const data=opts.data??fixtures(),calls=[],updates=[],state={};
  const scope={key:"A/viewer"},activeScope={current:scope},readVersion={current:0},activityVersion={current:0};
  const sb={from(table){
    const filters=[],orders=[];let cols,limit,exact;
    const query={
      select(c,o){cols=c;exact=o?.count==="exact";return this},
      eq(k,v){filters.push(r=>r[k]===v);return this},
      in(k,v){filters.push(r=>v.includes(r[k]));return this},
      gte(k,v){filters.push(r=>r[k]>=v);return this},
      order(k,o={}){orders.push([k,o.ascending!==false]);return this},
      limit(n){limit=n;return this},
      async range(a,b){return result(a,b)},
      then(resolve,reject){return result(0,(limit??1000)-1).then(resolve,reject)}
    };
    async function result(a,b){
      calls.push({table,cols,exact,a,b,orders:[...orders]});
      await opts.delay?.(table,a,cols);
      const err=opts.error?.(table,a,cols);if(err)return{error:typeof err==="object"?err:{code:"42501",message:"FAKE denied"},data:null,count:null};
      let rows=(data[table]||[]).filter(r=>filters.every(f=>f(r)));
      for(const [k,asc] of [...orders].reverse())rows.sort((x,y)=>String(x[k]).localeCompare(String(y[k]))*(asc?1:-1));
      const count=rows.length;
      rows=rows.slice(a,Math.min(b+1,a+(opts.cap??73))).map(r=>{
        if(cols==="*")return {...r};
        const copy={};
        for(const c of cols.split(",").map(v=>v.trim())){
          const [alias,key]=c.includes(":")?c.split(":"):[c,c];
          if(Object.hasOwn(r,key))copy[alias]=r[key];
        }
        return copy;
      });
      return opts.alter?.({table,a,rows,count,cols})??{data:rows,count:exact?count:null,error:null};
    }
    return query;
  }};
  const ctx={company:{id:"A",timezone:"America/Chicago"},canManage:opts.canManage!==false,ratesAllowed:opts.ratesAllowed!==false,
    activeScope,scope,readVersion,activityVersion,supabase:()=>sb,chicagoToday:()=>"2026-12-24",
    readVerifiedRows:readSupplyRows,missingSupplyReadColumn,state,updates,
  };
  const src=moneySource+"\nlet locations=[],loadedScope=null,activityByLoc={},activityOpen=null;\n"+
    ["Loaded","LoadedScope","Locations","LoadError","ErrorScope","RateAreas","ActivityOpen","ActivityByLoc"].map(k=>{
      const v={LoadedScope:"loadedScope",Locations:"locations",ActivityByLoc:"activityByLoc",ActivityOpen:"activityOpen"}[k];
      return `function set${k}(x){let val=typeof x==="function"?x(${v||"state."+k}):x;${v?v+"=val;":""}state.${k}=val;updates.push("${k}")}`;
    }).join("\n")+"\n"+loadSource+"\n"+activitySource+"\nreturn {load,loadActivity,toggleActivity};";
  const h=new Function(...Object.keys(ctx),src)(...Object.values(ctx));
  return{...h,state,scope,activeScope,readVersion,activityVersion,calls,updates}
}
async function run(opts={}){const h=build(opts);await h.load();await h.loadActivity("L");return h}
const activity=h=>h.state.ActivityByLoc?.L;
test("manager receives only verified tenant private details, complete main list",async()=>{
  const h=await run();assert.equal(h.state.Locations[0].notes,"FAKE GATE NOTE");assert.equal(h.state.Locations[0].client_phone,"FAKE PHONE");assert.equal(h.state.LoadedScope,h.scope);
});
test("supervisor never requests private rows, rates or manager-only financial results",async()=>{
  const h=await run({canManage:false});
  assert.equal(h.state.Locations[0].notes,"");assert.equal(h.state.Locations[0].client_phone,"");
  for(const t of ["location_private","rate_areas","bids","invoices"])assert(!h.calls.some(c=>c.table===t),t);
  assert(!activity(h).bidCounts&&!activity(h).invoices);
});
test("main location projection excludes legacy private columns before response",async()=>{
  const h=await run({canManage:false});
  const q=h.calls.find(c=>c.table==="locations");
  assert(q.cols!=="*"&&!q.cols.includes("client_phone")&&!q.cols.includes("notes"));
});
test("private read failure is not editable blank access detail",async()=>{
  const h=await run({error:t=>t==="location_private"});assert.equal(h.state.LoadedScope,null);assert(h.state.LoadError.includes("couldn't be verified"));assert.equal(h.state.Locations.length,0);
});
test("location list cap cannot hide 1010 site records",async()=>{
  const data=fixtures();data.locations=Array.from({length:1010},(_,i)=>({...base,id:i===0?"L":"loc"+i,name:"Site "+i}));
  const h=await run({data});assert.equal(h.state.Locations.length,1010);assert.equal(h.state.LoadedScope,h.scope);
});
test("foreign private row or rate mapping fails closed",async()=>{
  for(const table of ["locations","location_private","rate_areas"]){
    const h=await run({alter:({table:t,a,rows,count})=>t===table?{data:rows.map(r=>({...r,company_id:"B"})),count,error:null}:undefined});
    assert.equal(h.state.LoadedScope,null);assert.equal(h.state.Locations.length,0);
  }
});
test("all sample counts exact, not returned row cap or misleading 25+",async()=>{
  const h=await run();const a=activity(h);assert.equal(a.shiftCount,42);assert.equal(a.workOrderCount,36);assert.equal(a.inspectionCount,30);
  assert.equal(a.shifts.length,3);assert.equal(a.workOrders.length,3);assert.deepEqual(a.issues,[]);
});
test("complete bids and invoices beyond former 500 cap; exact stored cents",async()=>{
  const h=await run();const a=activity(h);assert.equal(a.bidCounts.accepted,275);assert.equal(a.bidCounts.sent,275);
  assert.equal(a.invoices.count,525);assert.equal(a.invoices.invoiced,645.75);assert.equal(a.invoices.owed,525);
});
test("failed or truncated section visibly unknown, other sections survive",async()=>{
  for(const t of ["shifts","work_orders","inspections","bids","invoices"]){
    const h=await run({error:table=>table===t});const a=activity(h);
    assert(a.issues.length>0,t);
    const key={shifts:"shifts",work_orders:"workOrders",inspections:"inspections",bids:"bidCounts",invoices:"invoices"}[t];assert.equal(a[key],undefined);
  }
  const h=await run({alter:({table,a,rows,count})=>table==="shifts"?{data:rows.slice(0,1),count,error:null}:undefined});
  assert(!activity(h).shifts);assert(activity(h).issues.includes("Scheduled shift records"));
});
test("partial/duplicate invoice page and malformed cash do not show partial totals",async()=>{
  for(const kind of ["count","duplicate","empty"]){
    const h=await run({alter:({table,a,rows,count})=>table==="invoices"&&a>0?{data:kind==="duplicate"?[rows[0],rows[0]]:kind==="empty"?[]:rows,count:kind==="count"?count+1:count,error:null}:undefined});
    assert(!activity(h).invoices);assert(activity(h).issues.includes("Invoices"));
  }
  for(const amount of [null,"12x","1.234",-1]){
    const data=fixtures();data.invoices[0].amount_paid=amount;const h=await run({data});
    assert(!activity(h).invoices);assert(activity(h).issues.includes("Invoices"));
  }
});
test("known legacy shift-column absence permits narrow fallback, permission failure does not",async()=>{
  const h=await run({error:(t,a,cols)=>t==="shifts"&&cols.includes("position_name")?{code:"42703",message:"column position_name does not exist"}:null});
  assert.equal(activity(h).shiftCount,42);assert.equal(h.calls.filter(c=>c.table==="shifts").length,2);
  const denied=await run({error:t=>t==="shifts"});assert.equal(denied.calls.filter(c=>c.table==="shifts").length,1);assert(!activity(denied).shifts);
});
test("foreign directory and activity records excluded rather than presenting names or money",async()=>{
  for(const t of ["team_directory","shifts","work_orders","inspections","bids","invoices"]){
    const h=await run({alter:({table,rows,count})=>table===t?{data:rows.map(r=>({...r,company_id:"B"})),count,error:null}:undefined});
    const a=activity(h);assert(a.issues.length>0,t);
    if(t==="team_directory")assert(a.shifts.every(s=>s.who==="Team member (name unverified)"));
    else assert.equal(a[{shifts:"shifts",work_orders:"workOrders",inspections:"inspections",bids:"bidCounts",invoices:"invoices"}[t]],undefined);
  }
});
test("old viewer location results cannot publish after scope switch",async()=>{
  let release,entered;const waiting=new Promise(r=>release=r),started=new Promise(r=>entered=r);
  const h=build({delay:async t=>{if(t==="locations"){entered();await waiting}}});
  const pending=h.load();await started;h.activeScope.current={key:"B/viewer"};release();await pending;
  assert(!h.updates.includes("Locations"));assert(!h.calls.some(c=>c.table==="location_private"));
});
test("late manager activity scope switch cannot publish or continue private queries",async()=>{
  let release,entered;const waiting=new Promise(r=>release=r),started=new Promise(r=>entered=r);
  const h=build({delay:async t=>{if(t==="shifts"){entered();await waiting}}});
  await h.load();const pending=h.loadActivity("L");await started;h.activeScope.current={key:"A/supervisor"};release();await pending;
  assert(!activity(h));assert(!h.calls.some(c=>c.table==="invoices"||c.table==="bids"||c.table==="team_directory"));
});
test("refresh same site reads again; older result cannot repaint",async()=>{
  let release,entered,first=true;const waiting=new Promise(r=>release=r),started=new Promise(r=>entered=r);
  const h=build({delay:async t=>{if(t==="shifts"&&first){first=false;entered();await waiting}}});
  await h.load();const pending=h.loadActivity("L");await started;await h.loadActivity("L");const result=activity(h);assert(result);
  release();await pending;assert.equal(activity(h),result);
  await h.loadActivity("L");assert(h.calls.filter(c=>c.table==="shifts").length>=3);
});
test("render is scoped and explicitly manager-gated; verification and writes untouched separate review",()=>{
  assert(page.includes("loadedScope !== scope"));
  assert(page.includes("canManage && l.client_phone")&&page.includes("canManage && l.notes"));
  assert(page.includes("canManage && activityByLoc[l.id]?.bidCounts")&&page.includes("canManage && activityByLoc[l.id]?.invoices"));
  assert(page.includes("<LocationsContent key={key} />")&&page.includes("Refresh site activity")&&page.includes("These sections are not shown as zero."));
});
