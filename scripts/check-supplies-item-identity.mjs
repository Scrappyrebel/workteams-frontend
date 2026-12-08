import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// Supply item identity fields (migration 087) invariants:
// * The supplies item record (003 + 078) had name/category/quantity/
//   unit/reorder level/cost/notes/condition — no vendor, no SKU, no
//   location. Migration 087 adds exactly those three as additive
//   nullable columns on the SAME table: vendor and sku free text, and
//   location_id -> locations(id) on delete set null (the 003 pattern).
// * quantity_on_hand stays the item's ONE on-hand count: nothing here
//   builds per-location stock levels, and no movement / check-out /
//   condition / restock behaviour changes.
// * Writes are tolerant in both directions: before 087 runs the page
//   behaves exactly as today, and identity values a manager entered
//   are NEVER silently dropped — the save steps down to the original
//   payload only when nothing was entered, and otherwise says plainly
//   that the fields are not switched on yet.
// * Cost visibility is unchanged: the member view's select rungs never
//   include cost_per_unit and its card slice never renders a cost.
//   Vendor and SKU carry no money.
// * The delete flow is untouched (the existing native confirm stays).
// * Protected areas stay untouched: no time clock, shift video or
//   Communication Book surface appears in any changed file.

const SQL_PATH = "supabase/087_supply_item_identity_fields.sql";
const PAGE = "app/app/[companyId]/supplies/page.js";
const LIB = "lib/supply-item-identity.js";

test("migration 087 adds vendor, sku and location_id to supplies, additively", () => {
  assert.ok(existsSync(SQL_PATH), "migration 087 exists");
  const sql = read(SQL_PATH);
  for (const needle of [
    "BEGIN;",
    "COMMIT;",
    "alter table public.supplies",
    "add column if not exists vendor text",
    "add column if not exists sku text",
    "add column if not exists location_id uuid references public.locations(id) on delete set null",
    "supplies.quantity_on_hand stays the item's single on-hand",
  ]) assert.ok(sql.includes(needle), `migration contains: ${needle}`);
  // Additive only: no existing column, row or table is changed or removed.
  for (const banned of [
    "drop column",
    "drop table",
    "delete from",
    "update public.supplies",
    "alter column",
    "shift_videos",
    "communication_book",
    "time_entries",
  ]) assert.ok(!sql.toLowerCase().includes(banned), `migration stays out of: ${banned}`);
});

test("identity helpers behave on hand fixtures", async () => {
  const lib = await import("../lib/supply-item-identity.js");
  // Payload building: blanks become null, values are trimmed.
  assert.deepEqual(
    lib.buildIdentityPayload({ vendor: "  Acme Janitorial Supply ", sku: " GL-114 ", location_id: "loc-1" }),
    { vendor: "Acme Janitorial Supply", sku: "GL-114", location_id: "loc-1" }
  );
  assert.deepEqual(
    lib.buildIdentityPayload({ vendor: "", sku: "  ", location_id: "" }),
    { vendor: null, sku: null, location_id: null }
  );
  assert.equal(lib.identityValuesEntered({ vendor: "", sku: "", location_id: "" }), false);
  assert.equal(lib.identityValuesEntered({ vendor: "", sku: "X-1", location_id: "" }), true);
  assert.equal(lib.identityValuesEntered({ vendor: "", sku: "", location_id: "loc-9" }), true);
  // Missing-column detection: only the not-there-yet shapes step down.
  assert.equal(lib.isMissingIdentityColumnError({ code: "42703", message: "column supplies.vendor does not exist" }), true);
  assert.equal(lib.isMissingIdentityColumnError({ code: "PGRST204", message: "'vendor' column not found in the schema cache" }), true);
  assert.equal(lib.isMissingIdentityColumnError({ code: "23505", message: "duplicate key value" }), false);
  assert.equal(lib.isMissingIdentityColumnError({ message: "network request failed" }), false);
  assert.equal(lib.isMissingIdentityColumnError(null), false);
  // Card line: parts appear only when stored; a pre-087 item yields none.
  assert.deepEqual(
    lib.identityLineParts({ sku: "GL-114", vendor: "Acme", location_id: "loc-1" }, "Main Street site"),
    ["SKU GL-114", "Vendor: Acme", "📍 Stocked at: Main Street site"]
  );
  assert.deepEqual(lib.identityLineParts({ name: "Glass cleaner" }, null), []);
  assert.deepEqual(lib.identityLineParts({ location_id: "loc-1" }, null), []);
  // Search: empty query keeps the whole list; words can span fields.
  const item = { name: "Glass cleaner", category: "Chemicals", vendor: "Acme", sku: "GL-114", notes: "Streak-free" };
  assert.equal(lib.supplyItemMatchesSearch(item, "Main Street site", ""), true);
  assert.equal(lib.supplyItemMatchesSearch(item, "Main Street site", "acme gl-114"), true);
  assert.equal(lib.supplyItemMatchesSearch(item, "Main Street site", "main street"), true);
  assert.equal(lib.supplyItemMatchesSearch(item, "Main Street site", "bleach"), false);
});

