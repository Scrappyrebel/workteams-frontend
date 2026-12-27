// Automatic update safety only. No writes to application or proof storage;
// unknown checkpoints block navigation rather than guessing work is safe.
export const DEVICE_QUEUES={
  workforce:{stores:[["workforce-punch-outbox","punches"],["workforce-proof-media","media"]],fallback:"workforce-punch-outbox-v1"},
  workteams:{stores:[["workteams-punch-outbox","punches"],["workteams-media-vault","media"]],fallback:"workteams-punch-outbox-v1"},
};

export function countExistingStore(idb,name,store,timeoutMs=4000){
  if(!idb||typeof idb.open!=="function")return Promise.resolve(null);
  return new Promise(resolve=>{
    let done=false,missing=false,db;
    const finish=value=>{if(done)return;done=true;clearTimeout(timer);try{db?.close()}catch{}resolve(value)};
    const timer=setTimeout(()=>finish(null),timeoutMs);
    try{
      const req=idb.open(name);
      // Opening a nonexistent database begins an upgrade. Abort it before
      // any schema is created so this read cannot manufacture/delete stores.
      req.onupgradeneeded=event=>{
        try{missing=event.oldVersion===0;req.transaction.abort()}catch{missing=false;finish(null)}
      };
      req.onerror=()=>finish(missing?0:null);
      req.onblocked=()=>finish(null);
      req.onsuccess=()=>{
        db=req.result;
        if(done){try{db.close()}catch{}return}
        try{
          if(!db.objectStoreNames.contains(store)){finish(null);return}
          const tx=db.transaction(store,"readonly");let n=null;
          const count=tx.objectStore(store).count();
          count.onsuccess=()=>{n=Number.isSafeInteger(count.result)&&count.result>=0?count.result:null};
          count.onerror=()=>finish(null);
          tx.oncomplete=()=>finish(n);
          tx.onerror=tx.onabort=()=>finish(null);
        }catch{finish(null)}
      };
    }catch{finish(null)}
  });
}
export async function probeDeviceQueues(app,env){
  const q=DEVICE_QUEUES[app];if(!q)return false;
  try{
    const raw=env.localStorage.getItem(q.fallback);
    if(raw!==null){const parsed=JSON.parse(raw);if(!Array.isArray(parsed)||parsed.length!==0)return false}
  }catch{return false}
  try{
    const counts=await Promise.all(q.stores.map(([db,store])=>countExistingStore(env.indexedDB,db,store)));
    return counts.every(n=>n===0);
  }catch{return false}
}
export async function probeWorkforceClock(sb,userId){
  try{
    const auth=await sb.auth.getUser();
    if(auth.error||auth.data?.user?.id!==userId)return false;
    const result=await sb.from("time_entries").select("id",{head:true,count:"exact"})
      .eq("user_id",userId).is("deleted_at",null)
      .or("clock_out.is.null,upload_pending.eq.true");
    return !result.error&&result.count===0;
  }catch{return false}
}
export async function probeWorkTeamsClock(sb,userId,memberId){
  try{
    const auth=await sb.auth.getUser();
    if(auth.error||auth.data?.user?.id!==userId)return false;
    const members=await sb.from("company_members").select("id",{count:"exact"})
      .eq("user_id",userId).order("id").limit(500);
    if(members.error||!Array.isArray(members.data)||members.count!==members.data.length||members.data.length<1||members.data.length>500)return false;
    const ids=members.data.map(m=>m.id);
    if(ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length||!ids.includes(memberId))return false;
    const result=await sb.from("time_entries").select("id",{head:true,count:"exact"})
      .in("member_id",ids).or("clock_out.is.null,upload_pending.eq.true");
    return !result.error&&result.count===0;
  }catch{return false}
}

