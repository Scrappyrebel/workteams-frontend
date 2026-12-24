// Actual route execution with synthetic provider and auth stubs, no network.
// Also exercises the exact client response validator before rendering.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const route = readFileSync("app/api/admin/sales/route.js", "utf8");
const page = readFileSync("app/app/[companyId]/sales/page.js", "utf8");
const TIER_ORDER = ["starter", "plus", "pro"];
const tiers = TIER_ORDER.map(tier => ({ tier, stripe_price_id: "price_" + tier }));
const empty = () => ({ data: [], has_more: false });
const items = (...data) => ({ data, has_more: false, total_count: data.length });
const item = (tier="starter", extra={}) => ({
  quantity: 1, price: { id: "price_" + tier, livemode: true, currency: "usd",
    type: "recurring", billing_scheme: "per_unit", transform_quantity: null, unit_amount: 3000,
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed" }, ...extra }
});
const sub = (id, tier="starter", overrides={}) => ({
  id: "sub_" + id, status: "active", livemode: true, currency: "usd",
  items: items(item(tier)), customer: "SECRET_CUSTOMER_ID", ...overrides
});
const line = (tier="starter", overrides={}) => ({
  pricing: { type: "price_details", price_details: { price: "price_" + tier } },
  parent: { type: "subscription_item_details", subscription_item_details: { proration: false } },
  currency: "usd", amount: 3000, ...overrides
});
const inv = (id, tier="starter", overrides={}) => ({
  id: "in_" + id, status: "paid", livemode: true, currency: "usd", amount_paid: 3000, total: 3000,
  starting_balance: 0, amount_remaining: 0, created: 1700000000,
  status_transitions: { paid_at: 1700086400 }, lines: items(line(tier)),
  customer_email: "PRIVATE@example.test", customer_name: "PRIVATE", ...overrides
});
async function run(options={}) {
  const calls = [];
  const opts = { key: "sk_live_FAKE", ownerEmail: "owner@example.test", userEmail: "owner@example.test",
    token: "fake-token", rate: true, rows: tiers, count: tiers.length,
    subscriptions: () => empty(), invoices: empty(), ...options };
  const mock = {
    NextResponse: { json: (body, opts={}) => ({ status: opts.status || 200, body, headers: opts.headers }) },
    checkRateLimit: () => ({ ok: opts.rate }), clientIp: () => "fake-ip",
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: "fake-url", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service", STRIPE_SECRET_KEY: opts.key, PRODUCT_OWNER_EMAIL: opts.ownerEmail } },
    console: { error: (...args) => calls.push(["error", args.map(String)]) },
    createClient: (_,key) => key === "anon" ? { auth: { getUser: async () => ({ data: { user: { email: opts.userEmail } } }) } } : {
      from: table => { assert.equal(table, "product_tiers"); return {
        select: async (fields, args) => { calls.push(["tiers", fields, args]); return { data: opts.rows, error: opts.tierError, count: opts.count }; }
      }; }
    },
    Stripe: class { constructor(key) {
      assert.equal(key, opts.key);
      this.subscriptions = { list: async args => { calls.push(["subs", args]); return opts.subscriptions(args); } };
      this.invoices = { list: async args => { calls.push(["invoices", args]); return opts.invoices; } };
    } },
  };
  const stripped = route.replace(/^import .*;\s*$/gm, "").replace(/export (const|async function)/g, "$1");
  const GET = vm.runInNewContext(stripped + "\nGET", mock);
  const res = await GET({ headers: { get: () => opts.token ? "Bearer " + opts.token : "" } });
  return { ...JSON.parse(JSON.stringify(res)), calls };
}
const assertNoReads = r => assert(!r.calls.some(([k]) => ["subs","invoices","tiers"].includes(k)));
const assertNoProviderReads = r => assert(!r.calls.some(([k]) => ["subs","invoices"].includes(k)));
const js = page.slice(page.indexOf("const TIER_ORDER"), page.indexOf("export default"));
let validate;
try { validate = vm.runInNewContext(js + "\nreportValid"); } catch { validate = () => false; }
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("PASS " + name); }
  catch(e) { failed++; console.error("FAIL " + name + ": " + e.message); }
}

