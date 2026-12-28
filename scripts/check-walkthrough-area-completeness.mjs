import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readWalkthroughAreas } from "../lib/walkthrough-area-read.mjs";

const parent="fake-walkthrough", PAGE="app/app/[companyId]/walkthroughs/[id]/page.js";
function provider({size=1300,cap=67,fail=false,lateError=false,dup=false,drift=false,missingCount=false,emptyPage=false,foreign=false,extra=false,throws=false}={}){
  const rows=Array.from({length:size},(_,i)=>({id:"area-"+i,walkthrough_id:parent,square_footage:i===size-1?900:10}));
  let queries=[];
  const sb={from(table){
    assert.equal(table,"walkthrough_areas");let cols,opts,filter,order=[];
    const q={select(c,o){cols=c;opts=o;return q},eq(k,v){filter=[k,v];return q},order(k,o){order.push([k,o]);return q},
      async range(a,b){
        assert.equal(cols,"*");assert.equal(opts.count,"exact");
        assert.deepEqual(filter,["walkthrough_id",parent]);
        assert.deepEqual(order,[["sort_order",{ascending:true}],["created_at",{ascending:true}],["id",undefined]]);
        queries.push([a,b]);assert.equal(b-a,249);
        if(throws)throw Error("fixture");
        if(fail||lateError&&a>0)return {data:null,error:{message:"fixture"},count:rows.length};
        let data=rows.slice(a,Math.min(b+1,a+cap));
        if(a>0&&dup)data=[rows[0],...data.slice(1)];
        if(a>0&&emptyPage)data=[];
        if(foreign&&a>0)data=[{...data[0],walkthrough_id:"other"},...data.slice(1)];
        if(extra&&a===0)data=[...data,{id:"extra",walkthrough_id:parent,square_footage:500}];
        return {data,count:missingCount?null:rows.length+(drift&&a>0?1:0),error:null};
      }
    };return q;
  }};
  return {sb,rows,queries};
}

test("complete area register retains final measured area under provider cap",async()=>{
  const f=provider();const rows=await readWalkthroughAreas(f.sb,parent);
  assert.equal(rows.length,1300);assert.deepEqual(rows,f.rows);
  assert.equal(rows.reduce((s,a)=>s+a.square_footage,0),13890);
  assert.equal(f.queries.length,20);
});
for(const [label,opts] of Object.entries({empty:{size:0},one:{size:1},smaller:{size:431,cap:40}})){
 test("verified "+label+" register is complete",async()=>{const f=provider(opts);assert.deepEqual(await readWalkthroughAreas(f.sb,parent),f.rows)});
}
for(const flag of ["fail","lateError","dup","drift","missingCount","emptyPage","foreign","throws"]){
 test("unverified "+flag+" refuses entire list",async()=>{const f=provider({[flag]:true});await assert.rejects(readWalkthroughAreas(f.sb,parent))});
}
test("count smaller than returned data refuses list",async()=>{const f=provider({size:1,extra:true});await assert.rejects(readWalkthroughAreas(f.sb,parent))});
test("missing parent identity never queries",()=>{const f=provider();assert.throws(()=>readWalkthroughAreas(f.sb,""));assert.equal(f.queries.length,0)});
test("actual screen only uses verified current area context and guards every area-dependent action",()=>{
 const c=readFileSync(PAGE,"utf8");
 assert.match(c,/const areaReady = areaRead.key === areaKey && areaRead.status === "ready"/);
 assert.match(c,/const areas = areaReady \? areaRead.rows : \[\]/);
 assert.match(c,/\.eq\("id", wid\)\s*\.eq\("company_id", company.id\)\s*\.single\(\)/);
 assert.ok(c.indexOf("if (error || !data)")<c.indexOf("await readWalkthroughAreas(sb, wid)"));
 assert.match(c,/if \(request === areaRequest.current\) setAreaRead\(\{ key: areaKey, status: "ready", rows \}\)/);
 assert.match(c,/role="alert">The complete area list could not be verified/);
 assert.match(c,/\{areaReady && areas.length > 0 && \(/);
 assert.match(c,/const scopeText = areaReady \? buildScope\(walkthrough, areas\) : ""/);
 for(const action of ["saveArea","removeArea","copyScope","useInBid","createWorkOrders"]){
  const from=c.indexOf("async function "+action+"(");
  const guard=c.indexOf("if (!areaReady) return;",from);
  assert.ok(from>=0&&guard>=from&&guard-from<120,action+" fails closed");
 }
});
