import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PUBLIC_TEXT } from "../lib/public-i18n.mjs";
const landing=readFileSync(new URL("../components/LandingContent.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../app/globals.css",import.meta.url),"utf8");
const scenes=[["crew","crew-vacuum",1400,788,true],["cart","cart",1200,800,false],["planning","planning",1400,788,true],["desk","desk",1200,800,false]];
const hashes=new Set();
for(const [name,asset,width,height,generated] of scenes){
  const file=new URL("../public/images/landing/illustration-"+asset+".webp",import.meta.url);
  const bytes=readFileSync(file);
  assert(bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP");
  assert(bytes.length>1000&&bytes.length<150000);
  hashes.add(createHash("sha256").update(bytes).digest("hex"));
  assert.equal(landing.split('scene="'+name+'"').length-1,1);
  assert.equal(landing.split("illustration-"+asset+".webp").length-1,1);
  assert(landing.includes(name+': { src: "/images/landing/illustration-'+asset+'.webp", width: '+width+', height: '+height+(generated?', generated: true':'')+' }'));
  assert(PUBLIC_TEXT.en.workScenes[name]&&PUBLIC_TEXT.es.workScenes[name]);
  assert.notEqual(PUBLIC_TEXT.en.workScenes[name],PUBLIC_TEXT.es.workScenes[name]);
}
assert.equal(hashes.size,scenes.length);
assert.equal((landing.match(/<WorkScene scene=/g)||[]).length,scenes.length);
assert.equal(PUBLIC_TEXT.en.workScenes.caption,"Illustrative scene");
assert.equal(PUBLIC_TEXT.es.workScenes.caption,"Escena ilustrativa");
assert.equal(PUBLIC_TEXT.en.workScenes.generatedCaption,"AI-generated illustrative scene");
assert.equal(PUBLIC_TEXT.es.workScenes.generatedCaption,"Escena ilustrativa generada por IA");
assert(landing.includes("alt={t.workScenes[scene]}"));
assert(landing.includes('{photo.generated ? t.workScenes.generatedCaption : t.workScenes.caption}'));
assert(landing.includes('width={photo.width} height={photo.height}'));
assert(landing.includes('loading={hero ? "eager" : "lazy"}'));
assert(landing.indexOf('<WorkScene scene="crew" hero />')<landing.indexOf('className="wt2-m-lede"'));
assert(css.includes(".wt2-m-site .wt2-m-work-scene img"));
assert(css.includes("display: block; width: 100%; height: auto;"));
assert(landing.includes('href="/signup"'));
assert(landing.includes("t.nav.signupPreview"));
assert(landing.includes("pr.closed"));
assert(landing.includes("Temporary staffing remains closed."));
console.log("WorkTeams public illustration source, distinct assets, bilingual labels, layout and preview locks passed.");

// Public video preview: verify local-only media, language selection, no autoplay, and exact approved assets.
import { createHash as previewHash } from "node:crypto";
import assertPreview from "node:assert/strict";
const previewSource=readFileSync("components/LandingContent.js","utf8");
const player=previewSource.slice(previewSource.indexOf("function ProductPreview("),previewSource.indexOf("function ProductPreview(")+3200);
assertPreview.ok(player.includes('lang === "es" ? "es" : "en"'));
assertPreview.ok(player.includes('controls playsInline preload="none"'));
assertPreview.ok(player.includes('key={previewLang}'));
assertPreview.ok(player.includes('kind="captions"'));
assertPreview.ok(player.includes('Enrollment coming soon.'));
assertPreview.ok(!/autoplay|autoPlay|https?:\/\//i.test(player.slice(0,player.indexOf("</section>"))));
assertPreview.ok(previewSource.includes("<ProductPreview />".replaceAll('\\"','"')));
const approvedMedia={
  "workteams-poster-en.jpg": "aa6dfb35485b24fd1bfd4dc50868c2737046e3070585b262f39c290cfe803bd6",
  "workteams-en.vtt": "f5c34b3072a3f7f9c47d82696ecdc9b39698c8571342df6980e190811ba14b70",
  "workteams-poster-es.jpg": "955db168e4831c9f6fa66465b4846c99226ba5e58537c6e1b6d47a33f4e7082b",
  "workteams-es.vtt": "617bdb3eceb9c72ac9f74e994843aeef938f5cc428712e0cbda8e1b7e527d734",
  "workteams-preview-en.mp4": "febe3c36f8c79da00ebdfc07925515da27e56dc82ef386c700415367add3b356",
  "workteams-transcript-en.txt": "4ea0d05a374253e603395be9f6ae9d2cdd961896524d30d1795bc1ab093df84f",
  "workteams-transcript-es.txt": "ee00d40eedf4e51260e9bfedaa8b3e8324d538551cc2e54f67952be53203f94c",
  "workteams-preview-es.mp4": "822d8e835610972feae1eeeeb62971458a3c9ba59c189cc211c47c9b59cf631d"
};
for(const [asset,expected] of Object.entries(approvedMedia)){const data=readFileSync("public/previews/"+asset);assertPreview.equal(previewHash("sha256").update(data).digest("hex"),expected,asset);if(asset.endsWith(".mp4"))assertPreview.equal(data.toString("ascii",4,8),"ftyp");}
console.log("Public preview controls, language, local exact media verified.");

// The Spanish preview must not turn the planned offer into a live sale.
for (const file of ["workteams-es.vtt", "workteams-transcript-es.txt"]) {
  const text = readFileSync("public/previews/" + file, "utf8");
  assertPreview.ok(text.includes("Oferta prevista, aún no disponible: 10 % de descuento en cada complemento."));
  assertPreview.ok(text.includes("Añade Accounting u Office, o ambos, a una app principal a precio regular."));
}
const spanishCaptions = readFileSync("public/previews/workteams-es.vtt", "utf8");
assertPreview.ok(spanishCaptions.includes("00:00:35.220 --> 00:00:39.400"));
assertPreview.ok(spanishCaptions.includes("00:00:39.400 --> 00:00:43.740"));