test("supplies page wires the identity fields tolerantly, form and both card views", () => {
  const page = read(PAGE);
  for (const needle of [
    'import { buildIdentityPayload, identityValuesEntered, isMissingIdentityColumnError, identityLineParts, supplyItemMatchesSearch } from "../../../../lib/supply-item-identity";',
    'vendor: item.vendor || "",',
    'placeholder="Vendor (optional)"',
    'placeholder="SKU / item code (optional)"',
    "Stocked at (optional)",
    "identityReady",
    "Vendor, SKU and stocked-at turn on with the latest WorkTeams update.",
    "could not be saved yet: the vendor, SKU and stocked-at fields turn on with the latest WorkTeams update",
    '.select("id, name", { count: "exact" })',
    "identityLineParts(i, locationNameOf(i))",
    "supplyItemMatchesSearch(i, locationNameOf(i), search)",
    "No supplies match",
  ]) assert.ok(page.includes(needle), `page contains: ${needle}`);
  // The save ladder: extended payload first, original payload only as
  // the no-values-entered step-down.
  assert.ok(page.includes("const fullPayload = { ...payload, ...identity };"), "save builds the extended payload");
  assert.ok(page.includes("if (writeRes.error && isMissingIdentityColumnError(writeRes.error))"), "save detects the missing-column shape");
  assert.ok(page.includes("writeRes = await writeItem(payload);"), "save steps down to the original payload only on that shape with nothing entered");
  // Existing behaviour pinned: same gates, same quantity writes, same
  // delete confirm, same movement recording.
  for (const needle of [
    'canUseWithRole(company?.effectiveTier || company?.tier, "supplies", member?.role)',
    'if (!confirm(`Delete "${name}" from inventory?`)) return;',
    '.update({ quantity_on_hand: next })',
    "recordMovement",
    '.from("supply_movements")',
    '.from("supply_assignments")',
    '.from("supply_restock_requests")',
  ]) assert.ok(page.includes(needle), `page keeps: ${needle}`);
  for (const banned of ["shift_videos", "communication_book", "time_entries"])
    assert.ok(!page.includes(banned), `page stays out of: ${banned}`);
});

test("member view never loads or renders a cost, before or after 087", () => {
  const page = read(PAGE);
  const memberLoad = page.slice(page.indexOf("async function loadMemberItems"), page.indexOf("// Probes + loads"));
  assert.ok(memberLoad.length > 0, "member load exists");
  assert.ok(memberLoad.includes("vendor, sku, location_id"), "member load's top rung carries the identity columns");
  assert.ok(!memberLoad.includes("cost_per_unit"), "no member select rung ever names the cost column");
  const memberView = page.slice(page.indexOf("// ---- Member view"), page.indexOf("// ---- Manager view"));
  assert.ok(memberView.length > 0, "member view exists");
  assert.ok(!memberView.includes("cost_per_unit"), "member view renders no cost");
  assert.ok(memberView.includes("identityLineParts(i, locationNameOf(i))"), "member cards show the identity line");
});

