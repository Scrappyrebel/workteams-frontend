import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validatedContractDraftFields } from "../lib/contract-draft-validation.mjs";
const form={client_name:"Synthetic",client_email:"fake@example.test",scope:"Clean",location_id:"l1",bid_id:"",start_date:"2027-01-01",end_date:"2027-02-01",visits_per_week:"2",price_per_visit:"42.50",extra_clean_price:"0",heavy_clean_price:"",yearly_increase_pct:"3.5"};
test("valid fields preserve exact numbers and optional blanks",()=>assert.deepEqual(validatedContractDraftFields(form),{startDate:"2027-01-01",endDate:"2027-02-01",visitsPerWeek:2,pricePerVisit:42.5,yearlyIncreasePct:3.5,extraCleanPrice:0,heavyCleanPrice:null}));
test("whole decimal representation is accepted",()=>assert.equal(validatedContractDraftFields({...form,visits_per_week:"2.0"}).visitsPerWeek,2));
test("blank draft defaults remain unchanged",()=>assert.deepEqual(validatedContractDraftFields({}),{startDate:"",endDate:null,visitsPerWeek:null,pricePerVisit:null,yearlyIncreasePct:3,extraCleanPrice:null,heavyCleanPrice:null}));
for(const visits_per_week of ["0.5","0.23","0","8","-1","2.5","2visits","1e0","Infinity"])test("visits rejected without rounding "+visits_per_week,()=>assert.throws(()=>validatedContractDraftFields({...form,visits_per_week})));
for(const value of ["-1","1money","1e3","NaN","Infinity","1.005","9007199254740991"])test("invalid dollars "+value,()=>assert.throws(()=>validatedContractDraftFields({...form,price_per_visit:value})));
for(const key of ["extra_clean_price","heavy_clean_price","yearly_increase_pct"])test("malformed optional "+key,()=>assert.throws(()=>validatedContractDraftFields({...form,[key]:"3oops"})));
for(const date of ["2027-02-30","2027-13-01","2027-1-1","2026-12-31"])test("invalid or reversed end date "+date,()=>assert.throws(()=>validatedContractDraftFields({...form,end_date:date})));
test("actual leap date",()=>assert.equal(validatedContractDraftFields({...form,start_date:"2028-02-29",end_date:"2028-02-29"}).startDate,"2028-02-29"));
const page=fs.readFileSync("app/app/[companyId]/contracts/page.js","utf8");
const body=page.slice(page.indexOf("  function formToContract()"),page.indexOf("  function signingLink("));
function controller(values={},options={}){
 const writes=[],alerts=[],busy=[],preview=[],forms=[],running={current:false};
 let loads=0,terms=[];
 const ctx={form:{...form,...values},company:{id:"c1",name:"Fake Company"},locations:[{id:"l1",name:"Fake site"}],bidBlocked:{current:false},saveRunning:running,validatedContractDraftFields,
  buildContractText:c=>{terms.push(c);return "Fake terms"},makeToken:()=>"fake",supabase:()=>({from:table=>({insert(row){assert.equal(table,"contracts");writes.push(row);return {select:()=>({single:async()=>{if(options.delay)await options.delay;if(options.throws)throw Error("network");return options.result??{data:{id:"draft",company_id:"c1",status:"draft"},error:null}}})}}})}),
  setBusy:v=>busy.push(v),setForm:v=>forms.push(v),setBidChoice:()=>{},setBidRead:()=>{},setShowForm:()=>{},setPreview:v=>preview.push(v),load:()=>{loads++},alert:v=>alerts.push(v),emptyForm:{},...options.ctx};
 const f=new Function(...Object.keys(ctx),body+"\nreturn {saveContract,previewContract};")(...Object.values(ctx));return {...f,writes,alerts,busy,preview,forms,running,terms,get loads(){return loads}};
}
const evt={preventDefault(){}};
test("actual fractional bid draft save and preview both refuse",async()=>{const h=controller({visits_per_week:"0.5"});h.previewContract();await h.saveContract(evt);assert.equal(h.writes.length,0);assert.equal(h.terms.length,0);assert.equal(h.alerts.length,2);assert.equal(h.forms.length,0)});
test("actual invalid pricing cannot insert or preview",async()=>{const h=controller({price_per_visit:"12oops"});h.previewContract();await h.saveContract(evt);assert.equal(h.writes.length,0);assert.equal(h.terms.length,0);assert.deepEqual(h.preview,[null,null])});
test("actual valid preview/save use same exact numeric fields",async()=>{const h=controller();h.previewContract();await h.saveContract(evt);assert.equal(h.writes.length,1);assert.equal(h.writes[0].price_per_visit,42.5);assert.equal(h.writes[0].visits_per_week,2);assert.equal(h.writes[0].extra_clean_price,0);assert.equal(h.writes[0].status,"draft");assert.deepEqual(h.terms[0],h.terms[1]);assert.equal(h.loads,1);assert.equal(h.forms.length,1);assert.deepEqual(h.busy,[true,false])});
for(const result of [{data:null,error:null},{data:{id:"draft",company_id:"other",status:"draft"},error:null},{data:{id:"draft",company_id:"c1",status:"signed"},error:null},{data:null,error:{message:"failed"}}])test("ambiguous or failed save preserves form "+JSON.stringify(result),async()=>{const h=controller({}, {result});await h.saveContract(evt);assert.equal(h.writes.length,1);assert.equal(h.forms.length,0);assert.equal(h.loads,0);assert.match(h.alerts[0],/Check the contract list before retrying/);assert.deepEqual(h.busy,[true,false]);assert.equal(h.running.current,false)});
test("thrown save preserves form and clears busy",async()=>{const h=controller({}, {throws:true});await h.saveContract(evt);assert.equal(h.forms.length,0);assert.deepEqual(h.busy,[true,false]);assert.equal(h.running.current,false)});
test("in-flight duplicate submit does not insert twice",async()=>{let release;const h=controller({}, {delay:new Promise(r=>release=r)});const first=h.saveContract(evt);await h.saveContract(evt);assert.equal(h.writes.length,1);release();await first;assert.equal(h.forms.length,1)});
test("source guards preview and controls use same validated fields",()=>{assert.match(page,/\.\.\.validatedContractDraftFields\(form\)/);assert.match(page,/onClick=\{previewContract\}/);assert.match(page,/step="1" value=\{form.visits_per_week\}/);assert.match(page,/Do not round biweekly or monthly/);assert.match(page,/data.company_id !== company.id \|\| data.status !== "draft"/)});
