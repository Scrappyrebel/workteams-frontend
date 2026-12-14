const C='company-a', O='order-a', P='profile-a', G='agreement-a';
const now=new Date('2026-12-13T20:00:00Z');
const duties=Object.fromEntries(['payroll','i9_everify','background_checks','drug_screens','generic_training','site_training','ppe','timekeeping','injury_reporting'].map(k=>[k,'shared']));
const order={id:O,company_id:C,client_profile_id:P,customer_name:'Synthetic Client',customer_email:'client@example.invalid',site_address:'1 Example Way',status:'assigned',engagement_type:'temp',staffing_type:'office',cleaners_needed:2,hours_requested:8,job_date:'2027-01-05',shift_start:'22:00:00',shift_end:'06:00:00',recurring_days:[],on_site_contact_name:'Site Lead',on_site_contact_phone:'555-0100',job_details:'Approved filing duties',bill_rate_confirmed:36,quoted_cents:50000};
const profile={id:P,company_id:C,business_name:order.customer_name,contact_first:'Site',email:order.customer_email,site_address:order.site_address,site_city:'Example',on_site_contact_name:order.on_site_contact_name,on_site_contact_phone:order.on_site_contact_phone,task_checklist:['Filing'],access_info:'Check in at desk',parking_info:'Visitor parking',hazards:'None reported',ppe_required:'None required',payment_terms:'Net 30',bg_check_required:true,drug_test_required:true,do_not_return:[]};
const agreement={id:G,company_id:C,client_profile_id:P,client_legal_name:'Synthetic Client LLC',client_contact_name:'Site Lead',client_contact_email:order.customer_email,client_billing_address:'1 Example Way',status:'signed',payment_terms:'Net 30',markup_percent:30,ot_bill_multiplier:1.5,min_hours_per_shift:4,duties,signed_at:'2026-12-01'};
const rate={id:'rate-a',company_id:C,job_request_id:O,client_profile_id:P,agreement_id:G,version:1,status:'issued',client_name:order.customer_name,client_email:order.customer_email,site_address:order.site_address,job_date:order.job_date,shift_start:order.shift_start,shift_end:order.shift_end,headcount:2,hours_requested:8,bill_rate:36,ot_bill_multiplier:1.5,min_hours_per_shift:4,payment_terms:'Net 30',issued_at:'2026-12-02'};
const assignment={id:'assignment-a',job_request_id:O,member_id:'worker-a',status:'accepted',pay_rate_cents:12345};
const member={id:'worker-a',company_id:C,display_name:'Approved Name',role:'employee'};
const app={id:'app-a',company_id:C,member_id:'worker-a',status:'approved',staffing_types:['office'],bg_check_consent:true,bg_check_status:'clear',drug_test_status:'negative',privateNote:'PRIVATE_TEST'};
const tests=['office-excel','office-word'].map((test_key,i)=>({id:'test-'+i,company_id:C,member_id:'worker-a',test_key,passed:true,created_at:'2026-12-01',expires_at:'2027-02-01'}));
const fixture=()=>structuredClone({order,profile,agreement,rate,assignments:[assignment],roster:[member],applications:[app],skills:[],tests});
const input={timeZone:'America/Chicago',agencyContact:'Agency desk 555-0101',breaks:'30-minute break',detailsVerified:true,approvedNames:{'worker-a':'Approved Name'}};

export {C,O,now,fixture,input};
