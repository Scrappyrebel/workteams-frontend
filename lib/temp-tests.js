// Skills-test library + records for the temp staffing service.
//
// MODEL (Wendy, 2026-11-07): test-to-place, not train-to-place. A temp
// passes the tests their line of work requires BEFORE they can be
// assigned to it; fail = no placement, and the agency does not do
// on-site training to make up a failed test.
//
// STORAGE (migration 096, run 2026-11-07): the system of record is
// the temp_test_records table — one row per recorded result, with
// who recorded it, an optional expiry, and a certificate reference.
// All new writes go there.
//
// LEGACY READS: results recorded before the table landed ride the
// temp_member_skills table in an encoded tag form:
//   test:<testKey>:pass | test:<testKey>:fail
//   score:<testKey>:<number>   (sibling row)
// Those records are still honored. Readers merge both sources and
// the LATEST created_at for a test wins, so nothing recorded before
// the table existed vanishes. Test tags are reserved — the free-form
// skill box rejects them, and the skill-tag displays filter them out
// (the Skills Tests panel is where they belong).
//
// Validity: a recorded pass WITH an expires_at stops satisfying the
// placement gate once that date passes — a lapsed credential is not a
// credential (Group C2, 2026-12-01). Passes recorded without an
// expiry never lapse here; retake rules are agency policy.

export const TEST_TAG_PREFIX = "test:";
export const SCORE_TAG_PREFIX = "score:";

export function isTestTag(skill) {
  return (
    typeof skill === "string" &&
    (skill.startsWith(TEST_TAG_PREFIX) || skill.startsWith(SCORE_TAG_PREFIX))
  );
}

export function testTag(testKey, passed) {
  return `${TEST_TAG_PREFIX}${testKey}:${passed ? "pass" : "fail"}`;
}

export function scoreTag(testKey, score) {
  return `${SCORE_TAG_PREFIX}${testKey}:${score}`;
}