test("inventory reads handle failures, legacy columns, and role-safe retry", async () => {
  const { runInNewContext } = await import("node:vm");
  const { isMissingIdentityColumnError } = await import("../lib/supply-item-identity.js");
  const { readSupplyRows, missingSupplyReadColumn } = await import("../lib/supply-register-read.mjs");
  const page = read(PAGE);
  const body = page.slice(page.indexOf("  async function load()"), page.indexOf("  // Unresolved locations"));
  function harness(results, isManager) {
    const calls = [], state = {}, readVersion = {current:0};
    const context = {isManager, readVersion, company:{id:"c1"}, isMissingIdentityColumnError, readSupplyRows, missingSupplyReadColumn,
      setReadState:value=>state.status=value, setItems:value=>state.items=value,
      supabase:()=>({from(table){
        assert.equal(table,"supplies");
        const query={select(columns){calls.push(columns);return query},eq(key,value){assert.equal(key,"company_id");assert.equal(value,"c1");return query},order(){return query},range(){return query},
          then(resolve,reject){return Promise.resolve().then(()=>{if(!results.length)throw Error("Unexpected query");const v=results.shift();if(v instanceof Error)throw v;return v}).then(resolve,reject)}};
        return query;
      }})
    };
    const load=runInNewContext("(function(){"+body+";return {load,loadMemberItems};})()",context);
    return {...load,calls,state,readVersion};
  }
  const ok=data=>({data,error:null,count:Array.isArray(data)?data.length:null});
  for(const manager of [true,false]){
    for(const bad of [{data:null,error:{code:"503"}},new Error("offline"),ok(null)]){
      const h=harness([bad,ok([])],manager);
      await h.load();assert.equal(h.state.status,"failed");assert.equal(h.state.items,undefined);
      assert.equal(h.calls.length,1,"no schema fallback on connectivity error");
      await h.load();assert.equal(h.state.status,"ready");assert.deepEqual(h.state.items,[]);
      if(!manager)assert.ok(h.calls.every(c=>c!=="*"&&!c.includes("cost_per_unit")));
    }
  }
  const missing={error:{code:"42703",message:"column vendor does not exist"},data:null};
  const missingCondition={error:{code:"42703",message:"column condition does not exist"},data:null};
  const h=harness([missing,missingCondition,ok([{id:"s1"}])],false);
  await h.loadMemberItems();assert.equal(h.calls.length,3);assert.equal(h.state.status,"ready");
  assert.ok(h.calls.every(c=>c!=="*"&&!c.includes("cost_per_unit")));
  const stale=harness([ok([{id:"s1"}])],true);
  const pending=stale.load();stale.readVersion.current++;await pending;
  assert.equal(stale.state.items,undefined);
  assert.match(page,/key=\{JSON\.stringify\(\[/);
  assert.match(page,/onClick=\{isManager \? load : loadMemberItems\}>Retry inventory/);
});

test("verified stock reader follows actual row caps and fails closed", async () => {
  const { readSupplyRows, missingSupplyReadColumn } = await import("../lib/supply-register-read.mjs");
  const items = Array.from({length:1501}, (_,i) => ({id:String(i)}));
  const capped = rows => () => ({ range: async (start,end) => ({
    data:rows.slice(start, Math.min(end+1,start+100)), count: rows.length, error:null,
  }) });
  assert.equal((await readSupplyRows(capped(items))).data.length,1501);
  assert.deepEqual((await readSupplyRows(capped([]))).data,[]);
  assert.ok((await readSupplyRows(capped([items[0],items[0]]))).error);
  for (const result of [
    {data:[],count:1,error:null},{data:[],count:null,error:null},
    {data:[],count:10001,error:null},{data:null,count:null,error:{code:"42501"}},
  ]) assert.equal((await readSupplyRows(()=>({range:async()=>result}))).data,null);
  assert.equal((await readSupplyRows(()=>({range:async start=>({data:[items[start]],count:start?3:2,error:null})}))).data,null);
  assert.equal(missingSupplyReadColumn({code:"42703",message:"column vendor does not exist"},["vendor"]),true);
  assert.equal(missingSupplyReadColumn({code:"42703",message:"column unrelated does not exist"},["vendor"]),false);
  assert.equal(missingSupplyReadColumn({code:"42501",message:"vendor denied"},["vendor"]),false);
});

test("item history does not report empty records after failures or out-of-order responses", async () => {
  const { runInNewContext } = await import("node:vm");
  const { readSupplyRows } = await import("../lib/supply-register-read.mjs");
  const page=read(PAGE);
  const body=page.slice(page.indexOf("  async function loadHistory"),page.indexOf("  async function setCondition"));
  const pending=[], state={}, historyVersion={current:0};
  const context={historyVersion,company:{id:"c1"},readSupplyRows,
    setHistoryState:status=>state.status=status,setHistory:history=>state.history=history,
    supabase:()=>({from(table){
      const q={select:()=>q,eq:()=>q,order:()=>q,range:()=>new Promise(resolve=>pending.push({table,resolve}))};
      return q;
    }})
  };
  const fn=runInNewContext("(function(){"+body+";return loadHistory;})()",context);
  const a=fn({id:"a"}),b=fn({id:"b"});
  assert.equal(state.status,"loading");
  for(const p of pending.slice(3))p.resolve({data:[{id:"b"}],count:1,error:null});
  await b;
  assert.equal(state.status,"ready");assert.equal(state.history.movements[0].id,"b");
  for(const p of pending.slice(0,3))p.resolve({data:[{id:"a"}],count:1,error:null});
  await a;assert.equal(state.history.movements[0].id,"b");
  const c=fn({id:"c"});
  pending[6].resolve({data:null,count:null,error:{code:"42501"}});
  for(const p of pending.slice(7))p.resolve({data:[],count:0,error:null});
  await c;assert.equal(state.status,"failed");
  assert.ok(page.includes('historyState === "ready"'));
  assert.ok(page.includes("Retry item history"));
  assert.ok(page.includes("Retry locations"));
  assert.ok(!page.includes(".limit(200)")&&!page.includes(".limit(100)"));
});
