import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lib = readFileSync("lib/training.js", "utf8");
const course = readFileSync("app/app/[companyId]/training/[slug]/page.js", "utf8");
const step = readFileSync("app/app/[companyId]/training/[slug]/step/[n]/page.js", "utf8");

assert.ok(lib.includes("if (courseError) throw new Error"), "course read errors must be surfaced");
assert.ok(lib.includes("if (stepsError) throw new Error"), "step-list read errors must be surfaced");
assert.ok(lib.includes('if (error) throw new Error("Could not load your training enrollment.")'), "enrollment read errors must be surfaced");
assert.ok(lib.includes("has no steps yet"), "courses without steps must fail closed");
assert.ok(lib.includes("Could not create the training progress record."), "enrollment progress write errors must be surfaced");
assert.ok(course.includes("const [loadError, setLoadError]"), "course page needs a load-error state");
assert.ok(course.includes("Could not load your training progress."), "course progress read errors must be surfaced");
assert.ok(course.includes("Your training progress is missing."), "missing enrollment progress must fail closed");
assert.ok(course.includes("This training course could not be found."), "course not-found state must be distinct from loading");
assert.ok(course.includes("onClick={() => void load()}"), "course page needs a retry action");
assert.ok(step.includes("Start this course from the Training Center"), "step page must not spin forever for an unenrolled member");
assert.ok(step.includes("This lesson has no content yet. Do not mark it complete"), "empty lessons must not be completable");
assert.ok(step.includes("Could not load this lesson."), "lesson read errors must be surfaced");
assert.ok(step.includes("This exam has no questions yet"), "empty exams must not be presented as ready");
assert.ok(step.includes("This course has no practical checklist yet. Do not mark it complete"), "empty practicals must not be completable");
assert.ok(step.includes("Could not load the practical checklist."), "practical read errors must be surfaced");
assert.ok(step.includes("Could not load the manager approval status."), "approval read errors must be surfaced");
assert.ok(step.includes("Could not load the certification status."), "certification read errors must be surfaced");
assert.ok(step.includes("disabled={busy || !loaded || !!loadError || lessons.length === 0}"), "lesson completion must fail closed");
assert.ok(step.includes("disabled={busy || !allChecked}"), "practical completion remains checklist-gated");

console.log("Training load honesty guard passed.");