// The library. `requiredIn` lists the staffing lanes where the test
// is a hard gate. `scoreKind`: "percent" (0–100) or "wpm" (typing).
export const TEST_LIBRARY = [
  // ---- Office / administrative ----
  {
    key: "office-excel",
    lane: "office",
    label: "Microsoft Excel proficiency",
    scoreKind: "percent",
    requiredIn: ["office"],
    note: "Offices expect a temp to arrive already knowing Excel. Typical agency pass marks run 70–80%; the agency sets its own cut.",
  },
  {
    key: "office-word",
    lane: "office",
    label: "Microsoft Word proficiency",
    scoreKind: "percent",
    requiredIn: ["office"],
    note: "Documents, formatting, mail merge basics — the everyday office tools.",
  },
  {
    key: "office-typing",
    lane: "office",
    label: "Typing test",
    scoreKind: "wpm",
    requiredIn: [],
    note: "40 words per minute is the documented federal-clerk anchor; 35–50 wpm is the common office range. Record the score; the client sets the floor.",
  },
  // ---- Factory / manufacturing — the safety gate (required for EVERY factory temp) ----
  {
    key: "factory-osha",
    lane: "manufacturing",
    label: "OSHA general safety test",
    scoreKind: "percent",
    requiredIn: ["manufacturing"],
    safetyGate: true,
    note: "General workplace safety knowledge. No factory placement without a pass — no exceptions.",
  },
  {
    key: "factory-hazcom",
    lane: "manufacturing",
    label: "Chemical safety / HazCom test",
    scoreKind: "percent",
    requiredIn: ["manufacturing"],
    safetyGate: true,
    note: "Labels, pictograms, safety data sheets, and the worker's right to know. The host still owes site-specific chemical training on its own chemicals. Content follows OSHA's revised Hazard Communication standard (aligned to GHS Revision 7, effective May 19, 2026); training on the new label elements and SDS format was due by November 20, 2026.",
  },
  {
    key: "factory-loto",
    lane: "manufacturing",
    label: "Lockout/tagout test (affected level)",
    scoreKind: "percent",
    requiredIn: ["manufacturing"],
    safetyGate: true,
    note: "Recognize locks and tags, know the prohibition on restarting or removing them. Machine-specific authorized-level training can only be given by the host, on its own equipment.",
  },
  // ---- Factory — forklift, TWO-STATE record ----
  {
    key: "forklift-instruction",
    lane: "manufacturing",
    label: "Forklift — agency instruction (video + written test)",
    scoreKind: "percent",
    requiredIn: [],
    forkliftState: "instruction",
    note: "This is only the classroom part of OSHA's rule (29 CFR 1910.178). It is a pre-screen, never a certification by itself.",
  },
  {
    key: "forklift-host-eval",
    lane: "manufacturing",
    label: "Forklift — host workplace evaluation",
    scoreKind: null,
    requiredIn: [],
    forkliftState: "hostEval",
    note: "The host watches the operator actually drive in its workplace. Only when this is done is the operator fully certified under OSHA's rule.",
  },
  // ---- Factory — aptitude (per job, not universal) ----
  {
    key: "factory-sorting",
    lane: "manufacturing",
    label: "Sorting / accuracy test",
    scoreKind: "percent",
    requiredIn: [],
    note: "Sorting, labeling and SKU accuracy for warehouse and production work.",
  },
  {
    key: "factory-piecework",
    lane: "manufacturing",
    label: "Piecework pace test",
    scoreKind: "percent",
    requiredIn: [],
    note: "Pace and consistency on simulated production work.",
  },
  // ---- Cleaning / janitorial — screening + the safety battery ----
  // (Group C2, 2026-12-01: the research is explicit that janitorial
  // placements carry real chemical and exposure hazards, so cleaning
  // gets a battery at the same depth as the factory gate. The
  // screening record stays — reliability screening PLUS the battery.)
  {
    key: "cleaning-screening",
    lane: "cleaning",
    label: "Cleaning screening record",
    scoreKind: null,
    requiredIn: ["cleaning"],
    note: "Interview, references, and reliability screening covered.",
  },
  {
    key: "cleaning-hazcom",
    lane: "cleaning",
    label: "Chemical safety / HazCom test (cleaning)",
    scoreKind: "percent",
    requiredIn: ["cleaning"],
    safetyGate: true,
    note: "Labels, pictograms, safety data sheets, dilution control, and never mixing chemicals. Content follows OSHA's revised Hazard Communication standard (GHS Revision 7, effective May 19, 2026). The host still owes training on the actual products at its site.",
  },
  {
    key: "cleaning-bbp",
    lane: "cleaning",
    label: "Bloodborne pathogens test",
    scoreKind: "percent",
    requiredIn: ["cleaning"],
    safetyGate: true,
    note: "Required where the work includes restrooms, trash, or sharps exposure (29 CFR 1910.1030): exposure control, safe sharps handling, and what to do after an exposure incident.",
  },
  {
    key: "cleaning-ppe",
    lane: "cleaning",
    label: "PPE and safe work practices test",
    scoreKind: "percent",
    requiredIn: ["cleaning"],
    safetyGate: true,
    note: "Gloves and eye protection, wet-floor control, ladder basics, and reporting hazards the same shift.",
  },
  {
    key: "cleaning-methods",
    lane: "cleaning",
    label: "Cleaning methods test — clean, sanitize, disinfect",
    scoreKind: "percent",
    requiredIn: ["cleaning"],
    note: "The difference between cleaning, sanitizing and disinfecting, dwell/contact times, and cross-contamination control (cloth and mop discipline).",
  },
  {
    key: "cleaning-equipment",
    lane: "cleaning",
    label: "Equipment basics test",
    scoreKind: "percent",
    requiredIn: [],
    note: "Vacuums, floor machines and chemical dispensers — record a pass where the client site uses powered equipment.",
  },
];

export const TEST_BY_KEY = Object.fromEntries(TEST_LIBRARY.map((t) => [t.key, t]));

export function requiredTestsForLane(lane) {
  return TEST_LIBRARY.filter((t) => (t.requiredIn || []).includes(lane));
}

// Parse one worker's skill rows into test records:
// { [testKey]: { passed, date, score, at } } — latest row wins per key.
// `at` is the full created_at timestamp, kept so records from
// different sources can be merged by recency (see mergeTestRecords).
export function testRecordsFromSkills(skillRows) {
  const records = {};
  const scores = {};
  const sorted = [...(skillRows || [])].sort((a, b) =>
    String(a.created_at || "").localeCompare(String(b.created_at || ""))
  );
  for (const row of sorted) {
    const s = row.skill || "";
    if (s.startsWith(TEST_TAG_PREFIX)) {
      const rest = s.slice(TEST_TAG_PREFIX.length);
      const idx = rest.lastIndexOf(":");
      if (idx > 0) {
        const key = rest.slice(0, idx);
        const result = rest.slice(idx + 1);
        if (TEST_BY_KEY[key] && (result === "pass" || result === "fail")) {
          records[key] = {
            passed: result === "pass",
            date: (row.created_at || "").slice(0, 10) || null,
            at: row.created_at || null,
          };
        }
      }
    } else if (s.startsWith(SCORE_TAG_PREFIX)) {
      const rest = s.slice(SCORE_TAG_PREFIX.length);
      const idx = rest.lastIndexOf(":");
      if (idx > 0) {
        const key = rest.slice(0, idx);
        const val = parseFloat(rest.slice(idx + 1));
        if (TEST_BY_KEY[key] && Number.isFinite(val)) scores[key] = val;
      }
    }
  }
  for (const [key, val] of Object.entries(scores)) {
    if (records[key]) records[key].score = val;
  }
  return records;
}

