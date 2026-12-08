import assert from "node:assert/strict";
import fs from "node:fs";
const src=fs.readFileSync("lib/documents/starters.js","utf8");
const {STARTER_FORMS:forms,starterFormByKey:find}=await import("data:text/javascript,"+encodeURIComponent(src));
assert.ok(forms.length>=23);
for(const f of forms){
 assert.equal(find(f.key),f);
 assert.ok(f.title&&f.description&&f.category&&f.fields.length);
 assert.equal(new Set(f.fields.map(x=>x.name)).size,f.fields.length);
 for(const x of f.fields)assert.ok(x.name&&x.type&&x.label);
}
assert.equal(find("missing"),null);
console.log(forms.length,"forms resolved with distinct fields");
