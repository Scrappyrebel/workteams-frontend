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
// Re-read the existing fallback immediately after asynchronous work and
// again in the final scope fence. No application storage is changed.
export function probeDeviceFallback(app,env){
  const q=DEVICE_QUEUES[app];if(!q)return false;
  try{
    const raw=env.localStorage.getItem(q.fallback);
    if(raw!==null){const parsed=JSON.parse(raw);if(!Array.isArray(parsed)||parsed.length!==0)return false}
    return true;
  }catch{return false}
}
export async function probeDeviceQueues(app,env){
  const q=DEVICE_QUEUES[app];if(!q||!probeDeviceFallback(app,env))return false;
  try{
    const counts=await Promise.all(q.stores.map(([db,store])=>countExistingStore(env.indexedDB,db,store)));
    return counts.every(n=>n===0)&&probeDeviceFallback(app,env);
  }catch{return false}
}
async function authenticatedAs(sb,userId){
  const auth=await sb.auth.getUser();
  return !auth.error&&auth.data?.user?.id===userId;
}
export async function probeWorkforceClock(sb,userId){
  try{
    if(!await authenticatedAs(sb,userId))return false;
    const result=await sb.from("time_entries").select("id",{head:true,count:"exact"})
      .eq("user_id",userId).is("deleted_at",null)
      .or("clock_out.is.null,upload_pending.eq.true");
    return !result.error&&result.count===0&&await authenticatedAs(sb,userId);
  }catch{return false}
}
export async function probeWorkTeamsClock(sb,userId,memberId){
  try{
    if(!await authenticatedAs(sb,userId))return false;
    const members=await sb.from("company_members").select("id",{count:"exact"})
      .eq("user_id",userId).order("id").limit(500);
    if(members.error||!Array.isArray(members.data)||members.count!==members.data.length||members.data.length<1||members.data.length>500)return false;
    const ids=members.data.map(m=>m.id);
    if(ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length||!ids.includes(memberId))return false;
    const result=await sb.from("time_entries").select("id",{head:true,count:"exact"})
      .in("member_id",ids).or("clock_out.is.null,upload_pending.eq.true");
    return !result.error&&result.count===0&&await authenticatedAs(sb,userId);
  }catch{return false}
}

