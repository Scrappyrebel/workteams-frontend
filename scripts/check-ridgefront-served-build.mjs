// Build receipt only: run local Next server, no real company records,
// no checkout, no authenticated requests. This is not native device acceptance.
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const {build}=JSON.parse(readFileSync("public/version.json","utf8"));
assert.equal(typeof build,"string");assert.equal(readFileSync(".next/BUILD_ID","utf8").trim(),build);
const r=createServer();await new Promise((resolve,reject)=>r.once("error",reject).listen(0,"127.0.0.1",resolve));const port=r.address().port;await new Promise(resolve=>r.close(resolve));
const base="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{env:{...process.env,NEXT_TELEMETRY_DISABLED:"1",NEXT_PUBLIC_SUPABASE_URL:"",NEXT_PUBLIC_SUPABASE_ANON_KEY:""},stdio:["ignore","pipe","pipe"]});let log="";
server.stdout.on("data",b=>log+=b.toString().slice(0,6000));server.stderr.on("data",b=>log+=b.toString().slice(0,6000));
const get=(path,opts={})=>fetch(base+path,{...opts,signal:AbortSignal.timeout(15000)});
try{
 let root;
 for(let i=0;i<100;i++){try{root=await get("/");if(root.ok)break}catch{}await new Promise(r=>setTimeout(r,200));}
 assert.ok(root?.ok,"Unable to serve local release test (no account session).");
 const html=await root.text();
 assert.ok(html.includes('data-ridgefront-build="'+build+'"'),"served page build marker missing/mismatched");
 const version=await get("/version.json?verify="+Date.now(),{cache:"no-store"});
 assert.equal(version.status,200);
 assert.equal((await version.json()).build,build);
 assert.match(version.headers.get("cache-control")||"",/no-store/i);
 const prefix="/_next/static/rf-build/"+build+"/_next/static/";
 const refs=[...new Set([...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map(x=>x[1]).filter(x=>x.startsWith("/_next/")))];
 assert.ok(refs.some(x=>/\.js(?:\?|$)/.test(x))&&refs.some(x=>/\.css(?:\?|$)/.test(x)),"expected framework JS + CSS");
 assert.ok(refs.every(x=>x.startsWith(prefix)),"one or more framework asset addresses lack this build stamp");
 let runtime=false;
 for(const asset of refs){
   const response=await get(asset);assert.equal(response.status,200,asset);
   const ct=response.headers.get("content-type")||"";
   assert.ok(/\.js(?:\?|$)/.test(asset)?/javascript/i.test(ct):/css/i.test(ct),asset+" has wrong content type");
   if(/\.js(?:\?|$)/.test(asset)){const src=await response.text();if(src.includes(prefix.slice(0,-"static/".length)))runtime=true;}
   else await response.arrayBuffer();
 }
 assert.ok(runtime,"served runtime must carry stamped dynamic import base");
 console.log("Ridgefront served release identity: "+build+"; "+refs.length+" stamped JS/CSS URLs + dynamic import base, uncached matching version JSON verified.");
}finally{if(server.exitCode===null){server.kill("SIGTERM");await new Promise(resolve=>{server.once("exit",resolve);setTimeout(()=>{server.kill("SIGKILL");resolve()},3000).unref()})}}
