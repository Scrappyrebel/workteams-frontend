import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const lib = readFileSync("lib/inspection-checklist-templates.js", "utf8");
const page = readFileSync("app/app/[companyId]/inspections/page.js", "utf8");
const { validateTemplateDraft, saveChecklistTemplate } = new Function(lib.replaceAll("export ", "") + ";return {validateTemplateDraft,saveChecklistTemplate};")();
const draft = { companyId:"c1", createdBy:"actor", name:" Lobby ", siteType:" Office ", locationId:"l1", locations:[{id:"l1"}], itemsText:" Floors \n\n Glass \nTrash" };
for (const [label, patch] of [
 ["empty name",{name:" "}], ["long name",{name:"x".repeat(121)}], ["wrong name type",{name:1}], ["no actor",{createdBy:null}],
 ["no company",{companyId:""}], ["wrong location",{locationId:"l2"}], ["invalid loaded locations",{locations:null}],
 ["bad site type",{siteType:3}], ["bad location",{locationId:null}], ["bad checklist type",{itemsText:[]}],
 ["empty checklist",{itemsText:"\n "}], ["41 lines",{itemsText:Array.from({length:41},(_,i)=>"Item "+i).join("\n")}],
 ["long item",{itemsText:"x".repeat(161)}], ["duplicate",{itemsText:"Floor\n floor "}],
]) test("rejects "+label+" before insert",async()=>{
 let called=0; const input={...draft,...patch};
 assert.ok(validateTemplateDraft(input).error);
 assert.ok((await saveChecklistTemplate({from(){called++;throw Error("must not write");}},input)).error); assert.equal(called,0);
});
test("preserves order, spacing trim, blank lines, optional fields",()=>{
 assert.deepEqual(validateTemplateDraft(draft).row,{company_id:"c1",created_by:"actor",name:"Lobby",site_type:"Office",location_id:"l1",items:["Floors","Glass","Trash"]});
 const r=validateTemplateDraft({...draft,siteType:"",locationId:"",name:"N".repeat(120),itemsText:Array.from({length:40},(_,i)=>String(i).padEnd(160,"x")).join("\n")});
 assert.equal(r.row.items.length,40);assert.equal(r.row.site_type,null);assert.equal(r.row.location_id,null);
});
function provider(reply) {
 let inserts=0, payload;
 return { get inserts(){return inserts;}, get payload(){return payload;}, from(table){assert.equal(table,"inspection_checklist_templates");return {insert(row){inserts++;payload=row;return {select(fields){for(const k of ["id","company_id","name","site_type","location_id","items","created_by","created_at"])assert.ok(fields.includes(k));return {single:async()=>reply(row)};}};}};}};
}
test("only confirmed exact returned record succeeds",async()=>{
 const sb=provider(row=>({data:{...row,id:"new-id",created_at:"2026-01-01"}}));
 const result=await saveChecklistTemplate(sb,draft);
 assert.equal(sb.inserts,1);assert.equal(result.template.id,"new-id");assert.deepEqual(result.template.items,["Floors","Glass","Trash"]);
});
for(const [label, reply] of [
 ["no data",()=>({data:null})],["wrong company",row=>({data:{...row,id:"1",company_id:"other"}})],
 ["wrong actor",row=>({data:{...row,id:"1",created_by:"other"}})],["changed name",row=>({data:{...row,id:"1",name:"changed"}})],
 ["wrong site type",row=>({data:{...row,id:"1",site_type:null}})],["wrong location",row=>({data:{...row,id:"1",location_id:null}})],
 ["short checklist",row=>({data:{...row,id:"1",items:["Floors"]}})],["reordered checklist",row=>({data:{...row,id:"1",items:["Glass","Floors","Trash"]}})],
 ["missing ID",row=>({data:row})],["permission",()=>({error:{code:"42501"}})],["network",()=>{throw Error("network");}],
 ["missing table",()=>({error:{code:"PGRST205"}})]
]) test("does not clear or retry "+label,async()=>{
 const sb=provider(reply);const r=await saveChecklistTemplate(sb,draft);
 assert.ok(r.error);assert.equal(r.template,undefined);assert.equal(sb.inserts,1);
 if(label==="missing table") assert.match(r.error,/unavailable/); else assert.match(r.error,/confirm/);
});
function controller(overrides={}) {
 const src=page.slice(page.indexOf("  async function addTemplate(e)"),page.indexOf("  async function removeTemplate(t)"));
 let calls=0, clears=0, saved=[], error="", pending=false;
 const ctx={loading:false,allowed:true,canInspect:true,activeId:null,saving:false,historyStatus:"ready",templateStatus:"ready",templatesAvailable:true,member:{id:"actor"},company:{id:"c1"},locations:draft.locations,tplName:draft.name,tplSiteType:draft.siteType,tplLocationId:draft.locationId,tplItemsText:draft.itemsText, request:{current:1},templateSave:{current:false},supabase:()=>({}),setTplError:e=>{error=e;},setTplSaving:v=>{pending=v;},setTemplates:up=>{saved=up(saved);},setTplName:()=>clears++,setTplSiteType:()=>clears++,setTplLocationId:()=>clears++,setTplItemsText:()=>clears++,saveChecklistTemplate:async()=>{calls++;return {template:{id:"1"}};},...overrides};
 const run=new Function(...Object.keys(ctx),src+";return addTemplate;")(...Object.values(ctx));
 return {ctx,run:()=>run({preventDefault(){}}),state:()=>({calls,clears,saved,error,pending})};
}
for(const patch of [{loading:true},{allowed:false},{canInspect:false},{activeId:"active"},{saving:true},{historyStatus:"error"},{templateStatus:"error"},{templatesAvailable:false},{member:null}]) test("controller rejects unavailable scope "+JSON.stringify(patch),async()=>{
 const c=controller(patch);await c.run();assert.equal(c.state().calls,0);assert.equal(c.state().clears,0);assert.match(c.state().error,/not ready/);
});
test("duplicate tap cannot save twice; confirmed result clears once",async()=>{
 const c=controller();await Promise.all([c.run(),c.run()]);assert.equal(c.state().calls,1);assert.equal(c.state().clears,4);assert.equal(c.state().saved.length,1);assert.equal(c.state().pending,false);
});
test("failed or uncertain save retains inputs",async()=>{
 const c=controller({saveChecklistTemplate:async()=>({error:"Unconfirmed"})});await c.run();assert.equal(c.state().clears,0);assert.equal(c.state().error,"Unconfirmed");assert.equal(c.state().pending,false);
});
test("stale completion does not mutate current list or clear form",async()=>{
 const request={current:1};const c=controller({request,saveChecklistTemplate:async()=>{request.current++;return {template:{id:"late"}};}});await c.run();assert.equal(c.state().clears,0);assert.equal(c.state().saved.length,0);
});
test("original workflow and photo operations remain outside template save",()=>{
 const ctl=page.slice(page.indexOf("  async function addTemplate(e)"),page.indexOf("  async function removeTemplate(t)"));
 assert.ok(!ctl.includes("storage.") && !ctl.includes(".from("));assert.match(page,/onClick=\{startInspection\} disabled=\{saving \|\| tplSaving \|\| !copyReady\}/);
 for(const field of ["tplName","tplSiteType","tplLocationId","tplItemsText"]) assert.ok(page.includes("value={"+field+"} disabled={tplSaving}"));
});
