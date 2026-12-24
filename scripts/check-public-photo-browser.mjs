// A real browser smoke test of the PUBLIC, held preview only. Runs solely
// on the existing GitHub Actions Ubuntu runner (Chrome already provisioned).
// It never contacts Supabase, Stripe, notification services or a real site.
import assert from "node:assert/strict";
import {spawn, spawnSync, execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {mkdtempSync, readFileSync, rmSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:net";
import {createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";

if(process.env.GITHUB_ACTIONS!=="true"){
 console.log("WorkTeams responsive browser check NOT RUN (requires existing GitHub Actions runner).");
 process.exit(0);
}
if(typeof WebSocket!=="function"){
 if(process.env.WT_BROWSER_WEBSOCKET_CHILD==="1")throw Error("Runner does not support a local WebSocket client");
 const child=spawnSync(process.execPath,["--experimental-websocket",fileURLToPath(import.meta.url)],{stdio:"inherit",env:{...process.env,WT_BROWSER_WEBSOCKET_CHILD:"1"}});
 process.exit(child.status??1);
}
const temp=mkdtempSync(join(tmpdir(),"wt-public-browser-"));
const isolatedEnv={
 PATH:process.env.PATH,HOME:temp,TMPDIR:temp,LANG:"C.UTF-8",
 NEXT_TELEMETRY_DISABLED:"1",NODE_ENV:"production",
 NEXT_PUBLIC_SUPABASE_URL:"",NEXT_PUBLIC_SUPABASE_ANON_KEY:"",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"",
};
let server,chrome,ws;
function spawnOwned(executable, args, env){
 const child=spawn(executable,args,{env,detached:true,stdio:["ignore","pipe","pipe"]});
 let logs="";
 for(const s of [child.stdout,child.stderr])s.on("data",d=>{logs=(logs+d.toString()).slice(-5000)});
 child.on("error",e=>{logs+=(String(e))});
 return {child,logs:()=>logs};
}
function stop(owned){if(!owned?.child?.pid)return;try{process.kill(-owned.child.pid,"SIGTERM")}catch{}}
async function until(fn,ms,label){
 const end=Date.now()+ms;let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await sleep(200)}
 throw Error(label+" timed out"+(last?": "+last.message:""));
}
const reserve=createServer();await new Promise((resolve,reject)=>{reserve.once("error",reject);reserve.listen(0,"127.0.0.1",resolve)});
const port=reserve.address().port;await new Promise(r=>reserve.close(r));
const origin="http://127.0.0.1:"+port;
// Route the public price read to a fake, same-origin failure fixture; no real provider.
isolatedEnv.NEXT_PUBLIC_SUPABASE_URL=origin;
isolatedEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY="sb_publishable_ci_build_placeholder";
isolatedEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_ci_build_placeholder";
try{
 // No provider credentials from the parent's build environment are inherited.
 server=spawnOwned(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],isolatedEnv);
 await until(async()=>{const r=await fetch(origin+"/preview?lang=en",{signal:AbortSignal.timeout(3000)});if(!r.ok)return false;return (await r.text()).includes("wt2-m-hero-photo")},120000,"isolated production Next public route");
 let executable;
 for(const name of ["google-chrome","google-chrome-stable","chromium"]){
  try{const x=execFileSync("which",[name],{encoding:"utf8"}).trim();if(x){executable=x;break}}catch{}
 }
 assert.ok(executable,"GitHub runner must provide Chrome; browser verification cannot be skipped");
 chrome=spawnOwned(executable,["--headless=new","--disable-gpu","--disable-background-networking","--disable-sync","--no-first-run","--no-default-browser-check","--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+temp+"/chrome","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost","about:blank"],isolatedEnv);
 const [debugPort,debugPath]=await until(()=>{const file=join(temp,"chrome","DevToolsActivePort");return existsSync(file)?readFileSync(file,"utf8").trim().split("\n"):false},30000,"Chrome local endpoint");
 ws=new WebSocket("ws://127.0.0.1:"+debugPort+debugPath);
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("local CDP open timeout")),10000);ws.addEventListener("open",()=>{clearTimeout(timer);resolve()},{once:true});ws.addEventListener("error",()=>{clearTimeout(timer);reject(Error("local CDP failed"))},{once:true})});
 let sequence=0;const pending=new Map();
 function send(method,params={},sessionId){
  return new Promise((resolve,reject)=>{
   const id=++sequence;const timeout=setTimeout(()=>{pending.delete(id);reject(Error(method+" timed out"))},30000);
   pending.set(id,{resolve,reject,timeout});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
  });
 }
 const blocked=[];const errors=[];let fakePriceRequests=0;let session;
 ws.addEventListener("message",event=>{
  const msg=JSON.parse(String(event.data));
  if(msg.id){const p=pending.get(msg.id);if(p){clearTimeout(p.timeout);pending.delete(msg.id);msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result)}return}
  if(msg.method==="Runtime.exceptionThrown")errors.push(msg.params?.exceptionDetails?.exception?.description?.slice(0,200)??msg.params?.exceptionDetails?.text);
  if(msg.method==="Fetch.requestPaused"){
   const req=msg.params;let okay=false;
   try{const u=new URL(req.request.url);okay=u.origin===origin||u.protocol==="data:"||u.protocol==="blob:";
    if(u.origin===origin&&u.pathname==="/rest/v1/product_tiers"&&req.request.method==="GET"){
     fakePriceRequests++;send("Fetch.fulfillRequest",{requestId:req.requestId,responseCode:503,responseHeaders:[{name:"content-type",value:"application/json"}],body:Buffer.from(JSON.stringify({message:"isolated price fixture unavailable"})).toString("base64")},msg.sessionId).catch(()=>{});return;
    }
   }catch{}
   if(!okay)blocked.push(new URL(req.request.url).origin);
   send(okay?"Fetch.continueRequest":"Fetch.failRequest",okay?{requestId:req.requestId}:{requestId:req.requestId,errorReason:"BlockedByClient"},msg.sessionId).catch(()=>{});
  }
 });
 const target=await send("Target.createTarget",{url:"about:blank"});
 session=(await send("Target.attachToTarget",{targetId:target.targetId,flatten:true})).sessionId;
 const cdp=(method,params)=>send(method,params,session);
 await cdp("Page.enable",{});await cdp("Runtime.enable",{});await cdp("Network.enable",{});
 await cdp("Network.setBypassServiceWorker",{bypass:true});
 await cdp("Fetch.enable",{patterns:[{urlPattern:"*",requestStage:"Request"}]});
 const ev=async expression=>{const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error("Browser assertion script failed: "+(r.exceptionDetails.text||""));return r.result.value};
 const result=[];
 const selector='.wt2-m-site img[src^="/images/landing/"]';
 for(const width of [390,1280]){
  await cdp("Emulation.setDeviceMetricsOverride",{width,height:844,deviceScaleFactor:1,mobile:width===390,screenWidth:width,screenHeight:844});
  for(const lang of ["en","es"]){
   const route="/preview";
   const banner=lang==="en"?"Coming soon — WorkTeams isn't open for new subscriptions yet.":"Muy pronto — WorkTeams aún no está abierto para nuevas suscripciones.";
   const held=lang==="en"?"Preview only · Not available to purchase":"Solo vista previa · No disponible para comprar";
   const unavailable=lang==="en"?"Current price unavailable":"Precio vigente no disponible";
   await cdp("Page.navigate",{url:origin+route+"?lang="+lang});
   await until(()=>ev("location.pathname==='/preview'&&location.search==="+JSON.stringify("?lang="+lang)+"&&document.readyState==='complete'&&document.documentElement.lang==="+JSON.stringify(lang)+"&&document.body.innerText.includes("+JSON.stringify(banner)+")&&document.querySelectorAll("+JSON.stringify(selector)+").length===14"),55000,"WorkTeams "+lang+" at "+width);
   await ev("document.querySelector(\x27#pricing\x27)?.scrollIntoView();true");
   try { await until(()=>ev("[...document.querySelectorAll(\x27.wt2-m-tier-price\x27)].filter(e=>e.textContent.includes("+JSON.stringify(unavailable)+")).length===3"),25000,"explicit unavailable prices without provider"); }
   catch(e){console.log("PRICE STATE",JSON.stringify(await ev("[...document.querySelectorAll(\x27.wt2-m-tier-price\x27)].map(e=>e.textContent)")),"mock GETs",fakePriceRequests,"client exceptions",JSON.stringify(errors.slice(-5)));throw e;}
   for(let j=0;j<14;j++){
    await ev("document.querySelectorAll("+JSON.stringify(selector)+")["+j+"].scrollIntoView({block:'center',inline:'center'});true");
    await until(()=>ev("(()=>{const i=document.querySelectorAll("+JSON.stringify(selector)+")["+j+"];const r=i.getBoundingClientRect();return i.complete&&i.naturalWidth>0&&r.height>0&&r.width>0&&r.right>0&&r.left<innerWidth})()"),10000,"visible loaded WorkTeams photo "+j);
   }
   await ev("window.scrollTo(0,0);true");await sleep(300);
   const m=await ev("(()=>{const imgs=[...document.querySelectorAll("+JSON.stringify(selector)+")];const nav=[...document.querySelectorAll('.wt2-m-nav a,.wt2-m-nav button')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);let overlaps=0;for(let i=0;i<nav.length;i++)for(let j=i+1;j<nav.length;j++){if(Math.min(nav[i].right,nav[j].right)-Math.max(nav[i].left,nav[j].left)>1&&Math.min(nav[i].bottom,nav[j].bottom)-Math.max(nav[i].top,nav[j].top)>1)overlaps++}return {viewport:innerWidth,docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,count:imgs.length,loaded:imgs.filter(i=>i.complete&&i.naturalWidth>0).length,allSized:imgs.every(i=>{const r=i.getBoundingClientRect();return r.width>0&&r.height>0}),navOverlaps:overlaps,held:document.body.innerText.includes("+JSON.stringify(held)+"),hero:!!document.querySelector('.wt2-m-hero-photo'),unavailable:document.body.innerText.includes("+JSON.stringify(unavailable)+")}})()");
   console.log("WORKTEAMS PUBLIC BROWSER",JSON.stringify({route,lang,width,...m}));
   assert.equal(m.viewport,width);
   assert.ok(m.docWidth<=width+1&&m.bodyWidth<=width+1,"horizontal overflow: "+width+" "+lang);
   assert.equal(m.count,14);assert.equal(m.loaded,14);assert.ok(m.allSized);assert.equal(m.navOverlaps,0);
   assert.ok(m.held&&m.hero&&m.unavailable,"preview state or image missing");
   const shot=await cdp("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
   assert.ok(Buffer.from(shot.data,"base64").length>1024);
   result.push({route,lang,width,sha:createHash("sha256").update(Buffer.from(shot.data,"base64")).digest("hex")});
  }
 }
 await cdp("Page.navigate",{url:origin+"/signup?lang=es"});
 await until(()=>ev("location.pathname==='/signup'&&document.readyState==='complete'&&document.documentElement.lang==='es'&&document.body.innerText.includes('El registro estará disponible próximamente.')"),40000,"closed signup after Spanish hydration");
 assert.equal(await ev("document.querySelectorAll('form,input[type=password]').length"),0);
 assert.ok(await ev("!!document.querySelector('a[href=\"/login\"]')"));
 console.log("WORKTEAMS PUBLIC BROWSER PASSED 4 views, signup held in app UI, unavailable price honestly displayed. Screenshot hashes:",JSON.stringify(result));
 console.log("Isolated price fixture GETs:",fakePriceRequests,"external browser origin requests blocked:",new Set(blocked).size);
}catch(e){
 console.error("Isolated WorkTeams public browser check FAILED:",e.message);
 if(server)console.error("Local Next tail:",server.logs());
 if(chrome)console.error("Local Chrome tail:",chrome.logs());
 throw e;
}finally{try{ws?.close()}catch{}stop(chrome);stop(server);await sleep(800);try{rmSync(temp,{recursive:true,force:true})}catch{}}