// A route explicitly opts in only after its particular work state has a
// checkpoint. No route, an unknown guard, or an unresolved edit stays blocked.
export function makeSafetyRegistry(win,doc,now=()=>Date.now()){
  let rev=0,ticket=null,orphanedUnsafe=false;const presses=new Map(),compositions=new Map();const scopes=new Map(),guards=new Map(),guardLabels=new Map(),managedRoots=new Map(),dirty=new Map(),unknownClicks=new Set(),pendingForms=new Set();let baselines=new WeakMap();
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
  function registerGuard(check,{retainOnUnmount,label}={}){
    const token=Symbol();guards.set(token,check);if(typeof label==="string"&&label)guardLabels.set(token,label);invalidate();
    return ()=>{
      // A protected component can be removed while a retained tap or
      // volatile capture is unresolved. A normal route change is not a
      // server receipt. Until new-document bootstrap, fail closed.
      if(typeof retainOnUnmount==="function"){
        try{if(retainOnUnmount()!==false)orphanedUnsafe=true}catch{orphanedUnsafe=true}
      }
      guards.delete(token);guardLabels.delete(token);invalidate();
    };
  }
  // Only an explicitly registered, exact component root can supply a
  // durable managed-form checkpoint. The component must prove its actual
  // DOM and current state match the returned saved settings, not merely
  // hide or reset a form. No other legacy managed markers gain authority.
  function registerManagedRoot(root,check,{retainOnUnmount,allowsButton,label}={}){
    const token=Symbol(),remove=registerGuard(check,{retainOnUnmount,label});
    managedRoots.set(token,{root,check,allowsButton});invalidate();
    return ()=>{managedRoots.delete(token);remove();invalidate()};
  }
  function managedRoot(el){
    try{
      const matches=[...managedRoots.values()].filter(m=>m.root()?.contains(el));
      if(matches.length>1)return {check:()=>false};
      return matches[0]||null;
    }catch{return {check:()=>false};}
  }
  function managedClear(el){
    const owner=managedRoot(el);
    if(!owner)return null;
    try{return owner.check()===true}catch{return false;}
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
    // An IME can display uncommitted composition text while the normal
    // input value still says it is clean. End only after a trusted final
    // input (or the user's actual focus departure after compositionend).
    const composition=compositions.get(el);
    if(composition?.ended&&e.type==="input"&&e.isTrusted===true&&e.isComposing===false){
      compositions.delete(el);signalCheckpoint();
    }
  }
  function trackInteraction(){syncRoute();invalidate()}
  function trackCompositionStart(e){
    trackInteraction();if(editable(e.target))compositions.set(e.target,{ended:false});
  }
  function trackCompositionEnd(e){
    trackInteraction();const record=compositions.get(e.target);
    if(!record||e.isTrusted!==true)return;
    record.ended=true;trackEdit(e);
  }
  function trackFocusOut(e){
    const record=compositions.get(e.target);
    if(record?.ended&&e.isTrusted===true){compositions.delete(e.target);signalCheckpoint();}
    else trackInteraction();
  }
  function trackSharedStorage(){
    // Other documents can publish a new login or fallback queue while
    // our asynchronous read is pending. Invalidate the old ticket;
    // later automatic checks must prove the current state again.
    signalCheckpoint();
  }
  function finalScopeClear(scope){
    try{return !Object.hasOwn(scope,"finalCheck")||(typeof scope.finalCheck==="function"&&scope.finalCheck()===true)}catch{return false}
  }
  // A version response arriving after pointerdown but before the
  // user's click must not replace the page and swallow their original
  // action. Do not release a captured press until native cancellation,
  // click dispatch, or an actual release with no click.
  function signalCheckpoint(){
    invalidate();
    try{win.dispatchEvent(new Event("ridgefront-safe-update-checkpoint"))}catch{}
  }
  function clearPress(key,record) {
    if(presses.get(key)!==record)return;
    if(record.timer)clearTimeout(record.timer);
    presses.delete(key);signalCheckpoint();
  }
  function beginPress(e){
    trackInteraction();
    const key=e.type==="pointerdown"&&Number.isInteger(e.pointerId)?"p:"+e.pointerId:
      e.type==="keydown"&&(e.key==="Enter"||e.key===" ")&&e.target?.closest?.('button,[role="button"],a[href],input[type=submit]')?"k:"+e.key:null;
    if(key&&!presses.has(key))presses.set(key,{released:false,timer:null});
  }
  function endPress(e){
    trackInteraction();
    const key=e.type==="pointerup"||e.type==="pointercancel"?"p:"+e.pointerId:"k:"+e.key;
    const record=presses.get(key);if(!record)return;
    if(e.type==="pointercancel"&&e.isTrusted===true){clearPress(key,record);return}
    if(e.isTrusted!==true)return; // synthetic events cannot release an actual press
    record.released=true;
    if(!record.timer)record.timer=setTimeout(()=>clearPress(key,record),1000);
  }
  function trackClick(e){
    trackInteraction();
    if(e.isTrusted===true){
      const key=Number.isInteger(e.pointerId)&&e.pointerId>=0?"p:"+e.pointerId:null;
      const matched=key&&presses.has(key)?[[key,presses.get(key)]]:
        [...presses].filter(([k,r])=>r.released||(e.detail===0&&k.startsWith("k:")));
      // Original handlers and synchronous guards see the event before any
      // subsequent asynchronous version probe can authorize replacement.
      queueMicrotask(()=>matched.forEach(([k,r])=>clearPress(k,r)));
    }
    const el=e.target?.closest?.('button,[role="button"],input[type=submit]');
    const scope=current()?.[1];
    if(!el||scope?.kind==="public")return;
    const managed=managedRoot(el);
    if(managed){
      try{if(managed.allowsButton?.(el)===true)return}catch{}
      unknownClicks.add(el);return;
    }
    if(el.closest?.("[data-rf-managed-work]")||el.closest?.("[data-rf-passive-view]"))return;
    if(el.closest?.("a[href]"))return;
    unknownClicks.add(el);
  }
  function trackSubmit(e){
    trackInteraction();
    if(!e.target?.closest?.("[data-rf-managed-work]"))pendingForms.add(e.target);
  }
  function trackReset(e){
    invalidate();
    const f=e.target; // resetting inputs is not proof a submitted request finished
    for(const el of dirty.keys())if(el.form===f||f?.contains?.(el)){dirty.delete(el);baselines.delete(el)}
  }
  function editBlocked(){
    for(const [el,prior] of dirty){
      if(el.isConnected===false||prior===value(el)||managedClear(el)===true)dirty.delete(el);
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
        const managed=managedClear(el);
        if(managed===true)continue;
        if(managed===false)return true;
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
    const required=current()?.[1]?.requiredGuards||[];
    if(!Array.isArray(required)||required.some(label=>[...guardLabels.values()].filter(x=>x===label).length!==1))return false;
    if(orphanedUnsafe||presses.size||compositions.size||doc.visibilityState==="hidden"||win.navigator?.onLine===false||editBlocked())return false;
    try{return [...guards.values()].every(g=>g()===true)}catch{return false;}
  }
  async function prepareReload(){
    const selected=current();if(!selected||!gate())return false;
    const [token,scope]=selected;const before=rev;
    let safe=false;try{safe=(await scope.probe())===true}catch{return false}
    if(!safe||rev!==before||current()?.[0]!==token||!gate()||!finalScopeClear(scope))return false;
    ticket={token,rev,at:now()};return true;
  }
  function canReload(){
    const selected=current();
    return !!ticket&&selected?.[0]===ticket.token&&ticket.rev===rev&&now()-ticket.at>=0&&now()-ticket.at<=3000&&gate()&&finalScopeClear(selected[1]);
  }
  function mount(){
    const listeners=[["focusin",trackFocus],["focusout",trackFocusOut],["compositionstart",trackCompositionStart],["compositionend",trackCompositionEnd],["beforeinput",trackInteraction],["input",trackEdit],["change",trackEdit],["pointerdown",beginPress],["keydown",beginPress],["pointerup",endPress],["pointercancel",endPress],["keyup",endPress],["click",trackClick],["submit",trackSubmit],["reset",trackReset]];
    for(const [name,fn] of listeners)doc.addEventListener(name,fn,true);
    win.addEventListener?.("storage",trackSharedStorage);
    return ()=>{for(const [name,fn] of listeners)doc.removeEventListener(name,fn,true);win.removeEventListener?.("storage",trackSharedStorage);for(const record of presses.values())if(record.timer)clearTimeout(record.timer);if(presses.size||compositions.size)orphanedUnsafe=true;presses.clear();compositions.clear();invalidate()};
  }
  return {registerScope,registerGuard,registerManagedRoot,prepareReload,canReload,mount,invalidate,signalCheckpoint};
}
export function getSafetyRegistry(){
  const key=Symbol.for("ridgefront.update.safety.v1");
  if(!window[key])window[key]=makeSafetyRegistry(window,document);
  return window[key];
}