// Parse one worker's temp_test_records rows (migration 096) into the
// same record shape as testRecordsFromSkills — latest row wins per
// test. Unknown test keys are ignored, matching the tag parser.
export function testRecordsFromTableRows(tableRows) {
  const records = {};
  const sorted = [...(tableRows || [])].sort((a, b) =>
    String(a.created_at || "").localeCompare(String(b.created_at || ""))
  );
  for (const row of sorted) {
    if (!TEST_BY_KEY[row.test_key]) continue;
    const score = row.score == null ? null : Number(row.score);
    records[row.test_key] = {
      passed: row.passed === true,
      date: (row.created_at || "").slice(0, 10) || null,
      score: Number.isFinite(score) ? score : null,
      at: row.created_at || null,
      expiresAt: row.expires_at || null,
    };
  }
  return records;
}

// Merge record maps from several sources (legacy skill tags +
// temp_test_records). Per test, the record with the LATEST created_at
// wins; on an exact tie the later source in the argument list wins,
// so callers pass the table records last — the table is the system
// of record.
export function mergeTestRecords(...sources) {
  const merged = {};
  for (const source of sources) {
    for (const [key, rec] of Object.entries(source || {})) {
      const cur = merged[key];
      if (!cur || String(rec.at || rec.date || "") >= String(cur.at || cur.date || "")) {
        merged[key] = rec;
      }
    }
  }
  return merged;
}

// Gate check: can this worker be assigned to a job in `lane`?
// Returns { assignable: boolean, missing: [test,...] }. A pass whose
// expiresAt is before `today` counts as missing, flagged
// expired: true on the missing entry — the record is still on the
// worker's file; it just no longer places them.
export function laneGateStatus(records, lane, today) {
  const t = today || new Date().toISOString().slice(0, 10);
  const missing = [];
  for (const test of requiredTestsForLane(lane)) {
    const rec = records[test.key];
    if (!rec?.passed) {
      missing.push(test);
    } else if (rec.expiresAt && rec.expiresAt < t) {
      missing.push({ ...test, expired: true, expiredOn: rec.expiresAt });
    }
  }
  return { assignable: missing.length === 0, missing };
}

// Credential watch: passed records carrying an expiry that is past,
// or lands within `withinDays`. Drives the pool's expiry strip.
export function credentialAlerts(records, today, withinDays = 30) {
  const t = today || new Date().toISOString().slice(0, 10);
  const out = [];
  for (const test of TEST_LIBRARY) {
    const rec = records[test.key];
    if (!rec?.passed || !rec.expiresAt) continue;
    const daysLeft = Math.round(
      (Date.parse(rec.expiresAt) - Date.parse(t)) / 86_400_000
    );
    if (daysLeft <= withinDays) {
      out.push({ key: test.key, label: test.label, expiresAt: rec.expiresAt, daysLeft });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

// Forklift honesty: two states, never blurred.
// "none" | "instruction" (pre-screen passed — NOT certified) | "certified"
export function forkliftStatus(records) {
  const instruction = !!records["forklift-instruction"]?.passed;
  const hostEval = !!records["forklift-host-eval"]?.passed;
  if (instruction && hostEval) return "certified";
  if (instruction) return "instruction";
  return "none";
}

export const FORKLIFT_STATUS_LABELS = {
  none: "No forklift record",
  instruction: "Agency instruction passed — pre-screen only, NOT certified",
  certified: "Certified — agency instruction + host workplace evaluation on file",
};

// What a client company may see: test name, result, date, score.
// Never item-level answers (none are stored), never other workers.
export function clientTestSummary(records) {
  return TEST_LIBRARY.filter((t) => records[t.key]).map((t) => ({
    label: t.label,
    passed: records[t.key].passed,
    date: records[t.key].date,
    score: records[t.key].score ?? null,
    scoreKind: t.scoreKind,
  }));
}