await test("missing auth 401; no service or provider reads", async () => { const r=await run({token:""}); assert.equal(r.status,401); assertNoReads(r); });
await test("non-owner 403; no service or provider reads", async () => { const r=await run({userEmail:"other@example.test"}); assert.equal(r.status,403); assertNoReads(r); });
await test("rate limit 429; no service or provider reads", async () => { const r=await run({rate:false}); assert.equal(r.status,429); assertNoReads(r); });
await test("missing Stripe key 503", async () => { const r=await run({key:""}); assert.equal(r.status,503); assertNoReads(r); });
await test("unconfigured owner fails closed", async () => { const r=await run({ownerEmail:""}); assert.equal(r.status,500); assertNoReads(r); });
await test("unverified key mode fails closed", async () => { const r=await run({key:"fake"}); assert.equal(r.status,503); assertNoReads(r); });
await test("failed mapping read, partial count, missing tier and duplicate price fail closed", async () => {
  for (const opt of [{tierError:{message:"PRIVATE"}},{count:4},{rows:tiers.slice(0,2),count:2},
    {rows:[tiers[0],tiers[1],{...tiers[2],stripe_price_id:tiers[0].stripe_price_id}]},
    {rows:[tiers[0],tiers[0],tiers[2]]}]) {
    const r=await run(opt); assert.equal(r.status,503); assertNoProviderReads(r);
  }
});
await test("three exact price-filtered queries, no cache, scoped zero not customer count", async () => {
  const r=await run(); assert.equal(r.status,200); assert.equal(r.body.totalActive,0); assert.equal(r.body.sourceMode,"live");
  assert.equal(r.headers["Cache-Control"],"private, no-store");
  assert.deepEqual(r.calls.filter(x=>x[0]==="subs").map(x=>x[1].price),tiers.map(x=>x.stripe_price_id));
  assert(r.calls.filter(x=>x[0]==="subs").every(x=>x[1].status==="active"));
});
await test("monthly, multi-month and annual quantity math counts subscriptions once", async () => {
  const r=await run({subscriptions: a=>({has_more:false,data:
    a.price==="price_starter"?[sub("a")]:
    a.price==="price_plus"?[sub("b","plus",{items:items({...item("plus",{unit_amount:12000,recurring:{interval:"month", interval_count:3,usage_type:"licensed"}}), quantity:2})})]:
    [sub("c","pro",{items:items(item("pro",{unit_amount:24000,recurring:{interval:"year",interval_count:2,usage_type:"licensed"}}))})]})});
  assert.equal(r.status,200); assert.equal(r.body.totalActive,3); assert.equal(r.body.mrr,120);
  assert.equal(r.body.byTier.plus.count,1); assert.equal(r.body.byTier.pro.mrr,10);
  assert(!JSON.stringify(r.body).includes("SECRET_CUSTOMER_ID")); assert(validate(r.body));
});
await test("unmapped, mixed, incomplete, wrong currency, metered and invalid quantity excluded", async () => {
  const data = [
    sub("x","unrelated"),
    sub("y","starter",{items:items(item(),item("unrelated"))}),
    sub("z","starter",{items:{...items(item()),has_more:true}}),
    sub("n","starter",{items:{...items(item()),total_count:2}}),
    sub("c","starter",{currency:"eur"}),
    sub("q","starter",{items:items({...item(),quantity:0})}),
    sub("m","starter",{items:items(item("starter",{recurring:{interval:"month",interval_count:1,usage_type:"metered"}}))}),
    sub("t","starter",{status:"trialing"}),
    sub("w","starter",{items:items(item("starter",{currency:"eur"}))}),
    sub("o","starter",{items:items(item("starter",{billing_scheme:"tiered"}))}),
    sub("p","starter",{items:items(item("starter",{transform_quantity:{divide_by:2}}))}),
    sub("mode","starter",{livemode:false}),
  ];
  const r=await run({subscriptions:a=> a.price==="price_starter"?{data,has_more:false}:empty()});
  assert.equal(r.status,200); assert.equal(r.body.totalActive,0); assert.equal(r.body.mrr,0); assert.equal(r.body.excluded,data.length);
});
await test("provider-wide baseline includes unrelated active subscriptions, repaired report does not",async()=>{
  const all=[sub("own"),sub("other","unrelated",{items:items(item("unrelated",{unit_amount:99000}))})];
  const r=await run({subscriptions:a=>({data:a.price?all.filter(s=>s.items.data.some(it=>it.price.id===a.price)):all,has_more:false})});
  assert.equal(r.status,200); assert.equal(r.body.totalActive,1); assert.equal(r.body.mrr,30);
  assert.equal(r.body.byTier.unknown,undefined);
});
await test("same subscription returned across prices is removed, not double counted", async () => {
  const r=await run({subscriptions:a=> a.price==="price_pro"?empty():{data:[sub("dup",a.price.slice(6))],has_more:false}});
  assert.equal(r.status,200); assert.equal(r.body.totalActive,0); assert.equal(r.body.excluded,1);
});
await test("second page uses exact cursor and includes matching record", async () => {
  const r=await run({subscriptions:a=> a.price!=="price_starter"?empty():a.starting_after?{data:[sub("2")],has_more:false}:{data:[sub("1")],has_more:true}});
  assert.equal(r.status,200); assert.equal(r.body.totalActive,2); assert.equal(r.body.capped,false);
  assert(r.calls.some(x=>x[0]==="subs"&&x[1].starting_after==="sub_1"));
});
await test("bounded scan advertises unfinished scope", async () => {
  let p=0; const r=await run({subscriptions:a=>a.price==="price_starter"?{data:[sub(String(++p))],has_more:true}:empty()});
  assert.equal(r.status,200); assert.equal(p,3); assert.equal(r.body.totalActive,3); assert.equal(r.body.capped,true);
});
await test("duplicate cursor or invalid page fails instead of showing false zero", async () => {
  for(const subscriptions of [()=>({data:[],has_more:true}),()=>({data:[]}),()=>({data:[sub("same")],has_more:true})]){
    const r=await run({subscriptions}); assert.equal(r.status,500); assert.equal(r.body.totalActive,undefined);
  }
});
await test("test mode explicit even when no records",async()=>{const r=await run({key:"sk_test_FAKE"});assert.equal(r.status,200);assert.equal(r.body.sourceMode,"test");assert(validate(r.body));});
await test("paid-status records accept modern and legacy line shapes; paid-time date, no identity",async()=>{
  const legacy=line("plus",{pricing:null,parent:null,type:"subscription",price:{id:"price_plus"},proration:false});
  const r=await run({invoices:{has_more:false,data:[inv("one"),inv("two","plus",{lines:items(legacy)})]}});
  assert.equal(r.status,200); assert.equal(r.body.recent.length,2); assert.equal(r.body.recent[0].date,"2023-11-15");
  assert.deepEqual(r.body.recent.map(x=>x.tier),["starter","plus"]);assert(!JSON.stringify(r.body).includes("PRIVATE"));
  assert.deepEqual(JSON.parse(JSON.stringify(r.calls.find(x=>x[0]==="invoices")[1])),{limit:25,status:"paid"});
});
await test("unrelated, mixed, truncated, proration, zero, prior balance, wrong currency and conflict invoices not attributed",async()=>{
  const data=[
    inv("other","unrelated"),
    inv("mixed","starter",{lines:items(line(),line("unrelated"))}),
    inv("truncated","starter",{lines:{...items(line()),has_more:true}}),
    inv("proration","starter",{lines:items(line("starter",{parent:{type:"subscription_item_details",subscription_item_details:{proration:true}}}))}),
    inv("zero","starter",{amount_paid:0,total:0}),
    inv("balance","starter",{starting_balance:1000}),
    inv("currency","starter",{currency:"eur"}),
    inv("conflict","starter",{lines:items(line("starter",{price:{id:"price_plus"}}))}),
    inv("mismatch","starter",{amount_paid:4500,total:4500}),
    inv("notpaid","starter",{status:"open"}),
    inv("date","starter",{status_transitions:{paid_at:null}}),
    inv("mode","starter",{livemode:false}),
    inv("badtotal","starter",{total:4000}),
    inv("unknownline","starter",{lines:items(line("starter",{parent:{type:"invoice_item_details"}}))})
  ]; const r=await run({invoices:{data,has_more:true}});
  assert.equal(r.status,200);assert.equal(r.body.recent.length,0);
});
await test("duplicate or malformed invoice list fails closed",async()=>{
  for(const invoices of [{data:[inv("same"),inv("same")],has_more:false},{data:[],has_more:true},{data:[]}]) {
    const r=await run({invoices}); assert.equal(r.status,500);
  }
});
await test("provider errors do not expose customer identities or raw errors",async()=>{
  const r=await run({subscriptions:()=>{throw Error("PRIVATE@example.test");}});
  assert.equal(r.status,500);assert(!JSON.stringify(r).includes("PRIVATE@example.test"));
});
await test("client rejects missing, invalid, contradictory or nonfinite report payloads",async()=>{
  const r=await run();assert(validate(r.body));assert(!validate({}));assert(!validate({...r.body,mrr:NaN}));
  assert(!validate({...r.body,totalActive:1}));assert(!validate({...r.body,recent:[{status:"paid",amount:"30",tier:"starter",date:"2026-12-24"}]}));
  assert(!validate({...r.body,byTier:null})); assert(!validate({...r.body,sourceMode:"unknown"}));
});
await test("client copy explicitly limits mode, scope and payment evidence; owner remains server gated",async()=>{
  assert(route.includes("auth.getUser()") && route.includes("PRODUCT_OWNER_EMAIL is not configured") && route.includes("checkRateLimit"));
  assert(!route.includes("customer_email")&&!route.includes("customer_name"));
  assert(page.includes("Test-mode data only")&&page.includes("Report incomplete")&&page.includes("MONTHLY LIST-PRICE ESTIMATE"));
  assert(page.includes("No matching invoice records in the checked sample")&&page.includes("not confirmed settlements")&&!page.includes("No payments yet."));
  assert(page.includes("isProductOwner()")&&page.includes("reportValid(json)"));
});
console.log(`${passed} passed, ${failed} failed`);
if(failed)process.exit(1);
