import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {draftBidFields,bidClassification,confirmedBidWrite} from "../lib/bid-write-receipt.mjs";
import { validatedBidItem, validatedBidPricing, bidPricingPreview } from "../lib/bid-input-validation.mjs";
const form={description:"Cleaning",quantity:"2.5",unit_price:"10.25"};
const pricing={mode:"hourly",hours:"2.5",hourly_rate:"45.25",square_footage:"999",rate_per_sqft:"9"};
test("fractional quantity preserved",()=>assert.deepEqual(validatedBidItem(form),{description:"Cleaning",quantity:2.5,unit_price:10.25}));
test("explicit free line is still valid",()=>assert.equal(validatedBidItem({...form,unit_price:"0"}).unit_price,0));
for(const v of ["","0","-1","2items","1e3","Infinity","NaN","0xF","1.2.3"])test("reject invalid quantity "+v,()=>assert.throws(()=>validatedBidItem({...form,quantity:v})));
for(const v of ["","-1","2dollars","NaN","Infinity","1e9"])test("reject invalid unit price "+v,()=>assert.throws(()=>validatedBidItem({...form,unit_price:v})));
test("hourly selects only active fields",()=>assert.deepEqual(validatedBidPricing(pricing),{pricing_mode:"hourly",hours:2.5,hourly_rate:45.25,square_footage:null,rate_per_sqft:null}));
test("fractional sqft precision preserved",()=>assert.deepEqual(validatedBidPricing({...pricing,mode:"sqft",square_footage:"1250.5",rate_per_sqft:".125"}),{pricing_mode:"sqft",hours:null,hourly_rate:null,square_footage:1250.5,rate_per_sqft:.125}));
test("blank optional estimate draft stays unpriced",()=>assert.deepEqual(validatedBidPricing({...pricing,hours:"",hourly_rate:"0"}),{pricing_mode:"hourly",hours:null,hourly_rate:null,square_footage:null,rate_per_sqft:null}));
for(const v of ["-1","12hours","Infinity","1e5","0x20"])test("reject invalid hourly "+v,()=>assert.throws(()=>validatedBidPricing({...pricing,hours:v})));
test("oversized price refused",()=>assert.throws(()=>validatedBidItem({...form,quantity:"1000000000",unit_price:"1000000000"})));
test("unknown mode refused",()=>assert.throws(()=>validatedBidPricing({...pricing,mode:"bad"})));
test("preview uses same pricing validation and does not invent price from invalid or blank",()=>{assert.equal(bidPricingPreview(pricing),113.125);assert.equal(bidPricingPreview({...pricing,hours:""}),null);assert.equal(bidPricingPreview({...pricing,hours:"12h"}),null)});
const dir="app/app/[companyId]/bids/",detail=fs.readFileSync(dir+"[id]/page.js","utf8"),list=fs.readFileSync(dir+"page.js","utf8");
const sp=detail.slice(detail.indexOf("  async function savePricing("),detail.indexOf("  async function addItem("));
const ai=detail.slice(detail.indexOf("  async function addItem("),detail.indexOf("  async function removeItem("));
const sv=list.slice(list.indexOf("  async function save(e)"),list.indexOf("  // Rate area for",list.indexOf("  async function save(e)")));
async function run(src,name,over={}){
 const writes=[],alerts=[],saving=[],filters=[];
 const sb={from(table){let row,op,where={};return {
   insert(v){op="insert";row=v;return this},
   update(v){op="update";row=v;return this},
   eq(k,id){where[k]=id;return this},select(){return this},
   async maybeSingle(){assert.equal(table,"bids");assert.deepEqual(where,{id:"fake",company_id:"company"});return {data:{id:"fake",company_id:"company",status:"draft"},error:null}},
   async single(){writes.push(op==="update"?{table,row,id:where.id}:{table,row});if(op==="update")assert.deepEqual(where,{id:"fake",company_id:"company",status:"draft"});return {data:{id:op==="update"?"fake":"saved",...(table==="bids"&&op==="update"?{company_id:"company",status:"draft"}:{}),...row},error:null}}
 }}};
 const b={validatedBidPricing,validatedBidItem,draftBidFields,bidClassification,confirmedBidWrite,form:{...form,client_name:"Fake",title:"Draft",pricing_mode:"hourly",client_email:"",location_id:"",valid_until:"",frequency:"weekly",job_type:"commercial",hours:"2",hourly_rate:"45"},pricing:{...pricing,client_email:"",frequency:"weekly",job_type:"commercial"},isDraft:true,bidId:"fake",bid:{id:"fake",company_id:"company"},company:{id:"company"},isManager:true,allowed:true,listState:"ready",readState:{key:"key",status:"ready"},readKey:"key",draftPending:{current:false},version:{current:1},loadVersion:{current:1},locations:[],setSaving:v=>saving.push(v),alert:v=>alerts.push(v),supabase:()=>sb,load:()=>{},setForm:()=>{},setBid:()=>{},emptyForm:{},...over};
 b.pricingNow={current:b.pricing};
 await new Function(...Object.keys(b),src+"\nreturn "+name+";")(...Object.values(b))({preventDefault(){}});return{writes,alerts,saving};
}
test("actual draft pricing rejects negative before update",async()=>{const r=await run(sp,"savePricing",{pricing:{...pricing,hours:"-1"}});assert.deepEqual(r.writes,[]);assert.equal(r.alerts.length,1);assert.deepEqual(r.saving,[])});
test("actual add item refuses zero quantity, not one",async()=>{const r=await run(ai,"addItem",{form:{...form,quantity:"0"}});assert.deepEqual(r.writes,[]);assert.equal(r.alerts.length,1)});
test("actual add item preserves fractional and valid price",async()=>{const r=await run(ai,"addItem");assert.deepEqual(r.writes,[{table:"bid_items",row:{bid_id:"fake",description:"Cleaning",quantity:2.5,unit_price:10.25}}])});
test("non-draft pricing remains locked",async()=>{const r=await run(sp,"savePricing",{isDraft:false});assert.deepEqual(r.writes,[])});
test("actual new draft rejects negative before insert",async()=>{const r=await run(sv,"save",{form:{...form,client_name:"Fake",title:"Draft",pricing_mode:"hourly",hours:"-2",hourly_rate:"10"}});assert.deepEqual(r.writes,[]);assert.equal(r.alerts.length,1)});
test("actual draft create retains exact fields for valid amount",async()=>{const r=await run(sv,"save");assert.equal(r.writes[0].row.hours,2);assert.equal(r.writes[0].row.hourly_rate,45);assert.equal(r.writes[0].row.status,"draft")});
test("actual list preview is unavailable for invalid amounts",()=>{assert.match(list,/const previewTotal = bidPricingPreview/);assert.match(list,/previewTotal === null \? "Enter valid measurements and rate to see pricing."/);assert.match(list,/previewTotal !== null && form.frequency/);});
