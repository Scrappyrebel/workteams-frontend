-- WorkTeams additional training catalog: national defaults, no company-specific data.
-- Optional seed: run only after separate owner/release approval and migration 021.
-- Insert-only on natural keys. Existing course content, question keys and employee
-- enrollment/progress/evidence/approval records are never deleted or changed.
-- This seed is separate from the existing 15-course refresh; it is not a migration.
BEGIN;


-- Inventory, Receiving & Equipment Accountability
INSERT INTO public.training_courses (slug,title,description,category,department,sort_order,estimated_hours,recert_months)
VALUES ('inventory-stock-control','Inventory, Receiving & Equipment Accountability','Inventory planning, unit consistency, stock discrepancies, equipment checkout, restock requests, and manager reconciliation for cleaning operations.','business','Operations',18,4,12)
ON CONFLICT (slug) DO NOTHING;

WITH v(step_number,step_key,title,description) AS (VALUES
(1,'reading','Reading — foundation to advanced','Study the procedures and vocabulary at beginner, intermediate and advanced levels.'),
(2,'visual','Visual reinforcement','Review the workflow and compare states.'),
(3,'worked_example','Worked examples','Follow fictional realistic records from start to finish.'),
(4,'guided_practice','Guided practice and answer key','Solve the exercises before consulting explanations.'),
(5,'simulator','Decision scenarios','Choose an action and compare the rationale.'),
(6,'written_exam','Written exam','Randomized written questions, 80% to pass.'),
(7,'scenario_exam','Scenario exam','Apply the procedure to sample situations, 80% to pass.'),
(8,'practical_final','Supervised practical','Demonstrate the skills against the checklist with authorized supervision.'),
(9,'evidence','Practice evidence','Submit approved non-sensitive practice evidence through the Academy.'),
(10,'approval','Manager review','An authorized manager reviews the submitted training records.'),
(11,'recertification','Recertification','Review updated instructions, practice and renew before expiry.')
)
INSERT INTO public.training_steps(course_id,step_number,step_key,title,description)
SELECT c.id,v.step_number,v.step_key,v.title,v.description FROM public.training_courses c CROSS JOIN v WHERE c.slug='inventory-stock-control'
ON CONFLICT(course_id,step_number) DO NOTHING;

