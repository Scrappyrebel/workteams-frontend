import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const page=readFileSync("app/app/[companyId]/connections/page.js","utf8");
test("canonical independent companion links, no checkout or enrollment actions",()=>{
 for(const url of ["https://ridgefrontaccounting.com","https://ridgefrontoffice.com"])assert.ok(page.includes('href="'+url+'" target="_blank" rel="noopener noreferrer"'));
 assert.ok(page.includes("monthly or yearly"));assert.ok(page.includes("New enrollment is coming soon"));
 assert.ok(page.includes("does not connect your company")&&page.includes("verified Accounting connection"));
 assert.ok(!page.includes("Sign up on its own site"));assert.ok(!page.includes("ridgefront-accounting.pages.dev"));
 assert.ok(!page.includes("fetch(")&&!page.includes("checkout"));
});
test("existing payroll report and external provider honesty retained",()=>{
 for(const line of ['partner approval pending','WorkTeams doesn\'t run payroll','Open the Payroll report','no sign-in is saved','no hours or other data sync','ADP','Paychex'])assert.ok(page.includes(line),line);
});
test("no automatic deployment for this development branch",()=>{
 const v=JSON.parse(readFileSync("vercel.json","utf8"));
 assert.equal(v.git.deploymentEnabled["review/sammy-workteams-accounting-office-navigation-dec26"],false);
});
