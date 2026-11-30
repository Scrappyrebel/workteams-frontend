import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
const read=p=>readFileSync(p,"utf8");
// PIN REVISION 2026-11-29: owner ruling — under construction removed from everything except Business HQ; the Temp Agency notice stays by the owner's separate word.
test("The commercial under-construction banner is removed from the WorkTeams storefront (owner ruling, 2026-11-29)",()=>{
 assert.ok(!existsSync("components/CommercialConstructionNotice.js"),"commercial notice component is deleted");
 for(const p of ["components/LandingContent.js","app/login/page.js","app/signup/page.js","app/app/[companyId]/plans/page.js"])
  assert.ok(!read(p).includes("CommercialConstructionNotice"),p);
});
test("Commercial banner removal does not touch the temp agency notice or existing shift operations",()=>{
 assert.ok(existsSync("components/TempAgencyConstructionNotice.js"),"temp notice component still exists");
 assert.ok(read("components/TempAgencyConstructionNotice.js").includes("UNDER CONSTRUCTION"),"temp notice still carries its under-construction tag");
 assert.ok(!read("app/app/[companyId]/layout.js").includes("CommercialConstructionNotice"));
 assert.ok(!read("app/temp/TempLandingClient.js").includes("CommercialConstructionNotice"));
 const pkg=JSON.parse(read("package.json"));assert.ok(pkg.scripts.prebuild.includes("check-commercial-construction-banner.mjs"));
});
