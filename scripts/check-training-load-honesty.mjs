import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lib = readFileSync("lib/training-catalog-reads.js", "utf8");
const course = readFileSync("app/app/[companyId]/training/[slug]/page.js", "utf8");

assert.ok(lib.includes("if (courseError) throw new Error"), "course read errors must be surfaced");
assert.ok(lib.includes("if (stepsError) throw new Error"), "step-list read errors must be surfaced");
assert.ok(lib.includes('if (error) throw new Error("Could not load your training enrollment.")'), "enrollment read errors must be surfaced");
assert.ok(lib.includes("has no steps yet"), "courses without steps must fail closed");
assert.ok(course.includes("const [loadError, setLoadError]"), "course page needs a load-error state");
assert.ok(course.includes("Could not load your training progress."), "course progress read errors must be surfaced");
assert.ok(course.includes("Your training progress is missing."), "missing enrollment progress must fail closed");
assert.ok(course.includes("This training course could not be found."), "course not-found state must be distinct from loading");
assert.ok(course.includes("onClick={() => void load()}"), "course page needs a retry action");

const step = readFileSync("app/app/[companyId]/training/[slug]/step/[n]/page.js", "utf8");
for (const marker of ["Could not load this lesson.", "Could not load the practical checklist.", "Could not load the manager approval status.", "Could not load the certification status.", "This exam has no questions yet.", "lessons.length === 0", "items.length > 0", "StepDetails key=", "if (!loaded)", "if (examError)"]) assert.ok(step.includes(marker), marker);
const writes = readFileSync("lib/training.js", "utf8");
for (const marker of ["if (progressError) throw", "if (currentError) throw", "Could not save this training step.", "Could not unlock the next training step.", "Could not update your training progress."]) assert.ok(writes.includes(marker), marker);
assert.ok(course.includes("p.length !== d.steps.length"));
assert.ok(course.includes("await load();"));
console.log("Training load honesty guard passed.");
