import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {confirmedBidWrite} from "../lib/bid-write-receipt.mjs";
import { validatedRateAreaRates } from "../lib/bid-input-validation.mjs";
const page=fs.readFileSync("app/app/[companyId]/bids/page.js","utf8");
const handler=page.slice(page.indexOf("  async function saveRateArea(e)"),page.indexOf("  function startEditRa(r)"));
const form={name:" Fake ",rate_per_sqft:"0.125",rate_per_hour:"45.25",notes:" note "};
async function run(raForm=form,opts={}){
 const writes=[],alerts=[],saving=[],resets=[];
 let loads=0;
 function result(row,id){if(opts.thrown)throw Error("network");if(opts.missing)return undefined;if(opts.ambiguous)return {};return {data:opts.error?null:{...row,id:id||"saved"},error:opts.error?{message:"save failed"}:null}}
 const sb={from(table){let row,op,where={};return {insert(v){row=v;op="insert";return this},update(v){row=v;op="update";return this},eq(k,id){where[k]=id;return this},select(){return this},async single(){if(op==="update"){assert.deepEqual(where,{id:"existing",company_id:"fake"});writes.push({table,row,k:"id",id:where.id})}else writes.push({table,row});return result(row,where.id)}}}};
 const bindings={raForm,editingRa:opts.editingRa??null,rateAreas:[{id:"existing"}],company:{id:"fake"},validatedRateAreaRates,confirmedBidWrite,ratePending:{current:false},rateNow:{current:raForm},isManager:true,allowed:true,listState:"ready",version:{current:1},supabase:()=>sb,setRaSaving:v=>saving.push(v),alert:v=>alerts.push(v),setRaForm:v=>resets.push(typeof v==="function"?v(raForm):v),setEditingRa:v=>resets.push(typeof v==="function"?v(opts.editingRa??null):v),load:()=>loads++};
 await new Function(...Object.keys(bindings),handler+"\nreturn saveRateArea;")(...Object.values(bindings))({preventDefault(){}});
 return {writes,alerts,saving,resets,loads};
}
for(const field of ["rate_per_sqft","rate_per_hour"]){
 for(const value of ["-2","12dollars","1.2.3","Infinity","NaN","1e999","0x10","99999999999999999"]){
  test("reject "+field+" "+value+" before insert",async()=>{const r=await run({...form,[field]:value});assert.deepEqual(r.writes,[]);assert.equal(r.alerts.length,1);assert.deepEqual(r.saving,[]);assert.deepEqual(r.resets,[])});
 }
}
test("invalid edit remains unchanged",async()=>{const r=await run({...form,rate_per_hour:"bad"},{editingRa:"existing"});assert.deepEqual(r.writes,[]);assert.equal(r.alerts.length,1);assert.deepEqual(r.resets,[])});
test("valid fractional rates, trim and note retained",async()=>{const r=await run();assert.deepEqual(r.writes,[{table:"rate_areas",row:{company_id:"fake",name:"Fake",rate_per_sqft:0.125,rate_per_hour:45.25,notes:"note"}}]);assert.deepEqual(r.saving,[true,false]);assert.equal(r.loads,1);assert.equal(r.resets.length,2);assert.deepEqual(r.alerts,[])});
test("valid edit preserves id and explicit blank/zero",async()=>{const r=await run({...form,rate_per_sqft:"",rate_per_hour:"0",notes:""},{editingRa:"existing"});assert.deepEqual(r.writes,[{table:"rate_areas",row:{company_id:"fake",name:"Fake",rate_per_sqft:null,rate_per_hour:0,notes:null},k:"id",id:"existing"}]);assert.equal(r.loads,1);assert.deepEqual(r.alerts,[])});
test("two blank rates remain optional",()=>assert.deepEqual(validatedRateAreaRates({rate_per_sqft:"",rate_per_hour:""}),{rate_per_sqft:null,rate_per_hour:null}));
test("missing name still refuses write",async()=>{const r=await run({...form,name:" "});assert.deepEqual(r.writes,[]);assert.equal(r.alerts.length,1)});
for(const opt of [{error:true},{thrown:true},{missing:true},{ambiguous:true}]){
 test("failed or unconfirmed save preserves entry "+JSON.stringify(opt),async()=>{const r=await run(form,opt);assert.equal(r.writes.length,1);assert.deepEqual(r.saving,[true,false]);assert.deepEqual(r.resets,[]);assert.equal(r.loads,0);assert.equal(r.alerts.length,1)});
}
test("form still uses actual validated handler and browser nonnegative numeric controls",()=>{assert.match(page,/onSubmit=\{saveRateArea\}/);assert.match(page,/validatedRateAreaRates\(raForm\)/);assert.match(page,/type="number"\s+min="0"\s+step="any"\s+value=\{raForm.rate_per_sqft\}/);assert.match(page,/type="number"\s+min="0"\s+step="any"\s+value=\{raForm.rate_per_hour\}/)});
