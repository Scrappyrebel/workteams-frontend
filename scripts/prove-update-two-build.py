"""Isolated real Chromium production-build proof, no production identity/network.
Run: python scripts/prove-update-two-build.py STAGE_DIR ACTIVATION_DIR CHROMIUM
Both dirs must contain npm run build output with the fictional Supabase URL
https://wt-update-fixture.supabase.co. The proxy models version switch and
retained old stamped assets; does not assert Vercel skew/retention itself.
"""
import base64, contextlib, datetime, http.client, json, os, re, subprocess, sys, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

stage_dir, active_dir, executable = sys.argv[1:4]
ports = [4281,4282]
port = 4280
origin=f"http://127.0.0.1:{port}"
stage=json.loads((Path(stage_dir)/"generated/wt-build.json").read_text())
active=json.loads((Path(active_dir)/"generated/wt-build.json").read_text())
A,B=stage["build"],active["build"]
assert A!=B and stage["gitCommit"]==active["gitCommit"] and stage["deploymentId"]!=active["deploymentId"]
mode={"all":0,"version":0}
fixture="https://wt-update-fixture.supabase.co"
CO="00000000-0000-4000-8000-000000000011"
MEM="00000000-0000-4000-8000-000000000012"
USER="00000000-0000-4000-8000-000000000013"
ENTRY="00000000-0000-4000-8000-000000000014"
SITE="00000000-0000-4000-8000-000000000015"
SHIFT="00000000-0000-4000-8000-000000000016"
png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jh1sAAAAASUVORK5CYII=")
def iso(dt):return dt.astimezone(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")
now=datetime.datetime.now(datetime.timezone.utc)
row={"id":ENTRY,"company_id":CO,"member_id":MEM,"location_id":SITE,"shift_id":SHIFT,"clock_in":iso(now-datetime.timedelta(hours=1)),"clock_out":None,"punch_revision":0,"locations":{"name":"Fictional job"},"late_reason_required":True,"late_reason":None,"punch_channel":"mobile_app","clock_in_role":None,"upload_pending":False}
company={"id":CO,"name":"Fictional company","tier":"starter","subscription_status":"active","timezone":"America/Chicago","is_complimentary":False,"created_at":"2026-01-01T00:00:00Z","industry_key":"janitorial_cleaning","enable_shift_videos":False,"enable_comm_book":True,"require_walkthrough_video":False,"require_book_photo":True}
member={"id":MEM,"user_id":USER,"company_id":CO,"role":"employee","display_name":"Fictional worker"}
state={"photo":None,"out":None,"book":None,"proof":False,"close_body":None,"checker_reads":0}
def b64(x): return base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")
user={"id":USER,"aud":"authenticated","role":"authenticated","email":"fixture@example.invalid","app_metadata":{"provider":"email"},"user_metadata":{},"created_at":"2026-01-01T00:00:00Z"}
session={"access_token":b64({"alg":"HS256","typ":"JWT"})+"."+b64({"sub":USER,"aud":"authenticated","role":"authenticated","iat":int(time.time()),"exp":int(time.time())+3600})+".fixture","refresh_token":"fixture-refresh","expires_in":3600,"expires_at":int(time.time())+3600,"token_type":"bearer","user":user}

class Proxy(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self): self.forward()
 def do_HEAD(self): self.forward()
 def do_POST(self): self.forward()
 def forward(self):
  path=urllib.parse.urlsplit(self.path).path
  target=mode["version"] if path=="/version.json" else mode["all"]
  if path.startswith("/_wt/"+A+"/"): target=0
  if path.startswith("/_wt/"+B+"/"): target=1
  try:
   conn=http.client.HTTPConnection("127.0.0.1",ports[target],timeout=15)
   headers={k:v for k,v in self.headers.items() if k.lower() not in ("host","connection","accept-encoding")}
   headers["Host"]=f"127.0.0.1:{ports[target]}"
   length=int(self.headers.get("Content-Length","0")); body=self.rfile.read(length) if length else None
   conn.request(self.command,self.path,body=body,headers=headers)
   response=conn.getresponse(); data=response.read()
   self.send_response(response.status)
   for k,v in response.getheaders():
    if k.lower() not in ("connection","transfer-encoding","content-length","server","date"):self.send_header(k,v)
   self.send_header("Content-Length",str(len(data))); self.end_headers()
   if self.command!="HEAD":self.wfile.write(data)
   conn.close()
  except (BrokenPipeError,ConnectionResetError): pass
  except Exception as e:
   self.send_error(502,str(e))

def fulfill(route,data,status=200,headers=None):
 route.fulfill(status=status,content_type="application/json",headers={**{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS,HEAD"},**(headers or {})},body=json.dumps(data))
def setup(ctx,authenticated=False):
 if authenticated:
  ctx.add_init_script(script="localStorage.setItem('sb-wt-update-fixture-auth-token',"+json.dumps(json.dumps(session))+");")
 def handle(route):
  url=urllib.parse.urlsplit(route.request.url); path=url.path
  if route.request.url.startswith(origin):
   if path=="/api/time/hats":return fulfill(route,{"hats":[]})
   if path=="/api/time/clock-out":
    body=route.request.post_data_json
    assert body["entryId"]==ENTRY and body["lateReason"]=="Fictional traffic delay"
    state["close_body"]=body;row["clock_out"]=body["tappedAt"];row["late_reason"]=body["lateReason"];row["punch_revision"]=1;row["upload_pending"]=True
    state["out"]=route;return
   if path=="/api/time/clock-out/proof":state["proof"]=True;return fulfill(route,{"ok":True})
   if path=="/api/time/clock-out/complete":
    body=route.request.post_data_json
    if body.get("inspectOnly"):return fulfill(route,{"requireVideo":False,"requirePhoto":True,"verified":{"walkthrough":True,"book":state["proof"]}})
    assert state["proof"];row["upload_pending"]=False;return fulfill(route,{"ok":True})
   return route.continue_()
  if not route.request.url.startswith(fixture):return route.abort()
  query=urllib.parse.parse_qs(url.query);select=query.get("select",[""])[0]
  if route.request.method=="OPTIONS":return route.fulfill(status=200,headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS,HEAD"})
  if path=="/auth/v1/user":return fulfill(route,user)
  if path.startswith("/rest/v1/rpc/"):return fulfill(route,0)
  if path=="/rest/v1/company_members":
   if select=="id" and query.get("user_id"):
    state["checker_reads"]+=1; return fulfill(route,[{"id":MEM}])
   if "application/vnd.pgrst.object" in route.request.headers.get("accept",""):return fulfill(route,member)
   return fulfill(route,[member])
  if path=="/rest/v1/companies":return fulfill(route,company)
  if path=="/rest/v1/time_entries":
   if query.get("clock_out")==["is.null"] and row["clock_out"]:return fulfill(route,[])
   if select=="id":return fulfill(route,[{"id":ENTRY}] if row["clock_out"] is None else [])
   return fulfill(route,[dict(row)])
  if path=="/rest/v1/locations":return fulfill(route,[{"id":SITE,"name":"Fictional job","lat":None,"lng":None,"employee_clock_mode":"mobile_app","require_geofence":False,"require_walkthrough_video":False,"require_book_photo":True}])
  if path=="/rest/v1/shifts":return fulfill(route,[])
  if path=="/rest/v1/comm_book":
   if route.request.method=="POST":
    state["book"]={"id":"fixture-receipt","photo_url":route.request.post_data_json["photo_url"]};return fulfill(route,[],201)
   return fulfill(route,[state["book"]] if state["book"] else [])
  if path.startswith("/storage/v1/object/info/inspection-photos/"):return fulfill(route,{"size":len(png),"name":"fixture","id":"fixture"})
  if path.startswith("/storage/v1/object/inspection-photos/") and route.request.method=="POST":
   state["photo"]=route;return
  if route.request.method=="HEAD":return route.fulfill(status=200,headers={"Content-Range":"0-0/0"})
  return fulfill(route,[])
 ctx.route("**/*",handle)

def stamp(page):return page.locator("html").get_attribute("data-wt-build")
def foreground(page):page.bring_to_front();page.evaluate("window.dispatchEvent(new Event('focus'))")
def eventually(page,condition,ms=25000):
 start=time.monotonic()
 while time.monotonic()-start<ms/1000:
  if condition():return
  page.wait_for_timeout(200)
 raise AssertionError("condition never settled")
def expect_hold(page,reason,ms=4200):
 foreground(page);page.wait_for_timeout(ms);assert stamp(page)==A,reason
 print("hold proved:",reason,flush=True)

def start_server(name,dir,port,manifest):
 env={**os.environ,"NEXT_PUBLIC_SUPABASE_URL":fixture,"NEXT_PUBLIC_SUPABASE_ANON_KEY":"fixture-only","SUPABASE_SERVICE_ROLE_KEY":"fixture-only","STRIPE_SECRET_KEY":"sk_test_fixture_only","CRON_SECRET":"fixture-only","NEXT_TELEMETRY_DISABLED":"1","VERCEL_DEPLOYMENT_ID":manifest["deploymentId"],"VERCEL_GIT_COMMIT_SHA":manifest["gitCommit"]}
 return subprocess.Popen(["npm","run","start","--","--hostname","127.0.0.1","--port",str(port)],cwd=dir,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)

procs=[start_server("stage",stage_dir,ports[0],stage),start_server("active",active_dir,ports[1],active)]
proxy=ThreadingHTTPServer(("127.0.0.1",port),Proxy);threading.Thread(target=proxy.serve_forever,daemon=True).start()
try:
 for i in range(40):
  try:
   urllib.request.urlopen(origin+"/version.json",timeout=1).close();break
  except Exception:time.sleep(.2)
 for i in [0,1]:
  mode.update(all=i,version=i)
  with urllib.request.urlopen(origin+"/version.json") as r:
   stamp_doc=json.load(r);assert "no-store" in r.headers["Cache-Control"]
  with urllib.request.urlopen(origin+"/") as r:
   html=r.read().decode();assert "no-store" in r.headers["Cache-Control"]
  assert 'data-wt-build="'+stamp_doc["build"]+'"' in html
  assets=set(re.findall(r'(?:src|href)="([^"]*\/_next\/static\/[^"]+)"',html))
  assert assets and all(x.startswith("/_wt/"+stamp_doc["build"]+"/") for x in assets)
  for asset in assets:
   with urllib.request.urlopen(origin+asset) as r:assert r.status==200
  print("served artifact",stamp_doc["build"],"matched all",len(assets),"stamped scripts/styles",flush=True)
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=executable,headless=True,args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-zygote"])
  try:
   mode.update(all=0,version=0)
   c=browser.new_context(service_workers="allow")
   setup(c)
   page=c.new_page();nav=[];requests=[]
   page.on("request",lambda r:nav.append(r.url) if r.is_navigation_request() and r.resource_type=="document" else None)
   page.on("request",lambda r:requests.append(r.url))
   page.goto(origin+"/privacy?fixture=keep#continuity",wait_until="networkidle")
   assert stamp(page)==A
   page.evaluate("""async () => {
    localStorage.setItem('workteams-punch-outbox-v1:receipts',JSON.stringify([{id:'confirmed'}]));
    const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('workteams-punch-outbox',2);req.onupgradeneeded=()=>{req.result.createObjectStore('punches',{keyPath:'id'});req.result.createObjectStore('receipts',{keyPath:'id'})};req.onsuccess=()=>resolve(req.result);req.onerror=reject});
    await new Promise((resolve,reject)=>{const tx=db.transaction(['punches','receipts'],'readwrite');tx.objectStore('punches').put({id:'fixture-pending'});tx.objectStore('receipts').put({id:'confirmed-history'});tx.oncomplete=resolve;tx.onerror=reject});db.close();
   }""")
   mode.update(all=1,version=1)
   expect_hold(page,"unconfirmed IDB queue; confirmed receipts coexist")
   # Emulate only the fixture record becoming confirmed; no real records
   # and no clearing an app cache/storage.
   page.evaluate("""async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('workteams-punch-outbox');r.onsuccess=()=>resolve(r.result)});await new Promise(resolve=>{const t=db.transaction('punches','readwrite');t.objectStore('punches').delete('fixture-pending');t.oncomplete=resolve});db.close()}""")
   mode.update(all=0,version=1)
   expect_hold(page,"new version endpoint beside stale HTML")
   mode.update(all=1,version=1);foreground(page);eventually(page,lambda:stamp(page)==B)
   assert page.url==origin+"/privacy?fixture=keep#continuity"
   assert len(nav)==2,nav
   page.wait_for_timeout(4000);assert len(nav)==2
   assert page.evaluate("JSON.parse(localStorage.getItem('workteams-punch-outbox-v1:receipts'))[0].id")=="confirmed"
   assert all(("/_wt/"+A+"/") in u or ("/_wt/"+B+"/") in u for u in requests if "/_next/static/" in u)
   print("existing public document updated exactly once automatically; URL and receipts retained",flush=True)
   c.close()
   # Independent draft-only checkpoint; no clock or pending queue.
   mode.update(all=0,version=0)
   c=browser.new_context(service_workers="allow");setup(c);page=c.new_page();nav=[]
   page.on("request",lambda r:nav.append(r.url) if r.is_navigation_request() and r.resource_type=="document" else None)
   page.goto(origin+"/login",wait_until="networkidle")
   field=page.locator('input[type="email"]');field.fill("fictional@example.invalid")
   mode.update(all=1,version=1);expect_hold(page,"independent actual login draft")
   assert field.input_value()=="fictional@example.invalid"
   field.fill("");foreground(page);eventually(page,lambda:stamp(page)==B)
   assert len(nav)==2,nav
   c.close()
   # Existing actual protected Time component, fictional auth/data only.
   mode.update(all=0,version=0)
   c=browser.new_context(service_workers="allow",geolocation={"latitude":38,"longitude":-90},permissions=["geolocation"])
   setup(c,authenticated=True); page=c.new_page();nav=[];requests=[]
   page.on("request",lambda r:nav.append(r.url) if r.is_navigation_request() and r.resource_type=="document" else None)
   page.on("request",lambda r:requests.append(r.url))
   page.on("pageerror",lambda e:print("browser error",e,flush=True))
   url=origin+"/app/"+CO+"/time?fixture=keep#continuity"
   page.goto(url,wait_until="domcontentloaded")
   page.get_by_text("You're clocked in",exact=False).wait_for(timeout=30000)
   assert stamp(page)==A
   page.locator('input[type="file"]').set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":png})
   eventually(page,lambda:state["photo"] is not None)
   mode.update(all=1,version=1)
   expect_hold(page,"actual active ledger and in-flight offline-vault photo")
   page.get_by_role("button",name="Clock out",exact=True).click()
   page.get_by_text("Enter one reason for your late arrival",exact=False).wait_for(timeout=10000)
   expect_hold(page,"actual preserved unconfirmed finishing tap")
   page.locator("textarea").first.fill("Fictional traffic delay")
   expect_hold(page,"actual unsaved late reason")
   assert page.locator("textarea").first.input_value()=="Fictional traffic delay"
   page.get_by_role("button",name="Clock out",exact=True).click()
   eventually(page,lambda:state["out"] is not None)
   assert row["clock_out"] is not None
   expect_hold(page,"server row now closed but real punch request/readback still pending")
   fulfill(state["out"],{"entry":dict(row)})
   eventually(page,lambda:page.get_by_text("Clocked out",exact=False).count()>0)
   expect_hold(page,"actual old proof panel and upload after actual close")
   fulfill(state["photo"],{"Key":"inspection-photos/fixture","Id":"fixture"},200)
   eventually(page,lambda:state["proof"],25000)
   eventually(page,lambda:row["upload_pending"] is False,25000)
   foreground(page)
   try:eventually(page,lambda:stamp(page)==B,35000)
   except AssertionError:
    print("diagnostic",page.locator("body").inner_text()[:1800],"checker_reads",state["checker_reads"],"recent",requests[-15:],flush=True);raise
   page.wait_for_timeout(3500);assert len(nav)==2,nav
   assert page.url==url
   assert state["checker_reads"]>0
   assert state["close_body"]["lateReason"]=="Fictional traffic delay"
   assert all(("/_wt/"+A+"/") in u or ("/_wt/"+B+"/") in u for u in requests if "/_next/static/" in u)
   print("retained compatibility Time UI: original finishing tap/reason and proof verified, then automatic one reload to activation on exact same company/path; no unversioned chunks observed",flush=True)
   c.close()
  finally:browser.close()
finally:
 proxy.shutdown();proxy.server_close()
 for proc in procs:
  with contextlib.suppress(Exception):os.killpg(proc.pid,15)
