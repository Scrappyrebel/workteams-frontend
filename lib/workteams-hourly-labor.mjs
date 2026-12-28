import {calculateHourlyLabor} from './hourly-labor.mjs';
const id=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=200;
const present=v=>v!==null&&v!==undefined&&v!=='';
const fail=()=>{throw Error('Private hourly labor planning data unavailable.');};
export function adaptWorkTeamsLabor(companyId,memberRows,payRows){
 if(!id(companyId)||!Array.isArray(memberRows)||!Array.isArray(payRows))fail();
 const members=new Map(),users=new Set(),pay=new Map();
 for(const m of memberRows){if(!m||m.company_id!==companyId||!id(m.id)||members.has(m.id)||!(m.user_id===null||id(m.user_id)))fail();members.set(m.id,m);if(m.user_id!==null){if(users.has(m.user_id))fail();users.add(m.user_id);}}
 for(const p of payRows){if(!p||p.company_id!==companyId||!members.has(p.member_id)||pay.has(p.member_id)||!['cleaner_hourly_rate','manager_hourly_rate','hourly_rate'].every(k=>Object.hasOwn(p,k)))fail();pay.set(p.member_id,p);}
 // Existing Team distinguishes active linked members from outstanding invites.
 // A removed membership isn't in this snapshot; never treat a pending invite as active.
 return [...members.values()].filter(m=>m.user_id!==null).map(m=>{const p=pay.get(m.id);return {companyId,employeeId:m.id,label:typeof m.display_name==='string'&&m.display_name.trim()?m.display_name:'Team member',active:true,rates:{cleaner:present(p?.cleaner_hourly_rate)?p.cleaner_hourly_rate:p?.hourly_rate??null,manager:present(p?.manager_hourly_rate)?p.manager_hourly_rate:p?.hourly_rate??null}};});
}
export async function readWorkTeamsLaborSnapshot(sb,companyId){
 if(!id(companyId))fail();
 async function owner(){const auth=await sb.auth.getUser();const u=auth.data?.user;if(auth.error||!id(u?.id))fail();const r=await sb.from('company_members').select('id,user_id,company_id,role').eq('company_id',companyId).eq('user_id',u.id).maybeSingle();const m=r.data;if(r.error||!m||m.role!=='owner'||m.company_id!==companyId||m.user_id!==u.id||!id(m.id))fail();return {viewerId:u.id,memberId:m.id};}
 async function complete(table,cols,key){let all=[],count=null;for(let off=0;off<50000;off+=500){const r=await sb.from(table).select(cols,{count:'exact'}).eq('company_id',companyId).order(key,{ascending:true}).range(off,off+499);if(r.error||!Array.isArray(r.data)||!Number.isSafeInteger(r.count)||r.count<0||r.count>50000||r.data.length!==Math.min(500,Math.max(0,r.count-off))||(count!==null&&count!==r.count))fail();count=r.count;all.push(...r.data);if(all.length===count)return all;}fail();}
 const before=await owner();
 const read=async()=>({members:await complete('company_members','id,company_id,user_id,display_name','id'),pay:await complete('member_pay','member_id,company_id,cleaner_hourly_rate,manager_hourly_rate,hourly_rate','member_id')});
 const first=await read();const rows=adaptWorkTeamsLabor(companyId,first.members,first.pay);const second=await read();const after=await owner();
 if(JSON.stringify(first)!==JSON.stringify(second)||before.viewerId!==after.viewerId||before.memberId!==after.memberId||!first.members.some(m=>m.id===after.memberId&&m.user_id===after.viewerId))fail();
 return {companyId,scope:{companyId,viewerId:after.viewerId,role:'owner',authorized:true},rows,completeRoster:true};
}
export function totalWorkTeamsLabor(snapshot,selected){return calculateHourlyLabor({...snapshot,selected});}
