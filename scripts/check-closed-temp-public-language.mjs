import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEMP_AGENCY_OPEN } from "../lib/temp-agency-release.mjs";
import { PUBLIC_TEXT, publicBrochureHref, pickLang } from "../lib/public-i18n.mjs";
const read = p => readFileSync(p, "utf8");

test("actual closed layout returns the public notice before any child screen, with opening branch untouched", () => {
  const source = read("app/temp/layout.js");
  const start = source.indexOf("export default function TempPublicLayout");
  assert.ok(start >= 0);
  const body = source.slice(start)
    .replace("export default function", "function")
    .replace("<ClosedTempPublicNotice />", 'notice');
  const make = new Function("TEMP_AGENCY_OPEN","notice",body+"\nreturn TempPublicLayout;");
  const child = Object.freeze({kind:"original booking screen"});
  const notice = Object.freeze({kind:"closed public notice"});
  assert.equal(TEMP_AGENCY_OPEN,false);
  assert.equal(make(TEMP_AGENCY_OPEN,notice)({children:child}),notice);
  assert.equal(make(true,notice)({children:child}),child);
});

for (const lang of ["en","es"]) {
  test(`${lang}: staffing notice and return link stay in selected language without storage`, () => {
    for (const path of ["/temp","/preview"]) {
      const url = new URL(publicBrochureHref(lang,path),"https://workteams.example");
      assert.equal(url.pathname,path);
      assert.equal(pickLang({query:url.searchParams.get("lang"),saved:undefined,browserLangs:[lang==="en"?"es":"en"]}),lang);
    }
    const n=PUBLIC_TEXT[lang].tempNotice;
    assert.ok(n.tag && n.line1 && n.line2 && n.aria && PUBLIC_TEXT[lang].preview.browse);
    assert.doesNotMatch(n.line2,/December 15|15 de diciembre/);
    assert.match(n.line2,lang==="en"?/remains closed/:/sigue cerrado/);
  });
}
test("closed public notice carries accessible locale and does not mount forms, config or booking links", () => {
  const source=read("components/ClosedTempPublicNotice.js");
  assert.match(source,/<main lang=\{lang\}/);
  assert.match(source,/<LangSwitch \/>/);
  assert.match(source,/<PublicLangProvider page="temp"><ClosedNotice \/><\/PublicLangProvider>/);
  for (const field of ["aria","tag","line1","line2"]) assert.match(source,new RegExp("n\\."+field));
  assert.match(source,/publicBrochureHref\(lang, "\/preview"\)/);
  assert.doesNotMatch(source,/<form|<input|fetch\(|supabase\(|TempLandingClient|\/temp\/(book|apply)/);
  assert.equal((read("components/LandingContent.js").match(/publicBrochureHref\(lang, "\/temp"\)/g)||[]).length,2);
});
test("sign-in, signup, private, and external URLs are unchanged", () => {
  for(const lang of ["en","es"]) for(const href of ["/login","/signup","/temp/book","/temp/apply","/app","https://ridgefrontoffice.com"]) assert.equal(publicBrochureHref(lang,href),href);
});
