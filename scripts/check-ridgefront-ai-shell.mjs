import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ridgefrontAiPage,showAiPreview } from "../lib/ridgefront-ai-page.mjs";
const valid={enabled:true,companyId:"company-A",memberId:"member-A",role:"owner",isProductOwner:true,pathname:"/app/company-A/schedule",showTempWarning:false};
assert.equal(showAiPreview(valid),true);
for(const change of [{enabled:false},{companyId:null},{memberId:null},{role:"manager"},{isProductOwner:false},{showTempWarning:true},{pathname:"/app/company-B/schedule"},{pathname:"/app/company-AB"},{pathname:"/login"}]){
  assert.equal(showAiPreview({...valid,...change}),false,JSON.stringify(change));
}
assert.equal(showAiPreview({...valid,pathname:"/app/company-A"}),true);
for(const [path,label] of [["/app/company-A","Dashboard"],["/app/company-A/time","Time Clock"],["/app/company-A/schedule/private-id?secret=x","Schedule"],["/app/company-A/documents/secret-id","Documents & Forms"],["/app/company-A/constructor","WorkTeams"],["/login","WorkTeams"]]){
 assert.equal(ridgefrontAiPage(path),label);
}
const shell=readFileSync(new URL("../components/AppShell.js",import.meta.url),"utf8");
const panel=readFileSync(new URL("../components/RidgefrontAiPanel.js",import.meta.url),"utf8");
assert.match(shell,/NEXT_PUBLIC_RIDGEFRONT_AI_PREVIEW==="true"/);
assert.ok(shell.includes('key={companyId+":"+member.id+":"+pathname}'));
assert.equal(shell.split("<RidgefrontAiPanel ").length-1,1);
assert.match(panel,/disabled[^>]*>Send · not connected/);
assert.match(panel,/value=\{draft\}/);
assert.doesNotMatch(panel,/fetch\(|localStorage|sessionStorage|createClient\(|position:\s*["'](?:fixed|absolute)/);
console.log("Ridgefront AI preview scope and page-label checks passed.");

assert.match(panel,/setOpen\(false\); setDraft\(""\);/);
assert.ok(shell.includes("showTempWarning:showTempWarning || isTempAgency"));
