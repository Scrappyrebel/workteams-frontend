// Review-only private labor planning calculator. Not payroll, not a clock operation,
// and not an authorization boundary. The server adapter must verify membership,
// owner/explicit grants, company scope and a complete active roster before invoking.
const stableId=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=200;
export function toCents(value){
 if(value===null||value===undefined||value==='')return null;
 if(typeof value!=='string'&&typeof value!=='number')return undefined;
 if(typeof value==='number'&&!Number.isFinite(value))return undefined;
 const str=String(value);const match=/^(0|[1-9]\d{0,5})(?:\.(\d{1,2}))?$/.exec(str);
 if(!match)return undefined;
 const cents=Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'));
 return Number.isSafeInteger(cents)?cents:undefined;
}
const failure=reason=>({state:'unavailable',reason,totalCents:null,coveredCents:null,count:null,missing:null});
export function calculateHourlyLabor({companyId,scope,rows,completeRoster,selected}={}){
 // Scope is a server-side receipt, never client-supplied role claims.
 if(!stableId(companyId)||!scope||scope.companyId!==companyId||!stableId(scope.viewerId)||scope.authorized!==true||(scope.role!=='owner'&&scope.explicitFinanceGrant!==true))return failure('not_authorized');
 if(completeRoster!==true||!Array.isArray(rows)||!Array.isArray(selected))return failure('incomplete_roster');
 const roster=new Map(),picks=new Set();
 for(const row of rows){
  if(!row||row.companyId!==companyId||!stableId(row.employeeId)||roster.has(row.employeeId)||typeof row.active!=='boolean')return failure('invalid_roster');
  roster.set(row.employeeId,row);
 }
 let coveredCents=0,missing=0,invalid=0;
 for(const pick of selected){
  if(!pick||!stableId(pick.employeeId)||picks.has(pick.employeeId)||!roster.has(pick.employeeId)||roster.get(pick.employeeId).active!==true||!stableId(pick.hat))return failure('invalid_selection');
  picks.add(pick.employeeId);const row=roster.get(pick.employeeId);
  if(!row.rates||typeof row.rates!=='object'||Array.isArray(row.rates)||!Object.hasOwn(row.rates,pick.hat))return failure('invalid_rate_choice');
  const cents=toCents(row.rates[pick.hat]);
  if(cents===null){missing++;continue;}
  if(cents===undefined){invalid++;continue;}
  if(!Number.isSafeInteger(coveredCents+cents))return failure('overflow');coveredCents+=cents;
 }
 if(missing||invalid)return{state:'incomplete',totalCents:null,coveredCents,count:picks.size,missing,invalid};
 return{state:'verified',totalCents:coveredCents,coveredCents,count:picks.size,missing:0,invalid:0};
}
