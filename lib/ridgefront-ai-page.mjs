// Classification for display only, never an authorization or provider payload.
const labels = Object.freeze({
  time:"Time Clock","my-schedule":"My Schedule",schedule:"Schedule",
  emergency:"Emergency Alerts",payroll:"My Hours / Payroll",locations:"Locations",
  team:"Team",inspections:"Inspections","shift-videos":"Shift Videos","comm-book":"Communication Book",
  messages:"Messages",walkthroughs:"Walkthroughs",bids:"Bids",contracts:"Contracts",
  "work-orders":"Work Orders",supplies:"Inventory",documents:"Documents & Forms",
  "client-portal":"Client Portal",profitability:"Profitability",invoices:"Invoices",
  "location-money":"Money by Location",training:"Training",connections:"Connections",
  notifications:"Notifications",settings:"Settings",sales:"App Sales",
  "tier-prices":"Tier Prices",plans:"Plans",temp:"Temp Staffing",
});
export function ridgefrontAiPage(pathname) {
  const parts = String(pathname||"").split(/[?#]/,1)[0].split("/");
  if (parts[1]!=="app"||!parts[2]) return "WorkTeams";
  const section=parts[3]||"";
  return !section ? "Dashboard" : Object.hasOwn(labels,section)?labels[section]:"WorkTeams";
}
export function showAiPreview({enabled,companyId,memberId,role,isProductOwner,pathname,showTempWarning}){
  return enabled===true && !!companyId && !!memberId && role==="owner" &&
    isProductOwner===true && !showTempWarning &&
    (pathname===`/app/${companyId}` || pathname.startsWith(`/app/${companyId}/`));
}
