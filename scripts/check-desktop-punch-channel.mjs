import assert from "node:assert/strict";
import fs from "node:fs";
import {
  DESKTOP_WEB_CHANNEL,
  MOBILE_APP_CHANNEL,
  locationAllowsPunchChannel,
  proofRequiredForPunchChannel,
} from "../lib/punch-channel.mjs";

assert.equal(proofRequiredForPunchChannel(MOBILE_APP_CHANNEL), true);
assert.equal(proofRequiredForPunchChannel(undefined), true, "historical/unknown punches must retain proof");
assert.equal(proofRequiredForPunchChannel(DESKTOP_WEB_CHANNEL), false);
assert.equal(locationAllowsPunchChannel({ employee_clock_mode: MOBILE_APP_CHANNEL }, DESKTOP_WEB_CHANNEL), false);
assert.equal(locationAllowsPunchChannel({ employee_clock_mode: DESKTOP_WEB_CHANNEL }, DESKTOP_WEB_CHANNEL), true);

const clockIn = fs.readFileSync(new URL("../app/api/time/clock-in/route.js", import.meta.url), "utf8");
const complete = fs.readFileSync(new URL("../app/api/time/clock-out/complete/route.js", import.meta.url), "utf8");
const page = fs.readFileSync(new URL("../app/app/[companyId]/time/page.js", import.meta.url), "utf8");
const migration = fs.readFileSync(new URL("../supabase/migrations/20261209190000_audited_desktop_punch_channel.sql", import.meta.url), "utf8");

assert.match(clockIn, /locationAllowsPunchChannel\(location, punchChannel\)/, "server must authorize channel from employer site policy");
assert.match(clockIn, /punch_channel: punchChannel/, "clock-in must persist the audited channel");
assert.match(complete, /entry\.punch_channel !== "desktop_web"/, "clock-out must use persisted channel and protect unknown historical rows");
assert.doesNotMatch(complete, /punchChannel.*req\.json/, "clock-out must not trust a client channel override");
assert.match(page, /Company computer time clock:/, "desktop clock must display the proof notice");
assert.match(migration, /default 'mobile_app'/, "historical rows must remain proof-protected");

console.log("Desktop punch channel regression checks passed.");
