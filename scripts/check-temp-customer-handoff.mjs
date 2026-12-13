import assert from 'node:assert/strict';
import { buildCustomerHandoff, staffingCoveragePreview } from '../lib/temp-customer-handoff.mjs';
const order = {reference:'T-1',clientName:'Example',siteAddress:'Example site',reportTo:'Site lead',duties:'Approved duties',billingTerms:'Agreed rate',agencyContact:'Agency desk',workerCount:2,shiftDate:'2027-01-02',startTime:'08:00',endTime:'16:00',timeZone:'America/Chicago',accessInfo:'Main desk',safetyInstructions:'Site orientation'};
const worker = {orderReference:'T-1',workerId:'private-id',status:'accepted',customerDisplayName:'Approved Name',payRate:12345,screening:'PRIVATE'};
let result = buildCustomerHandoff(order,[worker,{...worker},{...worker,workerId:'pending',status:'offered'},{...worker,workerId:'other',orderReference:'T-2'}]);
assert.equal(result.ready,true); assert.equal(result.confirmed,1); assert.equal(result.unfilled,1); assert.equal(result.kind,'coverage_confirmation');
for (const secret of ['private-id','12345','PRIVATE']) assert.ok(!result.text.includes(secret));
result = buildCustomerHandoff(order,[]); assert.equal(result.kind,'request_acknowledgment'); assert.match(result.text,/not guaranteed/);
for (const invalid of [{...order,reportTo:''},{...order,workerCount:0},{...order,status:'cancelled'}]) assert.equal(buildCustomerHandoff(invalid,[worker]).text,null);
assert.equal(buildCustomerHandoff(order,[{...worker,customerDisplayName:''}]).ready,false);
assert.equal(buildCustomerHandoff({...order,workerCount:1},[worker,{...worker,workerId:'second'}]).ready,false);
console.log('Customer handoff formatter checks passed');

const row = {id:'T-1',company_id:'C-1',cleaners_needed:2,status:'assigned'};
const a = {job_request_id:'T-1',member_id:'M-1',status:'accepted'};
assert.deepEqual(staffingCoveragePreview(row,[a,a,{...a,member_id:'M-2',status:'offered'},{...a,job_request_id:'T-2'}],'C-1'),{requested:2,accepted:1,unfilled:1});
assert.equal(staffingCoveragePreview(row,[a],'C-2'),null);
assert.equal(staffingCoveragePreview(row,[a],'C-1',true),null);
assert.equal(staffingCoveragePreview(row,Array(500).fill(a),'C-1'),null);
assert.equal(staffingCoveragePreview({...row,cleaners_needed:0},[],'C-1'),null);
assert.equal(staffingCoveragePreview({...row,cleaners_needed:1},[a,{...a,member_id:'M-2'}],'C-1'),null);
for(const status of ['cancelled','completed']) assert.equal(staffingCoveragePreview({...row,status},[a],'C-1'),null);
assert.equal(staffingCoveragePreview({...row,engagement_type:'direct_hire'},[a],'C-1'),null);
console.log('Coverage preview checks passed');

assert.equal(buildCustomerHandoff({...order,status:'completed'},[worker]).ready,false);
assert.equal(buildCustomerHandoff(order,[worker,{...worker,customerDisplayName:'Conflicting Name'}]).ready,false);
console.log('Closed order and conflicting identity checks passed');

for (const status of ['no_show','cancelled','declined','expired']) {
  assert.equal(buildCustomerHandoff(order,[worker,{...worker,status}]).ready,false);
  assert.equal(buildCustomerHandoff(order,[{...worker,status},worker]).text,null);
  assert.equal(buildCustomerHandoff(order,[{...worker,status}]).confirmed,0);
}
assert.equal(buildCustomerHandoff(order,[{...worker,status:'no_show'},{...worker,workerId:'replacement',customerDisplayName:'Replacement'}]).confirmed,1);
console.log('Replacement and conflicting status checks passed');

assert.equal(staffingCoveragePreview(row,[{...a,member_id:''}],'C-1'),null);
for (const status of ['no_show','cancelled','declined','expired']) {
  assert.equal(staffingCoveragePreview(row,[a,{...a,status}],'C-1'),null);
  assert.deepEqual(staffingCoveragePreview(row,[{...a,status},{...a,member_id:'replacement'}],'C-1'),{requested:2,accepted:1,unfilled:1});
}
console.log('Staffing board conflicting coverage checks passed');
