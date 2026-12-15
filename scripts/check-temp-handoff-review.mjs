import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {readHandoffSnapshot,reviewHandoff,snapshotKey} from '../lib/temp-handoff-review.mjs';
import {STAFFING_TRAINING,gradeStaffingTraining} from '../lib/temp-staffing-training.mjs';

import {C,O,now,fixture,input} from './fixtures/temp-handoff-review.mjs';
const assignment=fixture().assignments[0];
const review=(s=fixture(),f=input)=>reviewHandoff(s,C,f,now);

test('partial, overnight, approved named coverage; no pay or screening details',()=>{
  const r=review();assert.equal(r.ready,true,r.blockers.join('; '));assert.equal(r.confirmed,1);assert.equal(r.unfilled,1);
  assert.match(r.text,/2027-01-06/);assert.match(r.text,/America\/Chicago/);assert.match(r.text,/Approved Name/);assert.match(r.text,/NOT SENT/);
  for(const privateText of ['12345','PRIVATE_TEST','worker-a','negative','bg_check'])assert.ok(!r.text.includes(privateText));
});
test('missing, declined and no-show worker cannot count; replacement must be accepted',()=>{
  for(const status of ['offered','declined','no_show']){
    const s=fixture();s.assignments[0].status=status;
    const r=review(s);assert.equal(r.ready,true,r.blockers.join('; '));assert.equal(r.confirmed,0);assert.equal(r.kind,'request_acknowledgment');assert.doesNotMatch(r.text,/Approved Name/);
  }
  const s=fixture();s.assignments.push({...assignment,id:'other',status:'no_show'});assert.equal(review(s).text,null);
});
test('full coverage, overstaffing and a verified replacement',()=>{
  const s=fixture();
  const second=(id,name)=>{
    s.assignments.push({...assignment,id:'assignment-'+id,member_id:id});
    s.roster.push({...s.roster[0],id,display_name:name});
    s.applications.push({...s.applications[0],id:'app-'+id,member_id:id});
    s.tests.push(...s.tests.filter(t=>t.member_id==='worker-a').map(t=>({...t,id:t.id+'-'+id,member_id:id})));
  };
  second('worker-b','Second Approved');
  const names={...input.approvedNames,'worker-b':'Second Approved'};
  let result=review(s,{...input,approvedNames:names});
  assert.equal(result.ready,true,result.blockers.join('; '));assert.equal(result.confirmed,2);assert.equal(result.unfilled,0);
  second('worker-c','Replacement Approved');
  const all={...names,'worker-c':'Replacement Approved'};
  assert.equal(review(s,{...input,approvedNames:all}).text,null);
  s.assignments[0].status='no_show';
  result=review(s,{...input,approvedNames:all,revision:true,supersedes:'first-confirmation'});
  assert.equal(result.ready,true,result.blockers.join('; '));assert.equal(result.confirmed,2);assert.match(result.text,/Replacement Approved/);assert.doesNotMatch(result.text,/Confirmed workers: Approved Name/);
  assert.doesNotMatch(result.text,/: Approved Name,|, Approved Name/);
});
test('scope mismatch, missing worker, incomplete clearance, expired test, and unapproved name fail closed',()=>{
  const mutations=[
    s=>s.profile.company_id='company-b',
    s=>s.agreement.client_profile_id='other',
    s=>s.rate.company_id='company-b',
    s=>s.roster[0].company_id='company-b',
    s=>s.assignments[0].job_request_id='other-order',
    s=>s.roster=[],
    s=>s.applications[0].drug_test_status='pending',
    s=>s.applications[0].separated_at='2026-12-01',
    s=>s.tests[0].expires_at='2027-01-05', // expires before overnight shift ends
    s=>s.tests=[],
    s=>s.profile.do_not_return=['worker-a'],
    s=>s.roster[0].display_name='Changed Name',
    s=>s.profile.ppe_required='',
    s=>s.rate.headcount=3,
    s=>s.rate.bill_rate=99,
    s=>s.agreement.status='void',
    s=>s.order.status='cancelled',
    s=>s.order.status='completed',
    s=>s.order.recurring_days=['Mon'],
    s=>s.order.job_date='2026-01-01',
    s=>s.order.customer_email='other@example.invalid',
    s=>s.order.cleaners_needed=0
  ];
  for(const mutate of mutations){const s=fixture();mutate(s);assert.equal(review(s).text,null,String(mutate));}
  for(const f of [{...input,timeZone:'Unknown/Zone'},{...input,approvedNames:{}},{...input,detailsVerified:false},{...input,agencyContact:''},{...input,breaks:''},{...input,revision:true}])assert.equal(review(fixture(),f).text,null);
});
test('revised draft identifies earlier reference; changed records invalidate the snapshot',()=>{
  const s=fixture(),r=review(s,{...input,revision:true,supersedes:'earlier-review-1'});assert.match(r.text,/supersedes reference: earlier-review-1/);
  const changed=fixture();changed.assignments[0].status='no_show';assert.notEqual(snapshotKey(s),snapshotKey(changed));
});
test('direct hire draft uses placement fee, not hourly coverage or completed employment',()=>{
  const s=fixture();s.order.engagement_type='direct_hire';s.rate=null;
  const r=review(s,{...input,placementDate:'2027-01-06'});assert.equal(r.ready,true,r.blockers.join('; '));assert.equal(r.kind,'placement_confirmation');
  assert.match(r.text,/\$500.00 placement fee/);assert.match(r.text,/Placement has not been marked completed/);assert.match(r.text,/Accepted candidates/);assert.doesNotMatch(r.text,/per worker|overtime/i);
  assert.equal(review(s).ready,false);
});
test('temp-to-hire remains hourly and separately labelled',()=>{
  const s=fixture();s.order.engagement_type='temp_to_hire';const r=review(s);assert.equal(r.ready,true);assert.match(r.text,/Temp-to-hire/);assert.match(r.text,/\$36.00\/hour per worker/);
});
test('synthetic scoped read queries and truncation handling (no DB, no writes)',async()=>{
  const s=fixture(),tables={temp_job_requests:[s.order],temp_assignments:s.assignments,temp_client_profiles:[s.profile],temp_client_agreements:[s.agreement],temp_rate_confirmations:[s.rate],company_members:s.roster,temp_applications:s.applications,temp_member_skills:s.skills,temp_test_records:s.tests};
  const seen=[];
  const mock=(bad)=>({from(table){
    const filters=[];let cols='';
    return {select(value,options){cols=value;assert.equal(options.count,'exact');return this;},eq(k,v){filters.push([k,v]);return this;},in(k,vs){filters.push([k,vs]);return this;},order(k){assert.equal(k,'id');return this;},limit(n){assert.equal(n,500);seen.push({table,filters,cols});
      const data=tables[table].filter(row=>filters.every(([k,v])=>Array.isArray(v)?v.includes(row[k]):row[k]===v));
      return Promise.resolve({data,count:bad===table?data.length+1:data.length});
    }};
  }});
  const snap=await readHandoffSnapshot(mock(),C,O);assert.equal(review(snap).ready,true);
  for(const q of seen)assert.ok(q.filters.some(([k,v])=>q.table==='temp_assignments'?k==='job_request_id'&&v===O:k==='company_id'&&v===C),q.table);
  assert.ok(seen.every(q=>!q.cols.includes('pay_rate')&&!q.cols.includes('privateNote')));
  await assert.rejects(()=>readHandoffSnapshot(mock('temp_assignments'),C,O),/complete assignments/);
  await assert.rejects(()=>readHandoffSnapshot(mock('temp_test_records'),C,O),/complete worker test records/);
  // Public orders have no persisted profile link; a unique exact scoped match
  // is allowed for draft review only. Ambiguity or mismatched email is a hold.
  tables.temp_job_requests[0].client_profile_id=null;
  const unlinked=await readHandoffSnapshot(mock(),C,O);
  assert.equal(review(unlinked).ready,true);
  assert.equal(unlinked.order.client_profile_id,null);
  tables.temp_client_profiles.push({...s.profile,id:'duplicate'});
  await assert.rejects(()=>readHandoffSnapshot(mock(),C,O),/Exactly one current matching client profile/);
  tables.temp_client_profiles.pop();
  tables.temp_job_requests[0].customer_email='unmatched@example.invalid';
  await assert.rejects(()=>readHandoffSnapshot(mock(),C,O),/Exactly one current matching client profile/);
});
test('training cannot be completed by opening; incomplete or wrong answers fail; both roles pass only all correct',()=>{
  for(const [role,course] of Object.entries(STAFFING_TRAINING)){
    assert.equal(gradeStaffingTraining(role,{}).passed,false);
    const answers=Object.fromEntries(course.questions.map(([id,,,correct])=>[id,correct]));
    assert.equal(gradeStaffingTraining(role,answers).passed,true);
    const [id,,,correct]=course.questions[0];answers[id]=(correct+1)%3;
    assert.equal(gradeStaffingTraining(role,answers).passed,false);
    delete answers[id];assert.equal(gradeStaffingTraining(role,answers).passed,false);
  }
});
test('private integration is below the closed gate; handoff is read-only and passing training persists through its scoped API',()=>{
  const page=readFileSync('app/app/[companyId]/temp/page.js','utf8');
  assert.match(page,/import \{ TEMP_AGENCY_OPEN \} from .*temp-agency-release\.mjs/);
  assert.match(readFileSync('lib/temp-agency-release.mjs','utf8'), /export const TEMP_AGENCY_OPEN = false;/);
  assert.match(page,/<CustomerHandoff /);assert.match(page,/role="manager"/);assert.match(page,/role="worker"/);
  const handoff=readFileSync('app/app/[companyId]/temp/CustomerHandoff.js','utf8');
  assert.doesNotMatch(handoff,/\.insert\(|\.update\(|\.delete\(|\.upsert\(|localStorage|method:\s*["']POST/);
  const training=readFileSync('app/app/[companyId]/temp/StaffingTraining.js','utf8');
  assert.match(training,/\/api\/temp\/training/); assert.match(training,/method:"POST"/);
});
