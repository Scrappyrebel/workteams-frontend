// Provider-neutral review controller. It knows no auth, employee, ledger or
// offline-store details. Each application supplies a verified safe checkpoint.
// Do not install with a guessed safety predicate on an authenticated screen.
const validBuild = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{5,127}$/.test(value);
export function readServerBuild(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const hasBuild=Object.hasOwn(payload,"build"),hasStamp=Object.hasOwn(payload,"stamp");
  if(!hasBuild&&!hasStamp)return null;
  if((hasBuild&&!validBuild(payload.build))||(hasStamp&&!validBuild(payload.stamp)))return null;
  if(hasBuild&&hasStamp&&payload.build!==payload.stamp)return null;
  return hasBuild?payload.build:payload.stamp;
}
export function installAutomaticUpdates({
  runningBuild, appId, prepareReload=()=>true, canReload,
  win=window, doc=document, nav=navigator,
  fetcher=win.fetch.bind(win), now=()=>Date.now(),
  onStatus=()=>{}, pendingPollMs=60000, retryMs=60000,
}){
  if (!validBuild(runningBuild) || !validBuild(appId)) throw new Error("Missing verified build identity");
  const key="rf-update-attempt:"+appId;
  let pending=null,checking=null,disposed=false,seq=0,attempting=false,navigated=false,unverified=false;
  const visible=()=>!disposed&&!navigated && doc.visibilityState!=="hidden" && nav.onLine!==false;
  function report(state,build=null){ try{onStatus({state,build});}catch{} }
  function readAttempt(){
    try{
      const j=JSON.parse(win.sessionStorage.getItem(key)||"null");
      if(j&&validBuild(j.target)&&Number.isSafeInteger(j.count)&&j.count>=1&&Number.isFinite(j.at))return j;
    }catch{}
    // The navigation URL records an attempted update even when browser
    // session storage is unavailable. Never loop the same stale document.
    try{
      const u=new URL(win.location.href);
      const target=u.searchParams.get("__rf_build"), count=Number(u.searchParams.get("__rf_try")), at=Number(u.searchParams.get("__rf_at"));
      if(validBuild(target)&&Number.isSafeInteger(count)&&count>=1&&Number.isFinite(at)&&at>0)return {target,count,at};
    }catch{}
    return null;
  }
  async function maybeApply(){
    if(!pending||!visible()||attempting)return false;
    attempting=true;
    const target=pending;
    try{
      // A global safe checkpoint is required. Missing, rejected, or
      // ambiguous checks fail closed; never infer safety from no evidence.
      // The adapter must be synchronous so a user action cannot interleave
      // between its final safe decision and the navigation in this turn.
      if(typeof canReload!=="function" || await prepareReload()!==true || canReload()!==true){
        report("waiting-safe",target);return false;
      }
      if(!visible()||pending!==target)return false;
      const prev=readAttempt();
      const count=prev?.target===target?prev.count:0;
      // One normal navigation for a new build. If a proxy somehow still
      // returns old HTML, retry automatically only after a cooldown on a
      // later visible check. Two attempts per observed build prevent loops.
      if(count>=2 || (count>0 && now()-prev.at<retryMs)){
        report("awaiting-fresh-document",target);return false;
      }
      // Recheck the checkpoint immediately before navigating. An active
      // shift/upload/dirty edit may have begun during earlier async work.
      if(canReload()!==true || !visible() || pending!==target){report("waiting-safe",target);return false;}
      const at=now();
      const dest=new URL(win.location.href);
      dest.searchParams.set("__rf_build",target);
      dest.searchParams.set("__rf_try",String(count+1));
      dest.searchParams.set("__rf_at",String(at));
      try{win.sessionStorage.setItem(key,JSON.stringify({target,count:count+1,at}));}catch{}
      report("navigating",target);
      win.location.replace(dest.href);
      navigated=true;
      return true;
    }catch{
      report("waiting-safe",target);return false;
    }finally{attempting=false;}
  }
  async function check(){
    if(!visible())return;
    if(checking)return checking;
    checking=Promise.resolve().then(async()=>{
      try{
        const endpoint=new URL("/version.json",win.location.href);
        endpoint.searchParams.set("check",String(now())+"-"+String(++seq));
        const r=await fetcher(endpoint.href,{cache:"no-store",credentials:"omit",headers:{Accept:"application/json"}});
        if(!r.ok)throw Error("version unavailable");
        const contentType=r.headers?.get?.("content-type")||"";
        if(!/application\/(?:[a-z0-9.+-]+\+)?json\b/i.test(contentType))throw Error("invalid version response");
        const server=readServerBuild(await r.json());
        if(!server)throw Error("invalid version stamp");
        if(disposed)return;
        unverified=false;
        if(server===runningBuild){
          pending=null;
          try{win.sessionStorage.removeItem(key);}catch{}
          report("current",server);return;
        }
        pending=server;
        report("available",server);
        await maybeApply();
      }catch{
        // An unverified network response must never authorize a reload.
        pending=null;unverified=true;report("unverified");
      }finally{checking=null;}
    });
    return checking;
  }
  const onForeground=()=>{void check()};
  const onSafeCheckpoint=()=>{if(pending)void check()};
  win.addEventListener("pageshow",onForeground);
  win.addEventListener("focus",onForeground);
  win.addEventListener("online",onForeground);
  doc.addEventListener("visibilitychange",onForeground);
  win.addEventListener("ridgefront-safe-update-checkpoint",onSafeCheckpoint);
  const timer=win.setInterval(()=>{if((pending||unverified)&&visible())void check()},pendingPollMs);
  void check();
  return {check,dispose(){disposed=true;pending=null;win.clearInterval(timer);win.removeEventListener("pageshow",onForeground);win.removeEventListener("focus",onForeground);win.removeEventListener("online",onForeground);doc.removeEventListener("visibilitychange",onForeground);win.removeEventListener("ridgefront-safe-update-checkpoint",onSafeCheckpoint);}};
}