// A route explicitly opts in only after its particular work state has a
// checkpoint. No route, an unknown guard, or an unresolved edit stays blocked.
export function makeSafetyRegistry(win,doc,now=()=>Date.now()){
  let rev=0,ticket=null,orphanedUnsafe=false;const scopes=new Map(),guards=new Map(),dirty=new Map(),unknownClicks=new Set(),pendingForms=new Set();let baselines=new WeakMap();
  const path=()=>win.location.pathname;
  let lastPath=path();
  function invalidate(){rev++;ticket=null;}
  function syncRoute(){
    const next=path();
    if(next!==lastPath){
      lastPath=next;invalidate();
      // A route can unmount while an untracked write is still running.
      // Never infer a durable receipt because the button disappeared.
      if(unknownClicks.size||pendingForms.size)orphanedUnsafe=true;
      dirty.clear();unknownClicks.clear();pendingForms.clear();baselines=new WeakMap();
    }
  }
  function registerScope(scope){
    const token=Symbol();scopes.set(token,scope);invalidate();
    return ()=>{scopes.delete(token);invalidate()};
  }
  function registerGuard(check,{retainOnUnmount}={}){
    const token=Symbol();guards.set(token,check);invalidate();
    return ()=>{
      // A protected component can be removed while a retained tap or
      // volatile capture is unresolved. A normal route change is not a
      // server receipt. Until new-document bootstrap, fail closed.
      if(typeof retainOnUnmount==="function"){
        try{if(retainOnUnmount()!==false)orphanedUnsafe=true}catch{orphanedUnsafe=true}
      }
      guards.delete(token);invalidate();
    };
  }
  function current(){
    syncRoute();
    const matches=[...scopes.entries()].filter(([,s])=>s.path===path());
    return matches.length===1?matches[0]:null;
  }
  function value(el){
    if(el.type==="file")return (el.files?.length||0)>0?"file":"";
    if(el.type==="checkbox"||el.type==="radio")return !!el.checked;
    return String(el.value??el.textContent??"");
  }
  const editSelector="input:not([type=hidden]):not([type=button]):not([type=submit]),textarea,select,[contenteditable=true]";
  function editable(t){return !!t&&typeof t.matches==="function"&&t.matches(editSelector)}
  function trackFocus(e){
    const el=e.target;if(editable(el)&&!dirty.has(el))baselines.set(el,value(el));
  }
  function trackEdit(e){
    syncRoute();invalidate();
    const el=e.target;if(!editable(el))return;
    if(!dirty.has(el))dirty.set(el,baselines.has(el)?baselines.get(el):Symbol("unknown-before-edit"));
    if(dirty.get(el)===value(el))dirty.delete(el);
  }
  function trackInteraction(){syncRoute();invalidate()}
  function trackClick(e){
    trackInteraction();
    const el=e.target?.closest?.('button,[role="button"],input[type=submit]');
    const scope=current()?.[1];
    if(!el||scope?.kind==="public"||el.closest?.("[data-rf-managed-work]")||el.closest?.("[data-rf-passive-view]"))return;
    if(el.closest?.("a[href]"))return;
    unknownClicks.add(el);
  }
  function trackSubmit(e){
    trackInteraction();
    const scope=current()?.[1];
    if(scope?.kind!=="public"&&!e.target?.closest?.("[data-rf-managed-work]"))pendingForms.add(e.target);
  }
  function trackReset(e){
    invalidate();
    const f=e.target;pendingForms.delete(f);
    for(const el of dirty.keys())if(el.form===f||f?.contains?.(el)){dirty.delete(el);baselines.delete(el)}
  }
  function editBlocked(){
    for(const [el,prior] of dirty){
      if(el.isConnected===false||prior===value(el))dirty.delete(el);
    }
    // Removal of an unknown operation's DOM node is not proof of saving.
    // Leave its fence until a known destination/checkpoint or new document.
    for(const el of unknownClicks)if(el.isConnected===false)orphanedUnsafe=true;
    for(const el of pendingForms)if(el?.isConnected===false)orphanedUnsafe=true;
    if(dirty.size||unknownClicks.size||pendingForms.size)return true;
    // User may have typed before the component hydrated or a browser may
    // have autofilled. Never reload a nonempty edit that differs from its
    // own native baseline, or a selected file. Values never leave memory.
    try{
      for(const el of doc.querySelectorAll(editSelector)){
        if(el.type==="file"&&(el.files?.length||0)>0)return true;
        if(el.type==="password"&&el.value)return true;
        if((el.type==="checkbox"||el.type==="radio")&&el.checked!==el.defaultChecked)return true;
        if(typeof el.defaultValue==="string"&&el.value!==el.defaultValue)return true;
        // Controlled selects can be pre-populated by the server, e.g. a
        // scheduled work location. Trusted input/change events track actual
        // edits; do not mistake a valid initial selection for dirty work.
        if(el.isContentEditable&&el.textContent?.trim())return true;
      }
      if(doc.querySelector('dialog[open],[role="dialog"][aria-modal="true"]'))return true;
    }catch{return true}
    return false;
  }
  function gate(){
    syncRoute();
    if(orphanedUnsafe||doc.visibilityState==="hidden"||win.navigator?.onLine===false||editBlocked())return false;
    try{return [...guards.values()].every(g=>g()===true)}catch{return false;}
  }
  async function prepareReload(){
    const selected=current();if(!selected||!gate())return false;
    const [token,scope]=selected;const before=rev;
    let safe=false;try{safe=(await scope.probe())===true}catch{return false}
    if(!safe||rev!==before||current()?.[0]!==token||!gate())return false;
    ticket={token,rev,at:now()};return true;
  }
  function canReload(){
    const selected=current();
    return !!ticket&&selected?.[0]===ticket.token&&ticket.rev===rev&&now()-ticket.at>=0&&now()-ticket.at<=3000&&gate();
  }
  function mount(){
    const listeners=[["focusin",trackFocus],["input",trackEdit],["change",trackEdit],["pointerdown",trackInteraction],["keydown",trackInteraction],["click",trackClick],["submit",trackSubmit],["reset",trackReset]];
    for(const [name,fn] of listeners)doc.addEventListener(name,fn,true);
    return ()=>{for(const [name,fn] of listeners)doc.removeEventListener(name,fn,true);invalidate()};
  }
  return {registerScope,registerGuard,prepareReload,canReload,mount,invalidate};
}
export function getSafetyRegistry(){
  const key=Symbol.for("ridgefront.update.safety.v1");
  if(!window[key])window[key]=makeSafetyRegistry(window,document);
  return window[key];
}
