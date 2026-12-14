// Optional real-browser component acceptance. Requires Playwright and Chromium.
// It starts a separate localhost-only Next dev harness with copied components
// and synthetic in-memory read fixtures: no production URLs or credentials.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, cpSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fixture,C,O,input } from './fixtures/temp-handoff-review.mjs';
import { STAFFING_TRAINING } from '../lib/temp-staffing-training.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const root=process.cwd(),dir=mkdtempSync(path.join(tmpdir(),'wt-handoff-browser-'));
let server,browser,logs='';
const write=(file,content)=>{mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});writeFileSync(path.join(dir,file),content);};
const port=Number(process.env.WT_BROWSER_PORT || 4317);
try {
  symlinkSync(path.join(root,'node_modules'),path.join(dir,'node_modules'),'dir');
  write('package.json','{"name":"synthetic-handoff-browser","private":true,"dependencies":{"next":"16.4.6","react":"19.3.1","react-dom":"19.3.1"}}');
  for(const f of ['CustomerHandoff.js','StaffingTraining.js']){
    const rel='app/app/[companyId]/temp/'+f;
    mkdirSync(path.dirname(path.join(dir,rel)),{recursive:true});cpSync(path.join(root,rel),path.join(dir,rel));
  }
  mkdirSync(path.join(dir,'lib'));
  for(const f of ['temp-handoff-review.mjs','temp-customer-handoff.mjs','temp-client-readiness.mjs','temp-order-readiness.mjs','temp-dispatch-readiness.mjs','temp-tests.js','temp-staffing-training.mjs']){
    cpSync(path.join(root,'lib',f),path.join(dir,'lib',f));
  }
  const s=fixture();
  // Keep dates future-relative for repeatable browser testing.
  const later=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
  s.order.job_date=later;s.rate.job_date=later;
  s.tests.forEach(t=>t.expires_at=new Date(Date.now()+90*86400000).toISOString().slice(0,10));
  const tables={temp_job_requests:[s.order],temp_assignments:s.assignments,temp_client_profiles:[s.profile],temp_client_agreements:[s.agreement],temp_rate_confirmations:[s.rate],company_members:s.roster,temp_applications:s.applications,temp_member_skills:s.skills,temp_test_records:s.tests};
  write('lib/supabase.js',`
const tables=${JSON.stringify(tables)};
export function fakeChange(){tables.temp_assignments[0].status='no_show'}
export function fakeReset(){tables.temp_assignments[0].status='accepted'}
export function supabase(){return {from(table){const filters=[];return {
select(){return this},eq(k,v){filters.push([k,v]);return this},in(k,v){filters.push([k,v]);return this},order(){return this},
limit(){const data=tables[table].filter(row=>filters.every(([k,v])=>Array.isArray(v)?v.includes(row[k]):row[k]===v));return Promise.resolve({data:structuredClone(data),count:data.length})}
}}}}
`);
  write('app/layout.js','export default function Layout({children}){return <html><body style={{margin:0,padding:12,fontFamily:"system-ui"}}>{children}</body></html>}');
  write('app/page.js',`"use client";import CustomerHandoff from './app/[companyId]/temp/CustomerHandoff';import StaffingTraining from './app/[companyId]/temp/StaffingTraining';import {fakeChange,fakeReset} from '../lib/supabase';import {useState} from 'react';export default function Page(){const [role,setRole]=useState('manager');const [company,setCompany]=useState('${C}');return <main style={{maxWidth:980,margin:"auto"}}><h1>Synthetic test harness</h1><button onClick={fakeChange}>Simulate no-show</button><button onClick={fakeReset}>Reset fixture</button><button onClick={()=>setCompany('company-b')}>Switch company</button><button onClick={()=>setRole(role==='manager'?'worker':'manager')}>Switch training role</button>{role==='manager'&&<CustomerHandoff key={company} companyId={company} orderId="${O}"/>}<StaffingTraining key={company+role} role={role} companyId={company}/></main>}`);
  server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',dir,'--webpack','-H','127.0.0.1','-p',String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',d=>logs+=d);
  const url='http://127.0.0.1:'+port;
  let ready=false;
  for(let i=0;i<60;i++){try{const r=await fetch(url);if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
  assert.ok(ready,'Local harness started: '+logs.slice(-3000));
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    const context=await browser.newContext({viewport});
    // No external network request is allowed from the synthetic browser.
    await context.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
    const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    await page.getByText('Customer handoff — internal draft',{exact:true}).click();
    await page.getByRole('button',{name:'Load current records'}).click();
    await page.getByLabel('Verified worksite time zone').fill(input.timeZone);
    await page.getByLabel('Verified agency contact and escalation').fill(input.agencyContact);
    await page.getByLabel('Agreed breaks').fill(input.breaks);
    await page.getByLabel(/I verified this exact display name/).check();
    await page.getByLabel(/I verified the intended recipient/).check();
    await page.getByRole('button',{name:'Recheck records and prepare draft'}).click();
    await page.getByRole('heading',{name:'Internal preview — not sent'}).waitFor();
    const text=await page.locator('pre').innerText();assert.match(text,/Approved Name/);assert.match(text,/Unfilled: 1/);assert.doesNotMatch(text,/12345|PRIVATE_TEST/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'no horizontal page overflow');
    await page.getByRole('button',{name:'Simulate no-show'}).click();
    await page.getByRole('button',{name:'Recheck records and prepare draft'}).click();
    await page.getByText('Records changed. Review the new snapshot and verify details again.').waitFor();
    assert.equal(await page.locator('pre').count(),0);
    await page.getByRole('button',{name:'Reset fixture'}).click();
    for(const role of ['manager','worker']){
      if(role==='worker') await page.getByRole('button',{name:'Switch training role'}).click();
      const course=STAFFING_TRAINING[role];
      const submit=page.getByRole('button',{name:'Check answers'});
      assert.equal(await submit.isDisabled(),true);
      const questions=page.locator('fieldset').filter({has:page.locator('legend')});
      for(let i=0;i<course.questions.length;i++)await questions.nth(i).getByRole('radio').nth(course.questions[i][3]).check();
      await submit.click();
      await page.getByText(/Knowledge check passed in this session/).waitFor();
      await page.getByRole('button',{name:'Start again'}).click();
      assert.equal(await submit.isDisabled(),true);
    }
    await page.getByRole('button',{name:'Switch training role'}).click();
    await page.getByRole('button',{name:'Switch company'}).click();
    await page.getByText('Customer handoff — internal draft',{exact:true}).click();
    await page.getByRole('button',{name:'Load current records'}).click();
    await page.getByText(/Exactly one current order is required/).waitFor();
    assert.equal(await page.locator('pre').count(),0);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${viewport.width}x${viewport.height}: actual handoff and training components, stale replacement, scope mismatch, no horizontal overflow, no JS errors`);
    await context.close();
  }
}finally{
  await browser?.close();
  if(server){server.kill('SIGTERM');await new Promise(r=>{const timer=setTimeout(r,3000);server.once('exit',()=>{clearTimeout(timer);r()})});}
  rmSync(dir,{recursive:true,force:true});
}
