// Owner Dec 24: public preview replaces open enrollment and purchases until
// her separate sales release. Preserve existing authorized sign-in and the
// underlying billing/account logic; test the closed server entry points.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WORKTEAMS_PUBLIC_SALES_OPEN, WORKTEAMS_PUBLIC_SALES_CLOSED_MESSAGE, WORKTEAMS_PUBLIC_REGISTRATION_OPEN } from "../lib/public-preview-release.mjs";
import { validatePublicPrices } from "../lib/public-pricing.mjs";
import { PUBLIC_TEXT } from "../lib/public-i18n.mjs";

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("public preview is explicitly closed for account creation and purchases", () => {
  assert.equal(WORKTEAMS_PUBLIC_SALES_OPEN, false);
  assert.equal(WORKTEAMS_PUBLIC_REGISTRATION_OPEN, false);
  const landing = read("components/LandingContent.js");
  assert.equal((landing.match(/href="\/signup"/g)||[]).length,1);
  assert.ok(landing.includes('t.nav.signupPreview'));
  assert.ok(!landing.includes('/signup?tier='));
  assert.ok(landing.includes('href="#features"') && landing.includes('href="#pricing"'));
  assert.ok(landing.includes('href="/login"'), "existing approved sign-in remains");
  assert.ok(landing.includes("pr.closed") && landing.includes("h.sample"));
  assert.ok(landing.includes("Temporary staffing remains closed."));
  assert.ok(landing.includes("being built on this same app, from client requests"));
  assert.ok(!landing.includes("runs on this same app"));
  for (const lang of ["en","es"]) {
    const t = PUBLIC_TEXT[lang];
    assert.ok(t.preview.text && t.hero.note && t.pricing.closed && t.final.note && t.hero.sample);
    assert.ok(!t.nav.startTrial && !t.pricing.startTrial);
  }
  assert.match(PUBLIC_TEXT.en.hero.note,/new accounts and purchases are not open/i);
  assert.match(PUBLIC_TEXT.es.hero.note,/cuentas nuevas y las compras aún no están disponibles/i);
});

test("direct public signup renders a view-only notice and skips the original enrollment component", () => {
  const signup = read("app/signup/page.js");
  const notice = signup.slice(signup.indexOf("function PreviewNotice()"), signup.indexOf("export default function SignupPage()"));
  assert.ok(notice.includes('href="/preview"') && notice.includes('href="/login"'));
  assert.ok(!/<form|<input|auth\.|fetch\(|supabase\(/.test(notice));
  assert.match(signup,/if \(WORKTEAMS_PUBLIC_REGISTRATION_OPEN\) return <EnrollmentSignupPage \/>;/);
  assert.match(signup,/return <PublicLangProvider page="signup"><PreviewNotice \/><\/PublicLangProvider>;/);
  // The old enrollment handler remains unchanged in this held component,
  // including the original friendly provider error handling.
  assert.ok(signup.includes("friendlyAuthErrorMessage(err)"));
});

for (const route of ["checkout","subscribe","change-plan","portal"]) {
  test(`${route} returns 503 before reading a request or touching any provider`, async () => {
    const source = read(`app/api/stripe/${route}/route.js`);
    const start = source.indexOf("export async function POST(req) {");
    assert.ok(start >= 0);
    const endpoint = source.slice(start).replace("export async function POST", "async function POST");
    const NextResponse = { json: (body, init) => ({body,...init}) };
    const request = new Proxy({}, {get() { throw new Error("hold must not read the request"); }});
    // No provider/client symbols are supplied. Any attempted request,
    // Stripe construction or downstream reference would fail the test.
    const POST = new Function("NextResponse","WORKTEAMS_PUBLIC_SALES_OPEN","WORKTEAMS_PUBLIC_SALES_CLOSED_MESSAGE",endpoint+"\nreturn POST;")(
      NextResponse, WORKTEAMS_PUBLIC_SALES_OPEN, WORKTEAMS_PUBLIC_SALES_CLOSED_MESSAGE);
    const result = await POST(request);
    assert.equal(result.status,503);
    assert.equal(result.headers["Cache-Control"],"no-store");
    assert.equal(result.body.error,WORKTEAMS_PUBLIC_SALES_CLOSED_MESSAGE);
  });
}

test("plans show the hold, retain in-app cancellation and do not arm old purchase selections", () => {
  const page = read("app/app/[companyId]/plans/page.js");
  assert.ok(page.includes('localStorage.getItem("workteams:chosen-tier")'));
  assert.ok(page.includes('localStorage.removeItem("workteams:chosen-tier")'));
  assert.ok(page.includes("if (WORKTEAMS_PUBLIC_SALES_OPEN && key && TIERS[key])"));
  assert.ok((page.match(/disabled=\{!WORKTEAMS_PUBLIC_SALES_OPEN \|\| busy\}/g)||[]).length === 2);
  assert.ok(page.includes("Purchases on hold") && page.includes("Plan changes on hold"));
  assert.ok(page.includes('onClick={cancelSubscription}') && page.includes('/api/stripe/cancel'));
  assert.ok(page.includes("Current price unavailable") && !page.includes('prices ? prices[key] : t.examplePrice'));
});

test("prices are never fabricated from examples or incomplete reads", () => {
  const rows = [{tier:"starter",price:30},{tier:"plus",price:"150.00"},{tier:"pro",price:225}];
  assert.deepEqual(validatePublicPrices(rows),{starter:30,plus:150,pro:225});
  assert.equal(validatePublicPrices(rows.slice(0,2)),null);
  assert.equal(validatePublicPrices([...rows,{tier:"starter",price:45}]),null);
  assert.equal(validatePublicPrices(rows.map(x=>x.tier==="pro"?{...x,price:"unknown"}:x)),null);
  assert.equal(validatePublicPrices(null),null);
});


test("direct public preview stays available to existing signed-in owners without changing home/app routing", () => {
  const page = read("app/preview/page.js");
  assert.ok(page.includes('<LandingContent homeHref="/preview" />'));
  assert.ok(!/getUser|useRouter|supabase|redirect|fetch\(/.test(page));
  const landing = read("components/LandingContent.js");
  assert.ok(landing.includes('LandingContent({ homeHref = "/" } = {})'));
  assert.ok(landing.includes('<Link href={homeHref} className="wt2-m-nav-brand">'));
});


test("customer registration is paused with a visible bilingual notice; existing sign-in and reset remain", () => {
  const page = read("app/customer-login/page.js");
  assert.ok(page.includes('if(WORKTEAMS_PUBLIC_REGISTRATION_OPEN && params.get("mode")==="create")'));
  assert.ok(page.includes('if(mode==="create" && !WORKTEAMS_PUBLIC_REGISTRATION_OPEN)'));
  assert.ok(page.indexOf('if(mode==="create" && !WORKTEAMS_PUBLIC_REGISTRATION_OPEN)') < page.indexOf('const client=supabase()'));
  assert.ok(page.includes('disabled={!WORKTEAMS_PUBLIC_REGISTRATION_OPEN}'));
  assert.ok(page.includes("Coming soon — new customer registration is paused.") && page.includes("Próximamente"));
  assert.ok(page.includes('client.auth.signInWithPassword({email:clean,password})'));
  assert.ok(page.includes('/forgot-password?source=customer'));
});
