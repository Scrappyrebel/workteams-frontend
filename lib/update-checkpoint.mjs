// A reload is never a save. This module only observes; it does not abort
// requests, discard drafts, mutate queues, grant access or close a clock.
const owners = new Map();
let installed = null;
export const STAMP_RE = /^wt-[A-Za-z0-9_-]+-[a-f0-9-]{36}$/;
export const stampKnown = (s) => typeof s === "string" && STAMP_RE.test(s);
export function registerUpdateBlocker(name, probe) {
  const set = owners.get(name) || new Set();
  set.add(probe); owners.set(name, set);
  return () => { set.delete(probe); if (!set.size) owners.delete(name); };
}
export function ownerRegistered(name) { return !!owners.get(name)?.size; }
export function registeredBusy() {
  for (const set of owners.values()) for (const probe of set) {
    try { if (probe() !== false) return true; } catch { return true; }
  }
  return false;
}

const COMPANY = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TIME_PATH = new RegExp("^/app/" + COMPANY + "/time/?$", "i");
const DASH_PATH = new RegExp("^/app/" + COMPANY + "/?$", "i");
export function auditedPath(path) {
  if (TIME_PATH.test(path)) return ownerRegistered("time-page");
  if (DASH_PATH.test(path)) return ownerRegistered("dashboard");
  if (path === "/app" || path === "/app/") return ownerRegistered("company-picker");
  // These public docs/simple authentication forms are covered by the
  // global input/unknown-interaction guard. Other app pages with complex
  // React state are NOT assumed pristine just because the DOM looks quiet.
  return ["/", "/privacy", "/terms", "/login", "/forgot-password",
    "/reset-password", "/signup"].includes(path);
}

const fieldSelector = "input,textarea,select,[contenteditable]:not([contenteditable=false])";
function fieldFrom(target) {
  return target && typeof target.closest === "function" ? target.closest(fieldSelector) : null;
}
function managed(target) {
  const owner = target?.closest?.("[data-wt-update-managed]")?.getAttribute("data-wt-update-managed");
  return !!owner && ownerRegistered(owner);
}
function valueOf(el) {
  if (el.type === "password" || el.type === "file") return Boolean(el.value);
  if (el.type === "checkbox" || el.type === "radio") return Boolean(el.checked);
  if (el.tagName === "SELECT" && el.multiple) return JSON.stringify(Array.from(el.selectedOptions).map(o => o.value));
  if (el.isContentEditable) return el.textContent || "";
  return el.value;
}
function actualMethod(input, init) {
  return String(init?.method || input?.method || "GET").toUpperCase();
}
function busyNetwork(input, init) {
  const method = actualMethod(input, init);
  const raw = typeof input === "string" ? input : input?.url || (input instanceof URL ? input.href : "");
  // Reads are allowed, but all writes, upload transport and direct punch
  // requests stay fenced through transport completion. Actual punch and
  // media operations additionally register their receipt/recording state.
  return !["GET","HEAD","OPTIONS"].includes(method) ||
    /\/storage\/v1\/upload(?:\/|$)|\/api\/shift-media\//i.test(raw || "");
}

export function installCheckpointWatchers(win = window, doc = document) {
  if (installed) return installed;
  const initial = new WeakMap();
  const dirty = new Map();
  const filePickers = new Map();
  let unknownInteractionAt = null;
  let pendingRequests = 0;
  let eventSerial = 0;
  let quietUntil = 0;
  let path = win.location.pathname + win.location.search;
  const routeChanged = () => {
    const current = win.location.pathname + win.location.search;
    if (current === path) return;
    // A natural navigation can retire ONLY detached old fields, never
    // live fields in preserved layouts. We never call a save or clear DOM.
    for (const [el, record] of dirty) if (!el.isConnected && record.route !== current) dirty.delete(el);
    for (const [el, record] of filePickers) if (!el.isConnected && record.route !== current) filePickers.delete(el);
    if (unknownInteractionAt !== current) unknownInteractionAt = null;
    path = current; eventSerial++;
  };
  const touch = () => { routeChanged(); eventSerial++; quietUntil = Date.now() + 700; };
  const skip = (el) => !el || el.type === "search" || el.getAttribute?.("role") === "searchbox";
  const remember = (e) => {
    touch();
    const el = fieldFrom(e.target);
    if (!skip(el) && !managed(el) && !initial.has(el)) initial.set(el, valueOf(el));
  };
  const change = (e) => {
    touch();
    const el = fieldFrom(e.target);
    if (el?.type === "file") filePickers.delete(el);
    if (skip(el) || managed(el)) return;
    const baselineKnown = initial.has(el);
    if (!baselineKnown || valueOf(el) !== initial.get(el)) dirty.set(el, { route:path, baselineKnown });
    else dirty.delete(el);
  };
  const click = (e) => {
    touch();
    const el = fieldFrom(e.target);
    if (el?.type === "file") filePickers.set(el, {route:path}); // until change/cancel
    const action = e.target?.closest?.("button,[role=button],input[type=submit],input[type=button],input[type=reset]");
    if (action && !managed(action)) unknownInteractionAt = path;
  };
  const cancel = (e) => { touch(); const el = fieldFrom(e.target); if (el?.type === "file") filePickers.delete(el); };
  doc.addEventListener("focusin", remember, true);
  doc.addEventListener("pointerdown", remember, true);
  doc.addEventListener("keydown", remember, true);
  doc.addEventListener("beforeinput", remember, true);
  doc.addEventListener("input", change, true);
  doc.addEventListener("change", change, true);
  doc.addEventListener("click", click, true);
  doc.addEventListener("cancel", cancel, true);
  // No submit event ever clears a draft. A silent remount cannot be
  // interpreted as a committed save on the same route.
  const finishRequest = () => {
    // Allow the response/read-back React commit to settle. Protected
    // operations have additional synchronous receipt/promise blockers.
    win.setTimeout(() => { pendingRequests--; touch(); }, 0);
  };
  const oldFetch = win.fetch;
  win.fetch = function(input, init) {
    if (!busyNetwork(input, init)) return oldFetch.apply(this, arguments);
    pendingRequests++; touch();
    try { return Promise.resolve(oldFetch.apply(this, arguments)).finally(finishRequest); }
    catch (e) { finishRequest(); throw e; }
  };
  const xhr = win.XMLHttpRequest?.prototype;
  if (xhr) {
    const oldOpen = xhr.open, oldSend = xhr.send;
    const work = new WeakMap();
    xhr.open = function(method,url) {
      work.set(this,busyNetwork(url,{method}));
      return oldOpen.apply(this,arguments);
    };
    xhr.send = function() {
      if (!work.get(this)) return oldSend.apply(this,arguments);
      pendingRequests++; touch();
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        this.removeEventListener("loadend", done);
        finishRequest();
      };
      this.addEventListener("loadend",done,{once:true});
      try { return oldSend.apply(this,arguments); } catch (e) { done(); throw e; }
    };
  }
  installed = {
    busy() {
      routeChanged();
      if (!auditedPath(win.location.pathname) || pendingRequests || dirty.size || filePickers.size ||
          unknownInteractionAt === path || Date.now() < quietUntil || registeredBusy()) {
        // A programmatically restored control is safe only when it
        // returned to the baseline captured before a trusted operation.
        for (const [el, record] of dirty) if (el.isConnected && record.baselineKnown &&
            valueOf(el) === initial.get(el)) dirty.delete(el);
        return !auditedPath(win.location.pathname) || pendingRequests > 0 || dirty.size > 0 ||
          filePickers.size > 0 || unknownInteractionAt === path || Date.now() < quietUntil || registeredBusy();
      }
      return false;
    },
    serial: () => eventSerial,
  };
  return installed;
}

