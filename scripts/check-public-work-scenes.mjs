import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_TEXT } from "../lib/public-i18n.mjs";
const landing=readFileSync(new URL("../components/LandingContent.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../app/globals.css",import.meta.url),"utf8");
const scenes=["mopping","desk","cart","quality"];
for(const name of scenes){
  const file=new URL("../public/images/landing/illustration-"+name+".webp",import.meta.url);
  const bytes=readFileSync(file);
  assert(bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP");
  assert(bytes.length>1000&&bytes.length<150000);
  assert.equal(landing.split('scene="'+name+'"').length-1,1);
  assert.equal(landing.split("illustration-"+name+".webp").length-1,1);
  assert(PUBLIC_TEXT.en.workScenes[name]&&PUBLIC_TEXT.es.workScenes[name]);
  assert.notEqual(PUBLIC_TEXT.en.workScenes[name],PUBLIC_TEXT.es.workScenes[name]);
}
assert.equal(PUBLIC_TEXT.en.workScenes.caption,"Illustrative scene");
assert.equal(PUBLIC_TEXT.es.workScenes.caption,"Escena ilustrativa");
assert(landing.includes("alt={t.workScenes[scene]}"));
assert(landing.includes('{t.workScenes.caption}'));
assert(landing.includes('loading={hero ? "eager" : "lazy"}'));
assert(css.includes(".wt2-m-site .wt2-m-work-scene img"));
assert(landing.includes('href="/signup"'));
assert(landing.includes("t.nav.signupPreview"));
assert(landing.includes("pr.closed"));
assert(landing.includes("Temporary staffing remains closed."));
console.log("WorkTeams public illustration source, assets, localization and preview locks passed.");
