import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PUBLIC_TEXT} from "../lib/public-i18n.mjs";
const page=readFileSync("components/LandingContent.js","utf8");
const css=readFileSync("app/globals.css","utf8");
test("seven approved JPEGs are present and referred to",()=>{
 for(const f of ["crew-office-night","glass-wipe","glass-squeegee","window-pole","cafe-mop","crew-tools","team-pair"]){
  const path="/images/landing/"+f+".jpg";
  assert.ok(page.includes(path));const bytes=readFileSync("public"+path);assert.equal(bytes[0],255);assert.equal(bytes[1],216);assert.ok(bytes.length>10000);
 }
});
test("both languages retain closed signup and purchase labels and all alt texts",()=>{
 for(const lang of ["en","es"]){
  assert.equal(Object.keys(PUBLIC_TEXT[lang].images).length,7);
  for(const s of Object.values(PUBLIC_TEXT[lang].images))assert.ok(s.trim());
  assert.ok(PUBLIC_TEXT[lang].nav.signupPreview);
  assert.ok(PUBLIC_TEXT[lang].pricing.closed);
 }
 for(const s of ["getPublicTierPrices","pr.loadingPrice","pr.unavailablePrice","pr.closed","h.sample","homeHref={homeHref}"])assert.ok(page.includes(s),s);
 assert.ok(!page.includes("tier.examplePrice"));assert.ok(!page.includes("/signup?tier="));
});
test("held preview labels and photo CSS remain",()=>{
 for(const c of ["wt2-m-hero-photo","wt2-m-hero-collage","wt2-m-founder-photo","wt2-m-feat-photo","wt2-m-step-photo","wt2-m-staffing-photo","wt2-m-final-photo","wt2-m-tier-preview-status","wt2-m-sample-label"])assert.ok(css.includes("."+c));
});