export function queuedPunchBusy(storage) {
  try {
    const raw = storage.getItem("workteams-punch-outbox-v1");
    if (raw == null) return false;
    const queue = JSON.parse(raw);
    return !Array.isArray(queue) || queue.length > 0;
  } catch { return true; }
}

// Read an existing queue/vault without creating or upgrading a DB. If it
// doesn't exist, abort the version-0 open transaction; receipts/history
// and different stores never count as unconfirmed punches.
export function storeBusy(idb, name, store, timeoutMs = 5000) {
  return new Promise(resolve => {
    let done = false, db, absent = false;
    const finish = value => {
      if (done) return; done = true;
      clearTimeout(timer);
      try { db?.close(); } catch {}
      resolve(value);
    };
    const timer = setTimeout(() => finish(true), timeoutMs);
    if (!idb) { finish(true); return; }
    try {
      const req = idb.open(name);
      req.onupgradeneeded = event => {
        // Opening a missing DB must not create an empty incompatible schema.
        absent = event.oldVersion === 0;
        try { req.transaction.abort(); } catch { absent = false; }
      };
      req.onblocked = () => finish(true);
      req.onerror = () => finish(!absent);
      req.onsuccess = () => {
        db = req.result;
        if (done) { try { db.close(); } catch {} return; }
        if (!db.objectStoreNames.contains(store)) { finish(true); return; }
        try {
          const tx = db.transaction(store,"readonly");
          const count = tx.objectStore(store).count();
          count.onerror = () => finish(true);
          tx.onerror = () => finish(true);
          tx.onabort = () => finish(true);
          tx.oncomplete = () => finish(typeof count.result !== "number" || count.result > 0);
        } catch { finish(true); }
      };
    } catch { finish(true); }
  });
}

// Fresh auth + all own member IDs, not a nonexistent time_entries.user_id,
// and not merely the company currently on screen. RLS remains authoritative.
export async function serverOpenBusy(sb, requireSession = false) {
  try {
    const sessionResult = await sb.auth.getSession();
    if (sessionResult.error) return true;
    if (!sessionResult.data?.session) return requireSession;
    const auth = await sb.auth.getUser();
    const userId = auth.data?.user?.id;
    if (auth.error || !userId) return true;
    const { data: members, error } = await sb.from("company_members")
      .select("id").eq("user_id",userId).limit(1000);
    if (error || !Array.isArray(members) || members.length >= 1000 ||
        members.some(m => typeof m.id !== "string" || !m.id)) return true;
    for (let i = 0; i < members.length; i += 50) {
      const result = await sb.from("time_entries").select("id")
        .in("member_id",members.slice(i,i+50).map(m=>m.id))
        .is("clock_out",null).limit(1);
      if (result.error || !Array.isArray(result.data) || result.data.length) return true;
    }
    return false;
  } catch { return true; }
}

export function stampedDocumentMatches(html, stamp) {
  if (!stampKnown(stamp) || typeof html !== "string" || html.length > 4_000_000) return false;
  const root = html.match(/<html\b[^>]*>/i)?.[0];
  if (!root?.includes('data-wt-build="' + stamp + '"')) return false;
  const tags = [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]*\/_next\/static\/[^"]+)"/gi)];
  return tags.length > 0 && tags.every(match => match[1].startsWith("/_wt/" + stamp + "/_next/static/"));
}

export function decideUpdate({ baked, live, visible, safe, tried }) {
  return stampKnown(baked) && stampKnown(live) && baked !== live &&
    visible === true && safe === true && tried === false ? "reload" : "hold";
}
