import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const page=fs.readFileSync("app/app/[companyId]/temp/page.js","utf8");
const view=page.slice(page.indexOf("function TempOffersView"));
assert.match(page,/<TempOffersView key=\{company.id\}/);
assert.match(view,/!loading && !loadProblem && open.length === 0/);
const state={};
const ctx={companyId:"test",generation:{current:0},busy:{current:false},loading:false,loadProblem:false,
 supabase:()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}}),
 useEffect:()=>{},setMsg:x=>state.msg=x,setSending:x=>state.sending=x,problem:x=>state.error=x,
 setLoading:x=>state.loading=x,setOffers:x=>state.offers=x};
vm.runInNewContext(view.slice(view.indexOf("async function load()"),view.indexOf("  const open = offers")),ctx);
for(const response of [async()=>{throw Error()},async()=>({ok:false,json:async()=>({offers:[]})}),async()=>({ok:true,json:async()=>({})})]){
 ctx.fetch=response;await ctx.load();assert.equal(state.error,true);assert.equal(state.loading,false);
}
let sends=0;
ctx.fetch=async(_,o)=>{if(o.method==="PATCH"){sends++;throw Error()}return {ok:true,json:async()=>({offers:[{id:"x"}]})}};
await ctx.load();assert.equal(state.error,false);assert.equal(state.offers[0].id,"x");
await Promise.all([ctx.respond("x","accepted"),ctx.respond("x","accepted")]);
assert.equal(sends,1);assert.equal(state.sending,false);assert.match(state.msg,/could not be confirmed/);