WITH v(step_number,sort_order,kind,title,body,media_svg) AS (VALUES
(1,1,'reading','Stock identity and source of truth','BEGINNER — Know what you are counting. The inventory register is the stored quantity, not a promise that the physical shelf matches. For each item identify its exact name, SKU or internal identifier, unit, stocked-at location and condition. Distinguish an unopened case from the individual units inside it; use the same recorded unit for counting and adjustment. Do not substitute one product or location for another because the names look alike.

Open Inventory from the company workspace. Search for the exact item and confirm the stocked-at location before recording a count. Employees can view available information and request restock; only authorized managers use stock adjustments and cost fields. When the register fails to load, stop relying on the count, retry, and report the failure. Do not invent a zero or create a second item to work around a failed read.

CHECK YOURSELF: Two shelves both contain blue gloves, different sizes. Are they one count? No. Match item identity, size and location first.',NULL::text),
(1,2,'reading','Receiving, counting and discrepancies','INTERMEDIATE — Prepare a count sheet with item, unit, expected quantity and count time. Count one location at a time; record the physical count separately from what the app says. A discrepancy is physical minus recorded: positive means more found, negative means less found. Count again with another authorized person if the difference is material. Check recent receiving, withdrawals, transfers or returns before deciding why a variance exists.

When a delivery arrives, compare the packing record and the actual accepted quantity. Write down short, excess, damaged or unverified items separately. Do not record a promised shipment or unaccepted items as received. A manager decides whether and how to update the register after verifying the records; employees can submit a restock or discrepancy report. Keep original documentation only in approved company storage.

The movement history makes the adjustment understandable. Record the actual reason, not a guess or a generic word such as ''fixed''. If the movement or history cannot be verified, do not claim it is empty.',NULL::text),
(1,3,'reading','Reorder planning and controlled equipment','ADVANCED — A planning threshold is a trigger to review purchasing, not authorization to buy. Estimate demand from comparable, verified periods in consistent units. A simple planning point is expected usage during lead time plus a company-approved buffer. Check existing requests, authorized outstanding orders and available stock before asking for a purchase. Do not count the same incoming stock twice.

Equipment is separate from consumable stock. Confirm asset identity, current condition, who has it and whether it is already checked out. Document a handoff and expected return only through the approved workflow. At return, compare condition and identify missing accessories; report a discrepancy without guessing blame. Do not place damaged or unverified equipment into service. Refer to the manufacturer''s instructions and company procedures for handling concerns. This lesson is not equipment-operation authorization.

A repeat shortage might mean the unit is wrong, the shelf location is unclear, or consumption changed. Review records and test one process improvement; do not change quantities simply to make the dashboard look better.',NULL::text),
(2,1,'visual','Visual workflow: count to resolution','Read the diagram left to right. IDENTIFY the item and unit; COUNT the actual shelf; COMPARE the physical and recorded totals; REVIEW the difference and source records; RECORD the approved outcome. A missing read pauses the chain. This is a sequence for planning and documentation, never a replacement for the inventory action or manager authorization.','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 90" role="img" aria-label="Five-step workflow"><rect x="10" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="68" y="47" text-anchor="middle" font-size="13" fill="#173740">Identify</text><path d="M 127 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="145" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="203" y="47" text-anchor="middle" font-size="13" fill="#173740">Count</text><path d="M 262 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="280" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="338" y="47" text-anchor="middle" font-size="13" fill="#173740">Compare</text><path d="M 397 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="415" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="473" y="47" text-anchor="middle" font-size="13" fill="#173740">Review</text><path d="M 532 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="550" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="608" y="47" text-anchor="middle" font-size="13" fill="#173740">Record</text></svg>'),
(2,2,'visual','Visual reference: stock versus equipment','STOCK — Item identity → available quantity → movement → restock request.
EQUIPMENT — Asset identity → condition → checkout → return → condition review.
Both paths begin with a known item and end with an authorized record. A restock request does not change stock; a checkout is not a purchase or a completed return. Use the applicable company process.',NULL::text),
(3,1,'worked_example','Worked example: reconcile a delivery','Fictional example. Register: 48 individual liners. Accepted delivery: 24 liners. Two verified withdrawals: 10 and 8. Expected balance = 48 + 24 - 10 - 8 = 54 liners. Physical count = 50. Difference = 50 - 54 = -4 liners.

First confirm units and the relevant stocking location. Check whether a recorded movement is duplicated, delayed or missing. Recount, preserve the count sheet, and report the unexplained four-unit shortage to the manager. Do not add an adjustment before the manager verifies the discrepancy. If approved, the record must identify the actual reason or document that the cause remains unknown.',NULL::text),
(3,2,'worked_example','Worked example: reorder planning and loaned assets','Fictional expected usage is 6 units per day, supplier lead time 4 days, approved planning buffer 8 units. Planning point = 6 × 4 + 8 = 32 units. Verified stock is 28. There is an existing verified incoming request for 20 units, but the request is not a purchase or a receipt. Flag the threshold, check the outstanding request and ask the manager to decide. Do not add 20 to on-hand quantity.

A floor machine has a recorded checkout and has not been returned. It is not available merely because it appears in the equipment list. Check the assignment and contact the responsible manager about availability. No duplicate checkout, unauthorized purchase or condition change is part of this exercise.',NULL::text),
(4,1,'guided_practice','Guided practice: count and variance','Try before reading the answers. (1) Expected 72 individual cloths; counted 68. What is the variance? (2) A packing slip lists 3 cases but the register specifies individual items. What must you establish before comparing? (3) The register read fails. What should you record as the on-hand quantity?

ANSWER KEY: (1) -4 cloths. (2) Confirm exact items per case and actual accepted quantity; convert to the recorded unit. (3) No guessed number: retry and communicate that the balance is unverified. The worksheet records the physical observation separately if appropriate.',NULL::text),
(4,2,'guided_practice','Guided practice: restock and return','Try: (1) Usage 5 units/day, lead time 3 days, buffer 7. Find the planning point. (2) A request is open and a delivery is not yet verified. Is the requested amount on hand? (3) A returned item is missing an accessory. What is the next record?

ANSWER KEY: (1) 22 units (5 × 3 + 7). (2) No. Review the request and actual receiving record separately. (3) Document observed condition, missing accessory and return context; escalate to the manager before describing it as available. Do not certify a repair.',NULL::text),
(5,1,'simulator','Simulation: conflicting counts and a failed read','SCENARIO: An employee finds 16 units; the register appeared to say 26 yesterday. Today the app cannot load. A coworker suggests entering 16 as an adjustment.

DECISION: Keep the physical count observation, retry the register, and contact the manager. Yesterday''s displayed count is not a verified current balance. Review the stock history after it loads, then let the authorized manager reconcile. No duplicate item or invented movement.

WHY: A physical count is valuable evidence; an unverified app balance is not a baseline for a correction.',NULL::text),
(5,2,'simulator','Simulation: delivery short and tool unavailable','SCENARIO: A delivery lists ten accepted units on the order, but only eight are present and one of those is marked damaged. A crew also needs a machine whose checkout is unresolved.

DECISION: Separate accepted, damaged, and missing amounts; document exactly what was observed and notify the manager. Do not record ten units as accepted. Confirm checkout status and equipment condition before promising a machine. If needed, request an authorized alternative.

WHY: An expected receipt, a usable item and a loaned asset are different records. Accurate records help the next person make a decision without guessing.',NULL::text)
)
INSERT INTO public.training_lessons(course_id,step_id,sort_order,kind,title,body,media_svg)
SELECT c.id,st.id,v.sort_order,v.kind,v.title,v.body,v.media_svg
FROM public.training_courses c JOIN public.training_steps st ON st.course_id=c.id JOIN v ON v.step_number=st.step_number
WHERE c.slug='inventory-stock-control' AND NOT EXISTS (SELECT 1 FROM public.training_lessons old WHERE old.course_id=c.id AND old.step_id=st.id AND old.sort_order=v.sort_order);

WITH v(kind,variant_group,question,choices,correct_index,explanation) AS (VALUES
('written','identity','Two similar items have different SKUs. What is the count rule?','["Combine them", "Count each exact identity and recorded unit", "Use the most expensive SKU", "Ignore location"]'::jsonb,1,'Identity, unit and location define what is being counted.'),
('written','identity','A case and an individual item appear in separate records. What comes first?','["Confirm the recorded unit and case contents", "Add the numbers directly", "Count each case as one individual", "Rename both"]'::jsonb,0,'Compare only consistent units and exact items.'),
('written','variance','Recorded 50, physical 44. What is the variance?','["6", "94", "-6", "44"]'::jsonb,2,'Actual minus recorded: 44 minus 50 is -6.'),
('written','variance','Expected 18, physical 21. What is the variance?','["-3", "0", "39", "+3"]'::jsonb,3,'Physical minus expected quantity is 21 minus 18, a positive variance of three units.'),
('written','receiving','An order lists ten but eight are accepted. Which quantity is accepted?','["10", "8", "2", "Unknown because orders are always exact"]'::jsonb,1,'Only accepted units are receiving facts.'),
('written','receiving','What is the purpose of a discrepancy note?','["To replace the manager", "To conceal a shortage", "To record what differs and the evidence", "To invent a delivery"]'::jsonb,2,'A discrepancy note records observations and source context.'),
('written','reorder','Usage 4 per day, lead time 5 days, buffer 3. Planning point?','["23", "20", "12", "8"]'::jsonb,0,'Multiply daily usage by the five-day lead time and add the buffer: 4 × 5 + 3 = 23 units.'),
('written','reorder','A restock request for 20 is open. How many of those are on hand?','["20", "10", "All ordered units", "None until actual receipt is verified"]'::jsonb,3,'A request is not a stock receipt.'),
('written','equipment','What does an unresolved checkout mean?','["The asset is definitely available", "Availability is unverified until assignment is reviewed", "The item is deleted", "The asset was sold"]'::jsonb,1,'Review the checkout and current condition.'),
('written','equipment','An item returns with a missing accessory. What should be recorded?','["A completed repair", "A new purchase", "Observed condition and missing accessory", "An assumed employee fault"]'::jsonb,2,'Describe facts and escalate; do not certify repairs or assume blame.'),
('written','read-failure','A failed inventory read returns no items. What does it establish?','["Nothing about actual stock; retry", "Stock is zero", "All products are inactive", "A delivery was lost"]'::jsonb,0,'A failed read is not a verified empty register.'),
('written','read-failure','Who should authorize a stock adjustment?','["Any viewer", "A customer", "An unrelated company", "An authorized manager using verified records"]'::jsonb,3,'Observe and report; authorized managers reconcile.'),
('scenario','count','A count is 17 while the stored balance is 21. What is the next step?','["Change it immediately", "Recheck identity, unit and history; report the variance", "Hide the count", "Delete the item"]'::jsonb,1,'Reconcile the discrepancy before an authorized adjustment.'),
('scenario','count','Another shelf has a similar product with different SKU. What now?','["Keep the counts separate", "Combine shelves automatically", "Record one total", "Change the SKU"]'::jsonb,0,'Keep identity and locations distinct.'),
('scenario','delivery','Three cartons arrive; one is unverified and two accepted. What do you record?','["All three accepted", "None ever arrived", "Accepted two and separate the unverified carton", "Invent a replacement"]'::jsonb,2,'Separate verified accepted quantity from exceptions.'),
('scenario','delivery','The supplier promises a replacement tomorrow. Can it be added to stock now?','["Yes", "Only if the driver said so", "Only if the app has a request", "No, wait for verified receipt"]'::jsonb,3,'A promise is not a receipt.'),
('scenario','loan','Crew asks for a tool still assigned out. Best response?','["Promise the tool", "Verify assignment and condition with manager", "Check it out again", "Mark it returned without seeing it"]'::jsonb,1,'Do not promise unverified availability.'),
('scenario','loan','Returned asset is missing a part; roster is unavailable. Best record?','["Blame last user", "Record a repair", "Document observation and notify manager", "Assume it is available"]'::jsonb,2,'Record facts and preserve the exception.'),
('scenario','outage','Restock screen shows an unavailable message. What is the next action?','["Retry, report; do not guess balances or duplicate requests", "Make up a balance", "Create a second item", "Clear history"]'::jsonb,0,'Failed reads cannot establish absence.'),
('scenario','outage','A manager asks for a number after a failed read. What should you provide?','["An estimate labeled actual", "A copied old number as current", "Zero", "State the balance is unverified and provide the separate physical observation"]'::jsonb,3,'Distinguish verified data from observation.')
)
INSERT INTO public.training_questions(course_id,kind,variant_group,question,choices,correct_index,explanation)
SELECT c.id,v.kind,v.variant_group,v.question,v.choices,v.correct_index,v.explanation FROM public.training_courses c CROSS JOIN v
WHERE c.slug='inventory-stock-control' AND NOT EXISTS (SELECT 1 FROM public.training_questions old WHERE old.course_id=c.id AND old.kind=v.kind AND old.variant_group=v.variant_group AND old.question=v.question);

INSERT INTO public.training_practicals(course_id,title,instructions,checklist)
SELECT c.id,'Practical: reconcile a training stock register','Use fictional or manager-approved practice records, not a live adjustment. Count representative items, reconcile a mock delivery and withdrawal, calculate a reorder planning point, and demonstrate an equipment handoff review. Submit the approved non-sensitive worksheet through the existing training evidence step. A manager evaluates the reasoning; this does not authorize purchases or equipment operation.','["Identified each item, unit and location", "Recorded expected and physical counts separately", "Calculated signed variance accurately", "Separated accepted and unverified delivery units", "Reviewed recent stock movements without inventing entries", "Calculated and explained a reorder point", "Distinguished request from receipt", "Verified asset identity, checkout and condition", "Escalated a discrepancy without guessing blame", "Explained failed-read retry and manager authority", "Submitted manager-approved practice evidence without sensitive material"]'::jsonb FROM public.training_courses c
WHERE c.slug='inventory-stock-control' AND NOT EXISTS (SELECT 1 FROM public.training_practicals old WHERE old.course_id=c.id AND old.title='Practical: reconcile a training stock register');


-- Janitorial Field Supervision & Service Handoffs
INSERT INTO public.training_courses (slug,title,description,category,department,sort_order,estimated_hours,recert_months)
VALUES ('janitorial-field-supervision','Janitorial Field Supervision & Service Handoffs','Leading a cleaning crew through scope review, readiness, observable task handoffs, coaching, customer issue follow-up, and repeatable closeout.','business','Operations',19,4,12)
ON CONFLICT (slug) DO NOTHING;

WITH v(step_number,step_key,title,description) AS (VALUES
(1,'reading','Reading — foundation to advanced','Study the procedures and vocabulary at beginner, intermediate and advanced levels.'),
(2,'visual','Visual reinforcement','Review the workflow and compare states.'),
(3,'worked_example','Worked examples','Follow fictional realistic records from start to finish.'),
(4,'guided_practice','Guided practice and answer key','Solve the exercises before consulting explanations.'),
(5,'simulator','Decision scenarios','Choose an action and compare the rationale.'),
(6,'written_exam','Written exam','Randomized written questions, 80% to pass.'),
(7,'scenario_exam','Scenario exam','Apply the procedure to sample situations, 80% to pass.'),
(8,'practical_final','Supervised practical','Demonstrate the skills against the checklist with authorized supervision.'),
(9,'evidence','Practice evidence','Submit approved non-sensitive practice evidence through the Academy.'),
(10,'approval','Manager review','An authorized manager reviews the submitted training records.'),
(11,'recertification','Recertification','Review updated instructions, practice and renew before expiry.')
)
INSERT INTO public.training_steps(course_id,step_number,step_key,title,description)
SELECT c.id,v.step_number,v.step_key,v.title,v.description FROM public.training_courses c CROSS JOIN v WHERE c.slug='janitorial-field-supervision'
ON CONFLICT(course_id,step_number) DO NOTHING;

WITH v(step_number,sort_order,kind,title,body,media_svg) AS (VALUES
(1,1,'reading','Supervisor role and site readiness','BEGINNER — A supervisor coordinates the approved work, not a new contract. Before starting a site visit, check the company''s current instructions, agreed scope, area list, access restrictions, designated supplies and equipment. Confirm each teammate understands the tasks assigned to them and knows who can answer a question. Identify what is out of scope and record uncertainty instead of improvising.

Use the company''s normal approved tools for the site. The supervisor''s worksheet is a planning aid; it does not authorize a new shift, a time correction, access credentials or an exception to operational requirements. If access or a required instruction is unavailable, tell the appropriate manager and identify the blocked area. Never share keys, codes or client information in training materials.',NULL::text),
(1,2,'reading','Clear handoffs and evidence-based coaching','INTERMEDIATE — A useful handoff contains: area, task, agreed standard, observed completion or exception, and next responsible person. Avoid vague statements such as ''everything done'' when an area was not checked. Separate direct observation from what another teammate reported. Record an unfinished or inaccessible task clearly so the next person can follow up.

When coaching, describe the observation, refer to the approved standard, ask what prevented completion, and agree on a realistic next step with the responsible manager. Demonstrate the correct approved process in an appropriate practice area; ask the learner to explain and demonstrate it back. Recognize improvement without certifying tasks you did not observe. Use only approved documentation channels; practice notes never replace actual shift proof.',NULL::text),
(1,3,'reading','Repeated issues, scope boundaries and follow-up','ADVANCED — Distinguish a one-time issue from patterns. Compare similar areas and comparable service visits. A repeated miss may reflect unclear instructions, missing material, an equipment problem or training need. Collect direct observations, check the current company instructions, and raise the pattern for review rather than guessing who caused it.

If a client asks for work outside the signed scope, acknowledge the request, record it for the manager and do not promise an extra service, price or deadline. If a task is blocked by an unexpected condition, pause the affected task and follow the company''s escalation procedure. Do not claim an issue was resolved just because a message was sent. Track the agreed next action and verify completion before labeling the issue closed.

A supervisor may use the app''s existing tools such as Walkthroughs, Work Orders, Inspections and Documents & Forms as permitted. These lessons are a practice guide; they do not change permissions, timekeeping, evidence capture, or customer communications routing.',NULL::text),
(2,1,'visual','Visual workflow: a reliable supervision cycle','REVIEW the agreed scope and instructions; PREPARE people and tools; OBSERVE specific tasks; HAND OFF unresolved items; VERIFY the agreed outcome. At each stage distinguish known facts from assumptions. The cycle does not replace any company-required record or proof workflow.','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 90" role="img" aria-label="Five-step workflow"><rect x="10" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="68" y="47" text-anchor="middle" font-size="13" fill="#173740">Review</text><path d="M 127 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="145" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="203" y="47" text-anchor="middle" font-size="13" fill="#173740">Prepare</text><path d="M 262 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="280" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="338" y="47" text-anchor="middle" font-size="13" fill="#173740">Observe</text><path d="M 397 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="415" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="473" y="47" text-anchor="middle" font-size="13" fill="#173740">Hand off</text><path d="M 532 42 h 16 m -5 -4 l 5 4 -5 4" fill="none" stroke="#254c59" stroke-width="2"/><rect x="550" y="20" width="117" height="45" rx="7" fill="#e8f2f4" stroke="#254c59"/><text x="608" y="47" text-anchor="middle" font-size="13" fill="#173740">Verify</text></svg>'),
(2,2,'visual','Visual example: observation versus assumption','OBSERVED: east lobby glass checked; streak at lower panel. REPORTED: teammate says replacement cloth requested. UNKNOWN: when replacement arrives. NEXT: supervisor asks manager to confirm supply and agree correction. The three labels help a team avoid treating an assumption as a verified completion.',NULL::text),
(3,1,'worked_example','Worked example: planning a small building','Fictional site: lobby, two restrooms and break room. Check the signed area list and current task instructions. Team A handles lobby and break room, Team B handles restrooms. Agree which observations indicate completion and who receives an exception report. At the check-in, lobby and one restroom are observed complete; the second restroom is temporarily inaccessible, break room is reported complete but not yet checked.

A responsible summary says: 2 areas observed complete, 1 blocked, 1 reported awaiting observation. Send the blocked and unchecked items to the responsible manager through the approved workflow. Do not change a time entry, waive evidence or give a completion mark for an unchecked area. Revisit after the manager confirms the next action.',NULL::text),
(3,2,'worked_example','Worked example: recurring quality finding','Fictional inspection history: three visits identify streaked entrance glass, while other areas meet the agreed standard. A teammate mentions a missing approved tool. Record the location and actual observation, confirm current approved instructions and the reported tool issue with the manager. Agree a follow-up observation after authorized support or coaching.

Do not assume that the product, staffing or timing caused the issue without evidence. Do not promise a client extra excluded work. A documented follow-up that verifies the original standard is stronger than a general note saying ''handled''.',NULL::text),
(4,1,'guided_practice','Guided practice: write a direct handoff','Draft a handoff for: west break room checked, trash complete, sink blocked by client property, next review with manager. Compare your answer.

EXAMPLE: ''West break room: trash observed complete. Sink task not completed because client property blocked access. Manager to confirm approved next action; do not state sink was serviced.'' Do not photograph the property or include private information in a training record.

Now rewrite ''everything looks good'' into one specific observed task and one unverified task. The important distinction is whether you saw the outcome.',NULL::text),
(4,2,'guided_practice','Guided practice: coaching and scope','Try: (1) A teammate misses a task twice. What facts should you establish before coaching? (2) A client requests work not listed in scope. What can you promise? (3) What makes a correction verified?

ANSWERS: (1) Check the current standard, specific observation, available approved resources and the learner''s understanding. (2) Acknowledge and refer to the manager, without promising new service, timing or cost. (3) A responsible person observes or otherwise verifies the authorized outcome against the standard; sending a message alone is not closure.',NULL::text),
(5,1,'simulator','Simulation: unavailable instruction and competing demands','SCENARIO: An area is unexpectedly restricted and the teammate asks whether to skip the check and mark it done. A client also asks for an extra task outside the listed scope.

DECISION: Record the restricted area as blocked, follow the company''s approved escalation path and acknowledge the request without promising extra work. Continue only other authorized tasks. Keep the handoff precise. No timekeeping or proof changes are authorized by this practice scenario.

WHY: A blocked task, a verified completed task and an additional request are different facts.',NULL::text),
(5,2,'simulator','Simulation: quality complaint and a defensive response','SCENARIO: A client reports a missed area. The cleaner says it was fine. Neither statement alone establishes the current result.

DECISION: Record what the client reported, check the assigned scope and approved inspection workflow, and ask the responsible manager to verify the observation and next action. Coach with specific facts rather than blame. Follow up after the agreed correction and document what was verified.

WHY: Fair supervision protects both the customer and the crew, while avoiding unverified promises or conclusions.',NULL::text)
)
INSERT INTO public.training_lessons(course_id,step_id,sort_order,kind,title,body,media_svg)
SELECT c.id,st.id,v.sort_order,v.kind,v.title,v.body,v.media_svg
FROM public.training_courses c JOIN public.training_steps st ON st.course_id=c.id JOIN v ON v.step_number=st.step_number
WHERE c.slug='janitorial-field-supervision' AND NOT EXISTS (SELECT 1 FROM public.training_lessons old WHERE old.course_id=c.id AND old.step_id=st.id AND old.sort_order=v.sort_order);

WITH v(kind,variant_group,question,choices,correct_index,explanation) AS (VALUES
('written','scope','What is the starting point for a supervisor?','["Invent a new scope", "The approved site instructions and agreed scope", "The cheapest bid online", "A personal checklist only"]'::jsonb,1,'The supervisor coordinates approved work, not a new agreement.'),
('written','scope','Client asks for excluded work. What is appropriate?','["Acknowledge and refer to manager without a promise", "Agree a new price", "Change contract", "Mark done"]'::jsonb,0,'Refer changes to the authorized person.'),
('written','handoff','A handoff should distinguish what?','["Only employee names", "Only total time", "Observed, reported, and unknown facts", "Only positive comments"]'::jsonb,2,'The next person needs reliable facts, not assumptions.'),
('written','handoff','An area was inaccessible. How is its status recorded?','["Done", "Perfect", "Unneeded", "Blocked with reason and next action"]'::jsonb,3,'No completion claim without verification.'),
('written','coaching','What is effective coaching based on?','["Blame", "Specific observation and approved standard", "Rumors", "A new rule each visit"]'::jsonb,1,'Coach the observable work and standard.'),
('written','coaching','After demonstrating an approved process, what helps confirm understanding?','["A promise", "A penalty", "Learner explains and demonstrates it back", "No follow-up"]'::jsonb,2,'Teach-back and observation help verify understanding.'),
('written','patterns','The same issue reappears. What should you review?','["Comparable observations and possible process barriers", "Only who was last there", "A guessed cause", "Delete past records"]'::jsonb,0,'Look for evidence of repeat causes.'),
('written','patterns','When can a follow-up be described as verified?','["After sending a message", "After someone promised", "After the meeting ends", "Once the authorized outcome is checked against the standard"]'::jsonb,3,'Communication alone does not establish resolution.'),
('written','readiness','A required instruction cannot be accessed. Next step?','["Invent the procedure", "Report the gap and confirm approved instruction", "Use any random method", "Mark complete"]'::jsonb,1,'Unverified instructions must be escalated.'),
('written','readiness','What should training records avoid?','["Fictional examples", "Approved non-sensitive practice", "Access codes and private client information", "Observations"]'::jsonb,2,'Keep sensitive information out of training examples.'),
('written','boundary','What does a supervision worksheet authorize?','["Planning only; no permission or operational exception", "Any extra service", "Time correction", "Skipping required records"]'::jsonb,0,'Planning worksheets are not operational authorizations.'),
('written','boundary','What is a customer issue message?','["Proof the issue was resolved", "Proof of completion", "Permission to change scope", "A reported issue requiring the appropriate follow-up"]'::jsonb,3,'Separate report from verified outcome.'),
('scenario','blocked','Room restricted; employee asks to mark it complete. What now?','["Mark complete", "Record blocked and escalate", "Delete room", "Approve exception"]'::jsonb,1,'Never mark unobserved work complete.'),
('scenario','blocked','A missing instruction affects one task; other tasks are authorized. What next?','["Escalate affected task and proceed only with authorized work", "Invent instruction", "Stop reporting", "Change proof rules"]'::jsonb,0,'Pause the affected task, not unrelated authorized work.'),
('scenario','feedback','A cleaner is defensive about a specific miss. Best first response?','["Accuse them", "Ignore finding", "Describe observation and ask what prevented the approved standard", "Promise a penalty"]'::jsonb,2,'Specific, respectful coaching supports facts and improvement.'),
('scenario','feedback','Crew reports a room done but supervisor has not checked. How record?','["Verified", "Perfect", "Closed", "Reported complete, not yet verified"]'::jsonb,3,'A report is not independent verification.'),
('scenario','scope','A customer requests a new excluded service today. Best response?','["Guarantee service today", "Acknowledge and refer for authorized scope review", "Set a price yourself", "Ignore request"]'::jsonb,1,'Record the request without unauthorized commitments.'),
('scenario','scope','A training worksheet lists extra tools for an optional task. Does that change a signed scope?','["Yes", "Only if copied", "No; refer to approved scope", "Only on weekends"]'::jsonb,2,'A practice worksheet is not a scope amendment.'),
('scenario','repeat','Recurring glass issue plus reported missing tool. What is appropriate?','["Verify observations and the tool report; agree a follow-up", "Guess employee fault", "Close without checking", "Invent an inspection"]'::jsonb,0,'Review evidence and check the outcome.'),
('scenario','repeat','A complaint message was sent; no correction verified. How close?','["Close immediately", "Mark excellent", "Remove complaint", "Keep follow-up pending until the authorized outcome is verified"]'::jsonb,3,'A sent message is not evidence of completion.')
)
INSERT INTO public.training_questions(course_id,kind,variant_group,question,choices,correct_index,explanation)
SELECT c.id,v.kind,v.variant_group,v.question,v.choices,v.correct_index,v.explanation FROM public.training_courses c CROSS JOIN v
WHERE c.slug='janitorial-field-supervision' AND NOT EXISTS (SELECT 1 FROM public.training_questions old WHERE old.course_id=c.id AND old.kind=v.kind AND old.variant_group=v.variant_group AND old.question=v.question);

INSERT INTO public.training_practicals(course_id,title,instructions,checklist)
SELECT c.id,'Practical: conduct a supervised mock site handoff','Use a fictional site or supervisor-approved practice area. Review the assigned scope, prepare a task handoff, record one completed task, one blocked task and one unverified report, coach through a mock repeated issue, and explain follow-up. Use only non-sensitive practice evidence through the existing Academy workflow. Do not change actual employee time, proof, assignments, or customer records during practice.','["Reviewed the approved scope and area instructions", "Identified available and missing approved resources", "Explained which tasks are authorized", "Wrote specific observable task outcomes", "Separated completed, blocked and reported items", "Recorded a clear next responsible person", "Practiced coaching using observation and standard", "Explained how to refer an out-of-scope request", "Identified a possible repeat issue without guessing cause", "Described how to verify an authorized correction", "Kept customer and employee sensitive information out of practice records", "Submitted authorized practice evidence for manager review"]'::jsonb FROM public.training_courses c
WHERE c.slug='janitorial-field-supervision' AND NOT EXISTS (SELECT 1 FROM public.training_practicals old WHERE old.course_id=c.id AND old.title='Practical: conduct a supervised mock site handoff');

COMMIT;
