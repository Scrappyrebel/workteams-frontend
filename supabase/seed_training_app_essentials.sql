-- Seed: WorkTeams App Essentials (app-essentials)
-- Run AFTER 021_training_academy.sql in the WorkTeams Supabase project.
--
-- NON-DESTRUCTIVE (rewritten 2026-12-02, Sebastian training audit item 2):
-- this seed NEVER deletes the course, its steps, lessons, questions or the
-- practical. Every row is matched on its natural key and updated in place;
-- rows that do not exist yet are inserted. Re-running it refreshes content
-- while preserving row ids — and with them every enrollment, step-progress
-- record, exam attempt, evidence submission, approval and certification
-- that points at this course. (The previous version deleted and recreated
-- the course; the schema's cascade deletes would have erased employee
-- training history on a re-run.)
--
-- Content updates in this edition (audit items 3 and 4): offline lessons now
-- teach the three states of shift work (saved on this phone / pending /
-- sent), the retry step, and when to notify a manager — no promise that
-- uploads succeed on their own; online clock-out keeps the normal proof
-- rules and offline clock-out keeps the real finishing time. The
-- Communication Book lesson now states the book applies to cleaning and
-- janitorial work, with site-specific notebook exemptions. Exam answers
-- redistributed across A/B/C/D (correct answer texts unchanged).
--
-- Natural keys: course by slug; steps by (course, step_number); lessons by
-- (course, step, sort_order); questions by (course, kind, variant_group,
-- question text); practical by (course, title). Retiring a lesson or
-- question from the course is a separate, reviewed step — this seed does
-- not remove rows.

begin;

-- ============ COURSE (upsert by slug) ============
insert into public.training_courses (slug, title, description, category, department, sort_order, estimated_hours, recert_months)
values ('app-essentials', 'WorkTeams App Essentials', 'The everyday tools in this app: the Communication Book, shift videos and end-of-shift proof, Documents & Forms, and working when there is no signal.', 'business', 'Operations', 5, 2, 12)
on conflict (slug) do update set title = excluded.title, description = excluded.description,
  category = excluded.category, department = excluded.department, sort_order = excluded.sort_order,
  estimated_hours = excluded.estimated_hours, recert_months = excluded.recert_months;

-- ============ STEPS (upsert by course + step_number) ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
insert into public.training_steps (course_id, step_number, step_key, title, description)
select * from (
select cid, 1, 'reading', 'Reading: the four everyday tools', 'Core knowledge: Communication Book, shift videos, Documents & Forms, offline work.' from c
union all select cid, 2, 'visual', 'Visual guide: one shift in the app', 'Diagrams that reinforce the reading.' from c
union all select cid, 3, 'worked_example', 'Worked example: one full shift', 'A dead-zone shift done right, start to finish.' from c
union all select cid, 4, 'guided_practice', 'Guided practice', 'Write real entries and run the offline drill.' from c
union all select cid, 5, 'simulator', 'Simulator: "nobody showed up"', 'Answer a client dispute with the record.' from c
union all select cid, 6, 'written_exam', 'Written exam', 'Randomized questions. 80% to pass.' from c
union all select cid, 7, 'scenario_exam', 'Scenario exam', 'What would you do? 80% to pass.' from c
union all select cid, 8, 'practical_final', 'Practical final', 'One real shift, fully documented.' from c
union all select cid, 9, 'evidence', 'Evidence submission', 'Upload proof of your work.' from c
union all select cid, 10, 'approval', 'Manager approval', 'A manager reviews and approves.' from c
union all select cid, 11, 'recertification', 'Recertification', 'Stay current. Renew before expiry.' from c
) s
on conflict (course_id, step_number) do update set step_key = excluded.step_key,
  title = excluded.title, description = excluded.description;

-- ============ LESSONS, STEP 1: update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_lessons l
set kind = v.kind, title = v.title, body = v.body, media_svg = v.media_svg
from (values
  (1, 'reading', 'The Communication Book: the shift''s written record', $body$The Communication Book is where the shift explains itself. Time Clock records the hours. The Communication Book records what actually happened during them — and when a client, a manager, or the next cleaner asks a question tomorrow, this book is the answer.

WHAT GOES IN IT. Every entry is one of three kinds, and the app asks you to pick:
- "Clocked in / arrived at location" — you are on site and starting.
- "Something the client said or asked" — the client's words, requests, and complaints, in their words as closely as you can.
- "General note for the record" — everything else that matters: a supply running low, a door found unlocked, a stain that would not come out, a light bulb out.

WRITE FACTS, NOT FEELINGS. "Arrived 6:05 PM. Lobby trash overflowing from an event; emptied and relined." beats "Busy night!!" every time. Facts protect you: when a client says "nobody told us the restroom was closed," the entry that says "6:40 PM — restroom 2 closed, sign posted, client receptionist Dana notified" ends the argument before it starts.

PHOTOS. You can attach a photo to an entry — a problem area, a finished result, damage you found that was already there. A photo of pre-existing damage, taken the night you found it, is worth more than a week of arguing about it later.

WRITE IT DURING THE SHIFT, not from memory in the parking lot. Two minutes at the moment beats twenty minutes of reconstruction, and the details you forget are always the ones that mattered.

WHO READS IT. Your manager, the next cleaner covering this site, and — when there is a question about the work — the client conversation. Write every entry as if all three will read it tonight. Keep it professional: no complaints about coworkers, no client nicknames, no personal business. The book is a work record, and it behaves like one.

WHO THE BOOK IS FOR. The Communication Book belongs to cleaning and janitorial work — it is the written record for cleaning sites. If your work is not cleaning or janitorial, the book is not your tool unless your manager tells you otherwise. And some cleaning sites are exempt from the book itself: where a client requires their own logbook or system at that site, the site notes say so, and you use the client's system there instead. When the site notes name an exemption, follow the notes. Everywhere else in cleaning work, the book is how the shift explains itself.$body$, null),
  (2, 'reading', 'Shift videos and end-of-shift proof', $body$Some shifts ask for a short video at the end: your proof that the work is done and the building is in the state you are leaving it in. This protects everybody — the client gets confidence, the company gets a record, and you get protection from "it wasn't done" claims about work you absolutely did.

HOW IT WORKS. At clock-out, the app asks for the end-of-shift video. Record INSIDE the app (the camera opens in the app itself — do not record in your phone's camera app and try to attach it later). Walk the finished areas at a steady pace: restrooms, the areas the client cares about, the locked doors at the end. Keep it inside the time limit the app shows, keep the phone steady, and let the finished work speak.

WHAT MAKES A GOOD PROOF VIDEO:
- Start wide: show the room, then the details the client checks (fixtures shined, floors done, trash empty).
- Steady and slow beats fast and blurry. A blurry video proves nothing.
- End with the lock-up: the secured door, the alarm set — the last thing the client worries about.
- No people talk, no personal commentary. You are showing finished work, not narrating your night.

IF THE UPLOAD CANNOT FINISH. No signal in the building? The app saves the recording on your phone — you will see "Saved on this phone." Learn the three states every piece of shift work can be in: SAVED ON THIS PHONE (it exists only here — not sent yet), PENDING UPLOAD (the app is trying to send it), and SENT (the office has it — the only state that means finished). "Saved on this phone" means the recording is safe, not that it has arrived. When you are back in signal, open the app and let it send, then check that the shift shows the video as sent, not just saved. Sending usually completes on its own once signal returns — but it is not promised, and a video that sits unsent is still your responsibility. If the app ever says a recording is only on the open page, KEEP THE PAGE OPEN and retry the upload — closing it loses the recording. Never re-record over a saved video, and if a video is still not sent by your next shift, tell your manager — the date and the building — so it can be chased while it is still on your phone.

NEVER skip the video because the shift ran long, and never record before the work is done "to save time." A proof video of unfinished work is worse than none — it is evidence against you.$body$, null),
  (3, 'reading', 'Documents & Forms: the paperwork lives here', $body$Every company runs on a handful of everyday forms and documents. In this app they live in one place — the Documents & Forms section — so the current version is always the one in your hand, never a photocopy of a photocopy in a supply closet.

WHAT LIVES THERE. The company's forms (the everyday paperwork of the work: site paperwork, checklists, and the documents a job needs), plus documents uploaded for the company — the place to find the form instead of asking in a group chat and getting last year's version from somebody's phone.

THE HABITS THAT MATTER:
- ALWAYS pull the form from Documents & Forms, never from an old text message or a saved photo. Forms change; the section holds the current one.
- Fill forms in completely. A half-filled form is a task half done — the missing box is always the one somebody needed.
- If a form asks for something you do not know, write that honestly and flag it in the Communication Book. Never invent an answer to make a form look finished.
- Documents you are given on paper at a site: tell your manager the same day, so the document gets into the section where the whole team can find it — paper in one person's truck is a document the company does not have.

SUPPLIES SCANNING. Where your company uses it, supplies are tracked by scanning the barcode on the chemical or product as you take it. Scan when you take it, not at the end of the week from memory — the count is how the company knows what to reorder before you run out mid-shift.$body$, null),
  (4, 'reading', 'Working offline: no signal is not an excuse', $body$Cleaning happens in basements, stairwells, rural buildings, and concrete boxes where phones get no signal. The app is built for that: the core of your shift works offline, and what you record is kept safely on your phone until it can be sent.

WHAT WORKS OFFLINE. You can clock in and clock out without signal — your punches are stored on your phone with their real times. An offline clock-out keeps the real time you pressed it, even though it sends later; the sending time never replaces your finishing time. When you clock out WITH signal, the normal rules apply in full — including the end-of-shift proof video where your shift requires one. The same storage goes for your end-of-shift video (recorded in the app, saved on the phone until it can send) and the shift information you loaded before you went in.

BEFORE YOU GO IN — THE 30-SECOND PREP. Do this while you still have signal:
1. Open the app and let your schedule load.
2. Check your battery. A dead phone proves nothing.
3. Head in. That is the whole list — the app handles the rest.

WHILE YOU ARE OFFLINE. Work normally. Do NOT wait at the door hunting for a bar of signal to clock in — your punch keeps its real time, and standing around costs the client money and you credibility. Do not close the app mid-shift if you can help it, and never delete and reinstall the app with unsent work on it — unsent punches and videos live in the app until they upload.

WHEN YOU ARE BACK IN SIGNAL — CHECK THE STATE, DO NOT ASSUME. Open the app once on good signal or Wi-Fi and give it a moment. Then look at your shift and check each item's state: SAVED ON THIS PHONE means not sent yet; PENDING means the app is trying; SENT means the office has it. Only SENT is finished. Sending usually completes on its own once signal is back — but it is not guaranteed, and nobody at the office can see a punch or a video that is still sitting on your phone. If something is still saved or pending later that day, open the app again on strong signal and let it finish — that is the retry. If it still has not gone through by your next shift, tell your manager, with the date and the building. An unsent record you report gets fixed; an unsent record nobody knows about becomes a missing punch.

WHAT OFFLINE IS NOT. It is not a reason a punch is missing — the record travels with you. And it is not a way to clock in from somewhere else: your times are your times, recorded when you made them, and the record is checked the same way whether it uploaded instantly or an hour later.$body$, null)
) as v(sort_order, kind, title, body, media_svg),
public.training_steps stp
where stp.course_id = (select cid from c) and stp.step_number = 1
  and l.course_id = (select cid from c) and l.step_id = stp.id and l.sort_order = v.sort_order;

-- ============ LESSONS, STEP 1: insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials'),
st as (select step_number, id as sid from public.training_steps where course_id = (select cid from c))
insert into public.training_lessons (course_id, step_id, sort_order, kind, title, body, media_svg)
select (select cid from c), (select sid from st where step_number = 1), v.sort_order, v.kind, v.title, v.body, v.media_svg
from (values
  (1, 'reading', 'The Communication Book: the shift''s written record', $body$The Communication Book is where the shift explains itself. Time Clock records the hours. The Communication Book records what actually happened during them — and when a client, a manager, or the next cleaner asks a question tomorrow, this book is the answer.

WHAT GOES IN IT. Every entry is one of three kinds, and the app asks you to pick:
- "Clocked in / arrived at location" — you are on site and starting.
- "Something the client said or asked" — the client's words, requests, and complaints, in their words as closely as you can.
- "General note for the record" — everything else that matters: a supply running low, a door found unlocked, a stain that would not come out, a light bulb out.

WRITE FACTS, NOT FEELINGS. "Arrived 6:05 PM. Lobby trash overflowing from an event; emptied and relined." beats "Busy night!!" every time. Facts protect you: when a client says "nobody told us the restroom was closed," the entry that says "6:40 PM — restroom 2 closed, sign posted, client receptionist Dana notified" ends the argument before it starts.

PHOTOS. You can attach a photo to an entry — a problem area, a finished result, damage you found that was already there. A photo of pre-existing damage, taken the night you found it, is worth more than a week of arguing about it later.

WRITE IT DURING THE SHIFT, not from memory in the parking lot. Two minutes at the moment beats twenty minutes of reconstruction, and the details you forget are always the ones that mattered.

WHO READS IT. Your manager, the next cleaner covering this site, and — when there is a question about the work — the client conversation. Write every entry as if all three will read it tonight. Keep it professional: no complaints about coworkers, no client nicknames, no personal business. The book is a work record, and it behaves like one.

WHO THE BOOK IS FOR. The Communication Book belongs to cleaning and janitorial work — it is the written record for cleaning sites. If your work is not cleaning or janitorial, the book is not your tool unless your manager tells you otherwise. And some cleaning sites are exempt from the book itself: where a client requires their own logbook or system at that site, the site notes say so, and you use the client's system there instead. When the site notes name an exemption, follow the notes. Everywhere else in cleaning work, the book is how the shift explains itself.$body$, null),
  (2, 'reading', 'Shift videos and end-of-shift proof', $body$Some shifts ask for a short video at the end: your proof that the work is done and the building is in the state you are leaving it in. This protects everybody — the client gets confidence, the company gets a record, and you get protection from "it wasn't done" claims about work you absolutely did.

HOW IT WORKS. At clock-out, the app asks for the end-of-shift video. Record INSIDE the app (the camera opens in the app itself — do not record in your phone's camera app and try to attach it later). Walk the finished areas at a steady pace: restrooms, the areas the client cares about, the locked doors at the end. Keep it inside the time limit the app shows, keep the phone steady, and let the finished work speak.

WHAT MAKES A GOOD PROOF VIDEO:
- Start wide: show the room, then the details the client checks (fixtures shined, floors done, trash empty).
- Steady and slow beats fast and blurry. A blurry video proves nothing.
- End with the lock-up: the secured door, the alarm set — the last thing the client worries about.
- No people talk, no personal commentary. You are showing finished work, not narrating your night.

IF THE UPLOAD CANNOT FINISH. No signal in the building? The app saves the recording on your phone — you will see "Saved on this phone." Learn the three states every piece of shift work can be in: SAVED ON THIS PHONE (it exists only here — not sent yet), PENDING UPLOAD (the app is trying to send it), and SENT (the office has it — the only state that means finished). "Saved on this phone" means the recording is safe, not that it has arrived. When you are back in signal, open the app and let it send, then check that the shift shows the video as sent, not just saved. Sending usually completes on its own once signal returns — but it is not promised, and a video that sits unsent is still your responsibility. If the app ever says a recording is only on the open page, KEEP THE PAGE OPEN and retry the upload — closing it loses the recording. Never re-record over a saved video, and if a video is still not sent by your next shift, tell your manager — the date and the building — so it can be chased while it is still on your phone.

NEVER skip the video because the shift ran long, and never record before the work is done "to save time." A proof video of unfinished work is worse than none — it is evidence against you.$body$, null),
  (3, 'reading', 'Documents & Forms: the paperwork lives here', $body$Every company runs on a handful of everyday forms and documents. In this app they live in one place — the Documents & Forms section — so the current version is always the one in your hand, never a photocopy of a photocopy in a supply closet.

WHAT LIVES THERE. The company's forms (the everyday paperwork of the work: site paperwork, checklists, and the documents a job needs), plus documents uploaded for the company — the place to find the form instead of asking in a group chat and getting last year's version from somebody's phone.

THE HABITS THAT MATTER:
- ALWAYS pull the form from Documents & Forms, never from an old text message or a saved photo. Forms change; the section holds the current one.
- Fill forms in completely. A half-filled form is a task half done — the missing box is always the one somebody needed.
- If a form asks for something you do not know, write that honestly and flag it in the Communication Book. Never invent an answer to make a form look finished.
- Documents you are given on paper at a site: tell your manager the same day, so the document gets into the section where the whole team can find it — paper in one person's truck is a document the company does not have.

SUPPLIES SCANNING. Where your company uses it, supplies are tracked by scanning the barcode on the chemical or product as you take it. Scan when you take it, not at the end of the week from memory — the count is how the company knows what to reorder before you run out mid-shift.$body$, null),
  (4, 'reading', 'Working offline: no signal is not an excuse', $body$Cleaning happens in basements, stairwells, rural buildings, and concrete boxes where phones get no signal. The app is built for that: the core of your shift works offline, and what you record is kept safely on your phone until it can be sent.

WHAT WORKS OFFLINE. You can clock in and clock out without signal — your punches are stored on your phone with their real times. An offline clock-out keeps the real time you pressed it, even though it sends later; the sending time never replaces your finishing time. When you clock out WITH signal, the normal rules apply in full — including the end-of-shift proof video where your shift requires one. The same storage goes for your end-of-shift video (recorded in the app, saved on the phone until it can send) and the shift information you loaded before you went in.

BEFORE YOU GO IN — THE 30-SECOND PREP. Do this while you still have signal:
1. Open the app and let your schedule load.
2. Check your battery. A dead phone proves nothing.
3. Head in. That is the whole list — the app handles the rest.

WHILE YOU ARE OFFLINE. Work normally. Do NOT wait at the door hunting for a bar of signal to clock in — your punch keeps its real time, and standing around costs the client money and you credibility. Do not close the app mid-shift if you can help it, and never delete and reinstall the app with unsent work on it — unsent punches and videos live in the app until they upload.

WHEN YOU ARE BACK IN SIGNAL — CHECK THE STATE, DO NOT ASSUME. Open the app once on good signal or Wi-Fi and give it a moment. Then look at your shift and check each item's state: SAVED ON THIS PHONE means not sent yet; PENDING means the app is trying; SENT means the office has it. Only SENT is finished. Sending usually completes on its own once signal is back — but it is not guaranteed, and nobody at the office can see a punch or a video that is still sitting on your phone. If something is still saved or pending later that day, open the app again on strong signal and let it finish — that is the retry. If it still has not gone through by your next shift, tell your manager, with the date and the building. An unsent record you report gets fixed; an unsent record nobody knows about becomes a missing punch.

WHAT OFFLINE IS NOT. It is not a reason a punch is missing — the record travels with you. And it is not a way to clock in from somewhere else: your times are your times, recorded when you made them, and the record is checked the same way whether it uploaded instantly or an hour later.$body$, null)
) as v(sort_order, kind, title, body, media_svg)
where not exists (select 1 from public.training_lessons x
  where x.course_id = (select cid from c)
    and x.step_id = (select sid from st where step_number = 1)
    and x.sort_order = v.sort_order);

-- ============ LESSONS, STEP 2: update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_lessons l
set kind = v.kind, title = v.title, body = v.body, media_svg = v.media_svg
from (values
  (1, 'visual', 'One Shift in the App', $body$Every shift follows the same flow in the app — with or without signal. Learn the flow once and it carries every building you clean.$body$, $svg$<svg width="460" height="430" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="5" width="450" height="420" rx="12" fill="#f8fafc" stroke="#cbd5e1"/><text x="230" y="36" text-anchor="middle" font-size="19" font-weight="bold" fill="#1e293b">One Shift in the App</text><g font-size="14" fill="#1e293b"><rect x="80" y="55" width="300" height="58" rx="10" fill="#dbeafe" stroke="#2563eb"/><text x="230" y="80" text-anchor="middle" font-weight="bold">1. Clock in (Time Clock)</text><text x="230" y="100" text-anchor="middle" font-size="12">works offline — real time is kept</text><rect x="80" y="133" width="300" height="58" rx="10" fill="#dcfce7" stroke="#16a34a"/><text x="230" y="158" text-anchor="middle" font-weight="bold">2. Communication Book entries</text><text x="230" y="178" text-anchor="middle" font-size="12">arrival, client words, notes, photos</text><rect x="80" y="211" width="300" height="58" rx="10" fill="#fef9c3" stroke="#ca8a04"/><text x="230" y="236" text-anchor="middle" font-weight="bold">3. End-of-shift video</text><text x="230" y="256" text-anchor="middle" font-size="12">record in the app at clock-out</text><rect x="80" y="289" width="300" height="58" rx="10" fill="#dbeafe" stroke="#2563eb"/><text x="230" y="314" text-anchor="middle" font-weight="bold">4. Clock out</text><text x="230" y="334" text-anchor="middle" font-size="12">punches and video send when signal returns</text><text x="230" y="385" text-anchor="middle" font-size="13" fill="#475569">No signal? The phone holds everything</text><text x="230" y="405" text-anchor="middle" font-size="13" fill="#475569">Check later that it shows as sent.</text></g></svg>$svg$),
  (2, 'visual', 'What Goes Where', $body$Four tools, four jobs. Putting something in the wrong place is the same as not recording it — nobody finds it when it matters.$body$, $svg$<svg width="460" height="380" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="5" width="450" height="370" rx="12" fill="#f8fafc" stroke="#cbd5e1"/><text x="230" y="36" text-anchor="middle" font-size="19" font-weight="bold" fill="#1e293b">What Goes Where</text><g font-size="14" fill="#1e293b"><rect x="20" y="55" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="82" font-weight="bold">Time Clock</text><text x="34" y="104">The hours: clock in, clock out. Nothing else.</text><rect x="20" y="131" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="158" font-weight="bold">Communication Book</text><text x="34" y="180">What happened: arrivals, client words, notes.</text><rect x="20" y="207" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="234" font-weight="bold">Shift video</text><text x="34" y="256">The proof: the finished work, at clock-out.</text><rect x="20" y="283" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="310" font-weight="bold">Documents &amp; Forms</text><text x="34" y="332">The paperwork: current forms and documents.</text></g></svg>$svg$)
) as v(sort_order, kind, title, body, media_svg),
public.training_steps stp
where stp.course_id = (select cid from c) and stp.step_number = 2
  and l.course_id = (select cid from c) and l.step_id = stp.id and l.sort_order = v.sort_order;

-- ============ LESSONS, STEP 2: insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials'),
st as (select step_number, id as sid from public.training_steps where course_id = (select cid from c))
insert into public.training_lessons (course_id, step_id, sort_order, kind, title, body, media_svg)
select (select cid from c), (select sid from st where step_number = 2), v.sort_order, v.kind, v.title, v.body, v.media_svg
from (values
  (1, 'visual', 'One Shift in the App', $body$Every shift follows the same flow in the app — with or without signal. Learn the flow once and it carries every building you clean.$body$, $svg$<svg width="460" height="430" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="5" width="450" height="420" rx="12" fill="#f8fafc" stroke="#cbd5e1"/><text x="230" y="36" text-anchor="middle" font-size="19" font-weight="bold" fill="#1e293b">One Shift in the App</text><g font-size="14" fill="#1e293b"><rect x="80" y="55" width="300" height="58" rx="10" fill="#dbeafe" stroke="#2563eb"/><text x="230" y="80" text-anchor="middle" font-weight="bold">1. Clock in (Time Clock)</text><text x="230" y="100" text-anchor="middle" font-size="12">works offline — real time is kept</text><rect x="80" y="133" width="300" height="58" rx="10" fill="#dcfce7" stroke="#16a34a"/><text x="230" y="158" text-anchor="middle" font-weight="bold">2. Communication Book entries</text><text x="230" y="178" text-anchor="middle" font-size="12">arrival, client words, notes, photos</text><rect x="80" y="211" width="300" height="58" rx="10" fill="#fef9c3" stroke="#ca8a04"/><text x="230" y="236" text-anchor="middle" font-weight="bold">3. End-of-shift video</text><text x="230" y="256" text-anchor="middle" font-size="12">record in the app at clock-out</text><rect x="80" y="289" width="300" height="58" rx="10" fill="#dbeafe" stroke="#2563eb"/><text x="230" y="314" text-anchor="middle" font-weight="bold">4. Clock out</text><text x="230" y="334" text-anchor="middle" font-size="12">punches and video send when signal returns</text><text x="230" y="385" text-anchor="middle" font-size="13" fill="#475569">No signal? The phone holds everything</text><text x="230" y="405" text-anchor="middle" font-size="13" fill="#475569">Check later that it shows as sent.</text></g></svg>$svg$),
  (2, 'visual', 'What Goes Where', $body$Four tools, four jobs. Putting something in the wrong place is the same as not recording it — nobody finds it when it matters.$body$, $svg$<svg width="460" height="380" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="5" width="450" height="370" rx="12" fill="#f8fafc" stroke="#cbd5e1"/><text x="230" y="36" text-anchor="middle" font-size="19" font-weight="bold" fill="#1e293b">What Goes Where</text><g font-size="14" fill="#1e293b"><rect x="20" y="55" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="82" font-weight="bold">Time Clock</text><text x="34" y="104">The hours: clock in, clock out. Nothing else.</text><rect x="20" y="131" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="158" font-weight="bold">Communication Book</text><text x="34" y="180">What happened: arrivals, client words, notes.</text><rect x="20" y="207" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="234" font-weight="bold">Shift video</text><text x="34" y="256">The proof: the finished work, at clock-out.</text><rect x="20" y="283" width="420" height="66" rx="8" fill="#ffffff" stroke="#cbd5e1"/><text x="34" y="310" font-weight="bold">Documents &amp; Forms</text><text x="34" y="332">The paperwork: current forms and documents.</text></g></svg>$svg$)
) as v(sort_order, kind, title, body, media_svg)
where not exists (select 1 from public.training_lessons x
  where x.course_id = (select cid from c)
    and x.step_id = (select sid from st where step_number = 2)
    and x.sort_order = v.sort_order);

-- ============ LESSONS, STEP 3: update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_lessons l
set kind = v.kind, title = v.title, body = v.body, media_svg = v.media_svg
from (values
  (1, 'worked_example', 'Tuesday Night at the Dental Office: A Dead-Zone Shift Done Right', $body$Follow one complete shift at a building with almost no cell signal — a dental office in a concrete medical building. This is exactly how the tools fit together.

5:58 PM — THE PARKING LOT (still has signal). Maria opens the app in her car. Her schedule loads: Bright Smile Dental, 6 PM to 8 PM. Battery at 82%. She walks in.

6:03 PM — CLOCK IN, OFFLINE. Inside, her phone shows no signal. She clocks in anyway. The app records the punch with its real time, 6:03 PM, and holds it on the phone. She does not stand in the doorway hunting for signal — the record is safe.

6:05 PM — FIRST ENTRY. Communication Book, "Clocked in / arrived at location": "Arrived 6:03 PM. Lobby event trash overflowing (waiting room chairs stacked with cups). Starting with lobby, then operatories." Thirty seconds, written while it is true.

6:40 PM — THE CLIENT'S WORDS. The office manager, leaving late, says: "The hygienists keep finding dust on the operatory lights — can you get those Friday?" Maria writes it under "Something the client said or asked," in the manager's own words, that minute — not her summary of it, the actual request, where Friday's cleaner will see it.

7:15 PM — A NOTE AND A PHOTO. Break room faucet dripping steadily. Entry, "General note for the record," with a photo: "Break room faucet dripping — was already dripping on arrival. Mopped and left dry. Photo attached." If that faucet floods next week, this entry is the difference between "the cleaners broke it" and the truth.

7:52 PM — THE WORK IS DONE. Maria walks her checklist, then records the end-of-shift video in the app: operatories wide shot and fixtures, restrooms, the emptied lobby trash, and the last five seconds on the locked front door. The app saves the video on her phone — no signal to upload, and that is fine.

7:55 PM — CLOCK OUT, OFFLINE. Punch recorded, 7:55 PM, held on the phone like the first one.

8:20 PM — HOME, ON WI-FI. Maria opens the app to check tomorrow's schedule — and before she closes it, she checks tonight's shift: both punches and the video show as sent, not just saved on the phone. Had anything still shown as saved, she would have left the app open on Wi-Fi until it sent, and told her manager in the morning if it still had not.

THE NEXT MORNING. The office manager emails: "The lobby looked great — but did anyone come last night? The alarm company shows no entry." The manager answers with the record: clock-in 6:03, the arrival entry describing the lobby trash only someone on site could have seen, the faucet note and photo, the end-of-shift video, clock-out 7:55. (The alarm panel, it turns out, had a dead battery.) The question closes in one email — because Maria wrote a shift that could speak for itself.$body$, null)
) as v(sort_order, kind, title, body, media_svg),
public.training_steps stp
where stp.course_id = (select cid from c) and stp.step_number = 3
  and l.course_id = (select cid from c) and l.step_id = stp.id and l.sort_order = v.sort_order;

-- ============ LESSONS, STEP 3: insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials'),
st as (select step_number, id as sid from public.training_steps where course_id = (select cid from c))
insert into public.training_lessons (course_id, step_id, sort_order, kind, title, body, media_svg)
select (select cid from c), (select sid from st where step_number = 3), v.sort_order, v.kind, v.title, v.body, v.media_svg
from (values
  (1, 'worked_example', 'Tuesday Night at the Dental Office: A Dead-Zone Shift Done Right', $body$Follow one complete shift at a building with almost no cell signal — a dental office in a concrete medical building. This is exactly how the tools fit together.

5:58 PM — THE PARKING LOT (still has signal). Maria opens the app in her car. Her schedule loads: Bright Smile Dental, 6 PM to 8 PM. Battery at 82%. She walks in.

6:03 PM — CLOCK IN, OFFLINE. Inside, her phone shows no signal. She clocks in anyway. The app records the punch with its real time, 6:03 PM, and holds it on the phone. She does not stand in the doorway hunting for signal — the record is safe.

6:05 PM — FIRST ENTRY. Communication Book, "Clocked in / arrived at location": "Arrived 6:03 PM. Lobby event trash overflowing (waiting room chairs stacked with cups). Starting with lobby, then operatories." Thirty seconds, written while it is true.

6:40 PM — THE CLIENT'S WORDS. The office manager, leaving late, says: "The hygienists keep finding dust on the operatory lights — can you get those Friday?" Maria writes it under "Something the client said or asked," in the manager's own words, that minute — not her summary of it, the actual request, where Friday's cleaner will see it.

7:15 PM — A NOTE AND A PHOTO. Break room faucet dripping steadily. Entry, "General note for the record," with a photo: "Break room faucet dripping — was already dripping on arrival. Mopped and left dry. Photo attached." If that faucet floods next week, this entry is the difference between "the cleaners broke it" and the truth.

7:52 PM — THE WORK IS DONE. Maria walks her checklist, then records the end-of-shift video in the app: operatories wide shot and fixtures, restrooms, the emptied lobby trash, and the last five seconds on the locked front door. The app saves the video on her phone — no signal to upload, and that is fine.

7:55 PM — CLOCK OUT, OFFLINE. Punch recorded, 7:55 PM, held on the phone like the first one.

8:20 PM — HOME, ON WI-FI. Maria opens the app to check tomorrow's schedule — and before she closes it, she checks tonight's shift: both punches and the video show as sent, not just saved on the phone. Had anything still shown as saved, she would have left the app open on Wi-Fi until it sent, and told her manager in the morning if it still had not.

THE NEXT MORNING. The office manager emails: "The lobby looked great — but did anyone come last night? The alarm company shows no entry." The manager answers with the record: clock-in 6:03, the arrival entry describing the lobby trash only someone on site could have seen, the faucet note and photo, the end-of-shift video, clock-out 7:55. (The alarm panel, it turns out, had a dead battery.) The question closes in one email — because Maria wrote a shift that could speak for itself.$body$, null)
) as v(sort_order, kind, title, body, media_svg)
where not exists (select 1 from public.training_lessons x
  where x.course_id = (select cid from c)
    and x.step_id = (select sid from st where step_number = 3)
    and x.sort_order = v.sort_order);

-- ============ LESSONS, STEP 4: update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_lessons l
set kind = v.kind, title = v.title, body = v.body, media_svg = v.media_svg
from (values
  (1, 'guided_practice', 'Practice: turn messy facts into book entries', $body$Read each messy version, write the entry you would actually leave, then compare with the model. The pattern: kind of entry, time, facts, no feelings, nothing personal.

MESSY 1: "night was crazy lol the place was trashed"
Facts you know: arrived 6:10 PM; a retirement party had been held in the conference room; confetti and extra trash in the conference room and lobby; you handled it and finished on time.
MODEL ENTRY (General note for the record): "Arrived 6:10 PM. Retirement party held in conference room — heavy confetti and extra trash in conference room and lobby. All cleaned and trash removed. Finished on schedule."
What changed: times added, the cause named factually, the outcome stated, the personality removed.

MESSY 2: "client was mad about the bathroom again"
Facts: at 7:05 PM the office manager said the women's restroom on floor 2 ran out of paper towels by afternoon; she asked for the dispenser to be checked every visit.
MODEL ENTRY (Something the client said or asked): "7:05 PM — Office manager: women's restroom, floor 2, ran out of paper towels by afternoon. Asked that we check the dispenser every visit."
What changed: her words and her request, recorded as hers — so the next cleaner sees an instruction, not a rumor. (And the request belongs on the site checklist too.)

MESSY 3: "found some damage, not ours"
Facts: at arrival, 6:05 PM, a ceiling tile in the hallway by the restrooms was water-stained and sagging; you photographed it.
MODEL ENTRY (General note for the record, photo attached): "6:05 PM arrival — ceiling tile in hallway by restrooms is water-stained and sagging. Photo attached. Was like this on arrival; reported to manager by message."
What changed: the photo and the arrival timing are the whole point — damage documented the night you found it can never be billed to your shift.$body$, null),
  (2, 'guided_practice', 'Practice: the offline drill', $body$Run this drill until it is boring. Boring is the goal — a dead-zone shift should feel routine.

BEFORE THE SHIFT (you have signal):
1. Open the app in the car or at home. Watch your schedule actually load — do not assume it did.
2. Read tonight's site notes while you can still ask questions about them.
3. Battery check. Under 30%? Charge on the drive.
4. If tonight needs a form, open Documents & Forms once so you know where it is.

ON SITE (no signal):
5. Clock in anyway. Your punch keeps its real time.
6. Write Communication Book entries as things happen — times and facts.
7. Record the end-of-shift video in the app. If it says the video is saved on the phone, that means safe — not sent. Safe is the right state in a dead zone; sent is the state you confirm later.
8. Clock out anyway. Same rule as step 5.

BACK IN SIGNAL:
9. Open the app once on good signal or Wi-Fi and give it a moment — then check your shift. Every punch and the video should show as sent. Sent is the only finished state.
10. Anything still saved or pending later that day? Open the app again on strong signal and let it finish — that is the retry. Still stuck by your next shift? Tell your manager — with the date and building, not just "the app didn't work."

THE THREE NEVER-DOs:
- Never delete and reinstall the app while it holds unsent punches or videos. That erases the only copy.
- Never close a page the app says is holding your only recording copy — keep it open and retry the upload.
- Never re-record or re-punch "to be safe." Duplicates create the exact confusion you were trying to avoid. One record, kept safe, uploads once.$body$, null)
) as v(sort_order, kind, title, body, media_svg),
public.training_steps stp
where stp.course_id = (select cid from c) and stp.step_number = 4
  and l.course_id = (select cid from c) and l.step_id = stp.id and l.sort_order = v.sort_order;

-- ============ LESSONS, STEP 4: insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials'),
st as (select step_number, id as sid from public.training_steps where course_id = (select cid from c))
insert into public.training_lessons (course_id, step_id, sort_order, kind, title, body, media_svg)
select (select cid from c), (select sid from st where step_number = 4), v.sort_order, v.kind, v.title, v.body, v.media_svg
from (values
  (1, 'guided_practice', 'Practice: turn messy facts into book entries', $body$Read each messy version, write the entry you would actually leave, then compare with the model. The pattern: kind of entry, time, facts, no feelings, nothing personal.

MESSY 1: "night was crazy lol the place was trashed"
Facts you know: arrived 6:10 PM; a retirement party had been held in the conference room; confetti and extra trash in the conference room and lobby; you handled it and finished on time.
MODEL ENTRY (General note for the record): "Arrived 6:10 PM. Retirement party held in conference room — heavy confetti and extra trash in conference room and lobby. All cleaned and trash removed. Finished on schedule."
What changed: times added, the cause named factually, the outcome stated, the personality removed.

MESSY 2: "client was mad about the bathroom again"
Facts: at 7:05 PM the office manager said the women's restroom on floor 2 ran out of paper towels by afternoon; she asked for the dispenser to be checked every visit.
MODEL ENTRY (Something the client said or asked): "7:05 PM — Office manager: women's restroom, floor 2, ran out of paper towels by afternoon. Asked that we check the dispenser every visit."
What changed: her words and her request, recorded as hers — so the next cleaner sees an instruction, not a rumor. (And the request belongs on the site checklist too.)

MESSY 3: "found some damage, not ours"
Facts: at arrival, 6:05 PM, a ceiling tile in the hallway by the restrooms was water-stained and sagging; you photographed it.
MODEL ENTRY (General note for the record, photo attached): "6:05 PM arrival — ceiling tile in hallway by restrooms is water-stained and sagging. Photo attached. Was like this on arrival; reported to manager by message."
What changed: the photo and the arrival timing are the whole point — damage documented the night you found it can never be billed to your shift.$body$, null),
  (2, 'guided_practice', 'Practice: the offline drill', $body$Run this drill until it is boring. Boring is the goal — a dead-zone shift should feel routine.

BEFORE THE SHIFT (you have signal):
1. Open the app in the car or at home. Watch your schedule actually load — do not assume it did.
2. Read tonight's site notes while you can still ask questions about them.
3. Battery check. Under 30%? Charge on the drive.
4. If tonight needs a form, open Documents & Forms once so you know where it is.

ON SITE (no signal):
5. Clock in anyway. Your punch keeps its real time.
6. Write Communication Book entries as things happen — times and facts.
7. Record the end-of-shift video in the app. If it says the video is saved on the phone, that means safe — not sent. Safe is the right state in a dead zone; sent is the state you confirm later.
8. Clock out anyway. Same rule as step 5.

BACK IN SIGNAL:
9. Open the app once on good signal or Wi-Fi and give it a moment — then check your shift. Every punch and the video should show as sent. Sent is the only finished state.
10. Anything still saved or pending later that day? Open the app again on strong signal and let it finish — that is the retry. Still stuck by your next shift? Tell your manager — with the date and building, not just "the app didn't work."

THE THREE NEVER-DOs:
- Never delete and reinstall the app while it holds unsent punches or videos. That erases the only copy.
- Never close a page the app says is holding your only recording copy — keep it open and retry the upload.
- Never re-record or re-punch "to be safe." Duplicates create the exact confusion you were trying to avoid. One record, kept safe, uploads once.$body$, null)
) as v(sort_order, kind, title, body, media_svg)
where not exists (select 1 from public.training_lessons x
  where x.course_id = (select cid from c)
    and x.step_id = (select sid from st where step_number = 4)
    and x.sort_order = v.sort_order);

-- ============ LESSONS, STEP 5: update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_lessons l
set kind = v.kind, title = v.title, body = v.body, media_svg = v.media_svg
from (values
  (1, 'simulator', 'Simulator: "Nobody showed up last night"', $body$THE SETUP. 8:20 AM. The office manager at a medical office you clean 3x a week calls your manager, upset: "Nobody showed up last night. The waiting room is exactly as we left it, the trash is full, and we have patients at 9." You cleaned that building last night, 6:10 to 7:55 PM. Walk the response.

MOVE 1 — DO NOT ARGUE FROM MEMORY. The wrong answer is "Yes I did, I was there until 8!" Said from memory, it is your word against theirs. Instead: "Let me pull last night's record and call you back in ten minutes." Facts first, feelings nowhere.

MOVE 2 — READ YOUR OWN SHIFT. Communication Book: arrival entry 6:10 PM noting the waiting room chairs stacked from an event — a detail only someone in the room could know. A client-words entry at 6:45. A faucet note with a photo at 7:15. End-of-shift video: 40 seconds of the finished waiting room, emptied trash, clean restrooms, ending on the locked door. Time Clock: in 6:10, out 7:55.

MOVE 3 — THE CALL BACK. "I have last night's record in front of me. Maria clocked in at 6:10 and out at 7:55. Her arrival note describes the event chairs stacked in your waiting room, and the end-of-shift video shows the room finished and the trash emptied at 7:52. I am sending you the video and the entries now. Can I ask — when you came in, was the trash full of new trash, or yesterday's?" (It was new: the night staff had held a late meeting after the clean and refilled everything.) 

MOVE 4 — CLOSE IT WELL. "That explains it — your team had a late meeting after we finished. The record shows your clean happened as scheduled. If you would like, we can note late meetings in the book so this never confuses either of us again." No gloating. The record did the arguing; you stay gracious.

THE LESSON. This call took four minutes because last night's shift was written down while it happened. Without the entries and the video, it is an hour of doubt, a free re-clean "to keep the peace," and a client who quietly starts shopping for your replacement. The Communication Book and the shift video are not paperwork. They are your defense, written in advance.$body$, null)
) as v(sort_order, kind, title, body, media_svg),
public.training_steps stp
where stp.course_id = (select cid from c) and stp.step_number = 5
  and l.course_id = (select cid from c) and l.step_id = stp.id and l.sort_order = v.sort_order;

-- ============ LESSONS, STEP 5: insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials'),
st as (select step_number, id as sid from public.training_steps where course_id = (select cid from c))
insert into public.training_lessons (course_id, step_id, sort_order, kind, title, body, media_svg)
select (select cid from c), (select sid from st where step_number = 5), v.sort_order, v.kind, v.title, v.body, v.media_svg
from (values
  (1, 'simulator', 'Simulator: "Nobody showed up last night"', $body$THE SETUP. 8:20 AM. The office manager at a medical office you clean 3x a week calls your manager, upset: "Nobody showed up last night. The waiting room is exactly as we left it, the trash is full, and we have patients at 9." You cleaned that building last night, 6:10 to 7:55 PM. Walk the response.

MOVE 1 — DO NOT ARGUE FROM MEMORY. The wrong answer is "Yes I did, I was there until 8!" Said from memory, it is your word against theirs. Instead: "Let me pull last night's record and call you back in ten minutes." Facts first, feelings nowhere.

MOVE 2 — READ YOUR OWN SHIFT. Communication Book: arrival entry 6:10 PM noting the waiting room chairs stacked from an event — a detail only someone in the room could know. A client-words entry at 6:45. A faucet note with a photo at 7:15. End-of-shift video: 40 seconds of the finished waiting room, emptied trash, clean restrooms, ending on the locked door. Time Clock: in 6:10, out 7:55.

MOVE 3 — THE CALL BACK. "I have last night's record in front of me. Maria clocked in at 6:10 and out at 7:55. Her arrival note describes the event chairs stacked in your waiting room, and the end-of-shift video shows the room finished and the trash emptied at 7:52. I am sending you the video and the entries now. Can I ask — when you came in, was the trash full of new trash, or yesterday's?" (It was new: the night staff had held a late meeting after the clean and refilled everything.) 

MOVE 4 — CLOSE IT WELL. "That explains it — your team had a late meeting after we finished. The record shows your clean happened as scheduled. If you would like, we can note late meetings in the book so this never confuses either of us again." No gloating. The record did the arguing; you stay gracious.

THE LESSON. This call took four minutes because last night's shift was written down while it happened. Without the entries and the video, it is an hour of doubt, a free re-clean "to keep the peace," and a client who quietly starts shopping for your replacement. The Communication Book and the shift video are not paperwork. They are your defense, written in advance.$body$, null)
) as v(sort_order, kind, title, body, media_svg)
where not exists (select 1 from public.training_lessons x
  where x.course_id = (select cid from c)
    and x.step_id = (select sid from st where step_number = 5)
    and x.sort_order = v.sort_order);

-- ============ QUESTIONS (written): update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_questions t
set choices = v.choices, correct_index = v.correct_index, explanation = v.explanation
from (values
  ('written', 'comm-book', 'What are the three kinds of Communication Book entries?', '["Clock in, break, clock out", "Complaints, compliments, questions", "Clocked in / arrived at location; Something the client said or asked; General note for the record", "Notes, photos, videos"]'::jsonb, 2, 'The app asks you to pick one of the three kinds for every entry: arrival, the client''s words, or a general note for the record.'),
  ('written', 'comm-book', 'Which entry belongs in the Communication Book?', '["\"Night was crazy lol\"", "\"Arrived 6:05 PM. Lobby trash overflowing from an event; emptied and relined.\"", "\"The new cleaner is slow\"", "\"Client is picky again\""]'::jsonb, 1, 'Facts with times — what happened, when, and what was done. No feelings, no comments about people.'),
  ('written', 'comm-book', 'A client asks you for something during your shift. When do you write it in the book?', '["That minute, in the client''s own words, under Something the client said or asked", "At the end of the week", "From memory when you get home", "Only if it seems important"]'::jsonb, 0, 'Written during the shift, in their words — the next cleaner sees an instruction, not a rumor, and nothing gets lost.'),
  ('written', 'shift-video', 'Where must the end-of-shift video be recorded?', '["In the phone camera app, then attached later", "Any time during the day", "Only when the manager asks", "Inside the app, when the app asks at clock-out"]'::jsonb, 3, 'Record inside the app at clock-out — that is what ties the video to the shift and uploads it with the record.'),
  ('written', 'shift-video', 'The app says your video is "Saved on this phone — it will upload itself when you have signal." What do you do?', '["Re-record the video", "Delete it and try again", "Nothing right now \u2014 it is saved safely. When you have signal, open the app, let it send, and check it shows as sent", "Drive somewhere with signal immediately"]'::jsonb, 2, 'Saved on the phone means safe, not sent. It usually sends once signal returns — but you confirm it shows as sent, and if it is still pending by your next shift, you tell your manager. Re-recording only creates duplicates and confusion.'),
  ('written', 'shift-video', 'What should the end of your proof video show?', '["Your car in the parking lot", "The secured door / lock-up \u2014 the last thing the client worries about", "Yourself saying the shift is done", "The supply closet"]'::jsonb, 1, 'Wide shots of finished areas, the details the client checks, and the lock-up at the end. Steady and slow — a blurry video proves nothing.'),
  ('written', 'documents-forms', 'You need a company form on site. Where do you get it?', '["The Documents & Forms section \u2014 it holds the current version", "From an old text message thread", "A photo of the form saved on your phone", "Ask a coworker to send theirs"]'::jsonb, 0, 'Forms change. Documents & Forms holds the current version; an old copy from a chat may be last year''s form.'),
  ('written', 'documents-forms', 'A form asks for something you do not know. What do you do?', '["Guess so the form looks finished", "Leave the whole form blank", "Skip the form entirely", "Write honestly that you do not know and flag it in the Communication Book"]'::jsonb, 3, 'Never invent an answer. An honest gap with a flag gets resolved; a made-up answer becomes somebody else''s problem.'),
  ('written', 'documents-forms', 'Your company tracks supplies by barcode. When do you scan?', '["At the end of the week, from memory", "Only when stock runs out", "When you take the product", "When the manager visits"]'::jsonb, 2, 'Scan when you take it — the count is how the company reorders before you run out mid-shift.'),
  ('written', 'offline', 'You arrive at a building with no signal. What do you do about clocking in?', '["Wait outside until you get a bar of signal", "Clock in anyway \u2014 the punch is stored on the phone with its real time and uploads later", "Skip the punch and tell your manager tomorrow", "Text your manager to clock you in"]'::jsonb, 1, 'Clock in anyway. The app keeps the real time and uploads on reconnect. Waiting at the door costs the client money and you credibility.'),
  ('written', 'offline', 'Which of these is a NEVER-do with unsent shift work on your phone?', '["Deleting and reinstalling the app", "Opening the app on Wi-Fi at home", "Checking your schedule the next day", "Charging your phone"]'::jsonb, 0, 'Unsent punches and videos live in the app until they upload. Deleting the app erases the only copy.'),
  ('written', 'offline', 'What is the 30-second prep before a dead-zone shift?', '["Call the client to warn them", "Turn the phone off to save battery", "Print your schedule", "Open the app while you have signal, let your schedule load, read the site notes, check your battery"]'::jsonb, 3, 'Load the schedule, read the notes, check the battery — while signal is still there. The app handles the rest.')
) as v(kind, variant_group, question, choices, correct_index, explanation)
where t.course_id = (select cid from c) and t.kind = v.kind
  and t.variant_group = v.variant_group and t.question = v.question;

-- ============ QUESTIONS (written): insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
insert into public.training_questions (course_id, kind, variant_group, question, choices, correct_index, explanation)
select (select cid from c), v.kind, v.variant_group, v.question, v.choices, v.correct_index, v.explanation
from (values
  ('written', 'comm-book', 'What are the three kinds of Communication Book entries?', '["Clock in, break, clock out", "Complaints, compliments, questions", "Clocked in / arrived at location; Something the client said or asked; General note for the record", "Notes, photos, videos"]'::jsonb, 2, 'The app asks you to pick one of the three kinds for every entry: arrival, the client''s words, or a general note for the record.'),
  ('written', 'comm-book', 'Which entry belongs in the Communication Book?', '["\"Night was crazy lol\"", "\"Arrived 6:05 PM. Lobby trash overflowing from an event; emptied and relined.\"", "\"The new cleaner is slow\"", "\"Client is picky again\""]'::jsonb, 1, 'Facts with times — what happened, when, and what was done. No feelings, no comments about people.'),
  ('written', 'comm-book', 'A client asks you for something during your shift. When do you write it in the book?', '["That minute, in the client''s own words, under Something the client said or asked", "At the end of the week", "From memory when you get home", "Only if it seems important"]'::jsonb, 0, 'Written during the shift, in their words — the next cleaner sees an instruction, not a rumor, and nothing gets lost.'),
  ('written', 'shift-video', 'Where must the end-of-shift video be recorded?', '["In the phone camera app, then attached later", "Any time during the day", "Only when the manager asks", "Inside the app, when the app asks at clock-out"]'::jsonb, 3, 'Record inside the app at clock-out — that is what ties the video to the shift and uploads it with the record.'),
  ('written', 'shift-video', 'The app says your video is "Saved on this phone — it will upload itself when you have signal." What do you do?', '["Re-record the video", "Delete it and try again", "Nothing right now \u2014 it is saved safely. When you have signal, open the app, let it send, and check it shows as sent", "Drive somewhere with signal immediately"]'::jsonb, 2, 'Saved on the phone means safe, not sent. It usually sends once signal returns — but you confirm it shows as sent, and if it is still pending by your next shift, you tell your manager. Re-recording only creates duplicates and confusion.'),
  ('written', 'shift-video', 'What should the end of your proof video show?', '["Your car in the parking lot", "The secured door / lock-up \u2014 the last thing the client worries about", "Yourself saying the shift is done", "The supply closet"]'::jsonb, 1, 'Wide shots of finished areas, the details the client checks, and the lock-up at the end. Steady and slow — a blurry video proves nothing.'),
  ('written', 'documents-forms', 'You need a company form on site. Where do you get it?', '["The Documents & Forms section \u2014 it holds the current version", "From an old text message thread", "A photo of the form saved on your phone", "Ask a coworker to send theirs"]'::jsonb, 0, 'Forms change. Documents & Forms holds the current version; an old copy from a chat may be last year''s form.'),
  ('written', 'documents-forms', 'A form asks for something you do not know. What do you do?', '["Guess so the form looks finished", "Leave the whole form blank", "Skip the form entirely", "Write honestly that you do not know and flag it in the Communication Book"]'::jsonb, 3, 'Never invent an answer. An honest gap with a flag gets resolved; a made-up answer becomes somebody else''s problem.'),
  ('written', 'documents-forms', 'Your company tracks supplies by barcode. When do you scan?', '["At the end of the week, from memory", "Only when stock runs out", "When you take the product", "When the manager visits"]'::jsonb, 2, 'Scan when you take it — the count is how the company reorders before you run out mid-shift.'),
  ('written', 'offline', 'You arrive at a building with no signal. What do you do about clocking in?', '["Wait outside until you get a bar of signal", "Clock in anyway \u2014 the punch is stored on the phone with its real time and uploads later", "Skip the punch and tell your manager tomorrow", "Text your manager to clock you in"]'::jsonb, 1, 'Clock in anyway. The app keeps the real time and uploads on reconnect. Waiting at the door costs the client money and you credibility.'),
  ('written', 'offline', 'Which of these is a NEVER-do with unsent shift work on your phone?', '["Deleting and reinstalling the app", "Opening the app on Wi-Fi at home", "Checking your schedule the next day", "Charging your phone"]'::jsonb, 0, 'Unsent punches and videos live in the app until they upload. Deleting the app erases the only copy.'),
  ('written', 'offline', 'What is the 30-second prep before a dead-zone shift?', '["Call the client to warn them", "Turn the phone off to save battery", "Print your schedule", "Open the app while you have signal, let your schedule load, read the site notes, check your battery"]'::jsonb, 3, 'Load the schedule, read the notes, check the battery — while signal is still there. The app handles the rest.')
) as v(kind, variant_group, question, choices, correct_index, explanation)
where not exists (select 1 from public.training_questions x
  where x.course_id = (select cid from c) and x.kind = v.kind
    and x.variant_group = v.variant_group and x.question = v.question);

-- ============ QUESTIONS (scenario): update in place ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_questions t
set choices = v.choices, correct_index = v.correct_index, explanation = v.explanation
from (values
  ('scenario', 'dead-zone', 'Your shift is in a basement-level building with zero signal. Halfway through, you find a supply closet door standing open with the lock broken. What is your move?', '["Ignore it \u2014 not your job", "Prop it shut and say nothing", "Photograph it, write a Communication Book entry with the time, finish your work, and tell your manager when you are back in signal", "Leave the shift to find signal and call immediately"]'::jsonb, 2, 'Document with photo and entry during the shift (offline is fine — it uploads later), and escalate to your manager once you are back in signal.'),
  ('scenario', 'dead-zone', 'At clock-out, the app says your video is saved on the phone to upload later. A coworker says "just delete it and do it again at the next building." What do you do?', '["Follow the coworker''s advice", "Keep the saved video \u2014 never delete or duplicate a proof recording; later, check it shows as sent, and tell your manager if it is still pending by your next shift", "Record a second video of the same rooms", "Skip proof for this shift"]'::jsonb, 1, 'Saved on the phone means safe, not sent. Deleting it destroys the shift''s proof; duplicating it corrupts the record. You confirm it sends once you are back in signal.'),
  ('scenario', 'client-dispute', 'A client insists Tuesday''s restrooms were never cleaned. Your Communication Book has a 7:15 PM entry about the restroom faucet with a photo, and your shift video shows the finished restrooms. What wins this conversation?', '["The record: entries with times, the photo, and the video \u2014 shared calmly with the client", "Your memory of the night", "Offering a free month immediately", "Arguing that the client is mistaken"]'::jsonb, 0, 'Evidence ends disputes; memory starts them. Share the record calmly and stay gracious — the record does the arguing.'),
  ('scenario', 'client-dispute', 'A client asks your manager to see "everything you wrote about us" in the Communication Book. Your entries are factual but one says the office manager "was rude again." What is the lesson?', '["Delete the entry quickly", "Keep two sets of notes", "Stop writing entries", "Write every entry as if the client and your manager will read it tonight \u2014 facts only, nothing personal, ever"]'::jsonb, 3, 'The book is a work record that can be read by managers and raised with clients. Facts protect you; personal comments endanger you.'),
  ('scenario', 'low-supplies', 'You scan the last bottle of restroom disinfectant out of the supply closet. What does the scan accomplish — and what else do you do?', '["Nothing else \u2014 scanning is enough", "You hide the bottle for your next shift", "The count updates so the company can reorder \u2014 and you add a Communication Book note that stock is out, so the next cleaner is not surprised", "You buy a bottle yourself and say nothing"]'::jsonb, 2, 'The scan drives reordering, and the book note warns the next cleaner. Systems and communication together — neither alone is enough.'),
  ('scenario', 'low-supplies', 'Mid-shift, the form you need was updated last week and your saved copy is the old one. The current version is in Documents & Forms but you have no signal. What is the best course?', '["Invent the missing answers on the old form", "Complete the old form honestly, note in the Communication Book that the current form could not be loaded offline, and flag it for your manager", "Skip the paperwork entirely", "Drive to find signal mid-shift"]'::jsonb, 1, 'Honest completion plus a written flag beats invention or omission. Next time, open the form while you still have signal — that is the prep step.')
) as v(kind, variant_group, question, choices, correct_index, explanation)
where t.course_id = (select cid from c) and t.kind = v.kind
  and t.variant_group = v.variant_group and t.question = v.question;

-- ============ QUESTIONS (scenario): insert any missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
insert into public.training_questions (course_id, kind, variant_group, question, choices, correct_index, explanation)
select (select cid from c), v.kind, v.variant_group, v.question, v.choices, v.correct_index, v.explanation
from (values
  ('scenario', 'dead-zone', 'Your shift is in a basement-level building with zero signal. Halfway through, you find a supply closet door standing open with the lock broken. What is your move?', '["Ignore it \u2014 not your job", "Prop it shut and say nothing", "Photograph it, write a Communication Book entry with the time, finish your work, and tell your manager when you are back in signal", "Leave the shift to find signal and call immediately"]'::jsonb, 2, 'Document with photo and entry during the shift (offline is fine — it uploads later), and escalate to your manager once you are back in signal.'),
  ('scenario', 'dead-zone', 'At clock-out, the app says your video is saved on the phone to upload later. A coworker says "just delete it and do it again at the next building." What do you do?', '["Follow the coworker''s advice", "Keep the saved video \u2014 never delete or duplicate a proof recording; later, check it shows as sent, and tell your manager if it is still pending by your next shift", "Record a second video of the same rooms", "Skip proof for this shift"]'::jsonb, 1, 'Saved on the phone means safe, not sent. Deleting it destroys the shift''s proof; duplicating it corrupts the record. You confirm it sends once you are back in signal.'),
  ('scenario', 'client-dispute', 'A client insists Tuesday''s restrooms were never cleaned. Your Communication Book has a 7:15 PM entry about the restroom faucet with a photo, and your shift video shows the finished restrooms. What wins this conversation?', '["The record: entries with times, the photo, and the video \u2014 shared calmly with the client", "Your memory of the night", "Offering a free month immediately", "Arguing that the client is mistaken"]'::jsonb, 0, 'Evidence ends disputes; memory starts them. Share the record calmly and stay gracious — the record does the arguing.'),
  ('scenario', 'client-dispute', 'A client asks your manager to see "everything you wrote about us" in the Communication Book. Your entries are factual but one says the office manager "was rude again." What is the lesson?', '["Delete the entry quickly", "Keep two sets of notes", "Stop writing entries", "Write every entry as if the client and your manager will read it tonight \u2014 facts only, nothing personal, ever"]'::jsonb, 3, 'The book is a work record that can be read by managers and raised with clients. Facts protect you; personal comments endanger you.'),
  ('scenario', 'low-supplies', 'You scan the last bottle of restroom disinfectant out of the supply closet. What does the scan accomplish — and what else do you do?', '["Nothing else \u2014 scanning is enough", "You hide the bottle for your next shift", "The count updates so the company can reorder \u2014 and you add a Communication Book note that stock is out, so the next cleaner is not surprised", "You buy a bottle yourself and say nothing"]'::jsonb, 2, 'The scan drives reordering, and the book note warns the next cleaner. Systems and communication together — neither alone is enough.'),
  ('scenario', 'low-supplies', 'Mid-shift, the form you need was updated last week and your saved copy is the old one. The current version is in Documents & Forms but you have no signal. What is the best course?', '["Invent the missing answers on the old form", "Complete the old form honestly, note in the Communication Book that the current form could not be loaded offline, and flag it for your manager", "Skip the paperwork entirely", "Drive to find signal mid-shift"]'::jsonb, 1, 'Honest completion plus a written flag beats invention or omission. Next time, open the form while you still have signal — that is the prep step.')
) as v(kind, variant_group, question, choices, correct_index, explanation)
where not exists (select 1 from public.training_questions x
  where x.course_id = (select cid from c) and x.kind = v.kind
    and x.variant_group = v.variant_group and x.question = v.question);

-- ============ PRACTICAL: update in place, insert if missing ============
with c as (select id as cid from public.training_courses where slug = 'app-essentials')
update public.training_practicals t
set instructions = 'On your next regular shift, run the full system end to end. (1) Open the app before you leave signal range: schedule loaded, site notes read, battery checked. (2) Clock in on arrival — offline if that is what the building gives you. (3) Leave at least three Communication Book entries: an arrival entry, one client-words or note entry with real facts and times, and one entry with a photo. (4) Pull any form you need from Documents & Forms, not from an old message. (5) Record your end-of-shift video in the app and clock out. (6) Back in signal, open the app and confirm each punch and the video shows as sent — not merely saved on the phone. If anything is still pending, retry on strong signal and say so in your write-up. Submit a short write-up: the building, what you documented, anything that stayed saved on the phone and when it uploaded, and one thing the record would prove if the client asked a question tomorrow.', checklist = '["Opened the app and loaded the schedule before losing signal", "Clocked in on arrival (offline accepted, real time kept)", "Arrival entry written during the shift with time and facts", "Client words or a general note recorded with times, in factual language", "One Communication Book entry carries a photo", "Any needed form pulled from Documents & Forms (current version)", "End-of-shift video recorded in the app: finished areas, client details, lock-up at the end", "Clocked out in the app", "Back in signal, checked every punch and the video shows as SENT (not just saved) \u2014 anything still pending was retried on strong signal or reported to the manager with the date and building", "Write-up honestly states what the record would prove \u2014 and any gap it would not"]'::jsonb
where t.course_id = (select cid from c) and t.title = 'One Real Shift, Fully Documented';

with c as (select id as cid from public.training_courses where slug = 'app-essentials')
insert into public.training_practicals (course_id, title, instructions, checklist)
select (select cid from c), 'One Real Shift, Fully Documented', 'On your next regular shift, run the full system end to end. (1) Open the app before you leave signal range: schedule loaded, site notes read, battery checked. (2) Clock in on arrival — offline if that is what the building gives you. (3) Leave at least three Communication Book entries: an arrival entry, one client-words or note entry with real facts and times, and one entry with a photo. (4) Pull any form you need from Documents & Forms, not from an old message. (5) Record your end-of-shift video in the app and clock out. (6) Back in signal, open the app and confirm each punch and the video shows as sent — not merely saved on the phone. If anything is still pending, retry on strong signal and say so in your write-up. Submit a short write-up: the building, what you documented, anything that stayed saved on the phone and when it uploaded, and one thing the record would prove if the client asked a question tomorrow.', '["Opened the app and loaded the schedule before losing signal", "Clocked in on arrival (offline accepted, real time kept)", "Arrival entry written during the shift with time and facts", "Client words or a general note recorded with times, in factual language", "One Communication Book entry carries a photo", "Any needed form pulled from Documents & Forms (current version)", "End-of-shift video recorded in the app: finished areas, client details, lock-up at the end", "Clocked out in the app", "Back in signal, checked every punch and the video shows as SENT (not just saved) \u2014 anything still pending was retried on strong signal or reported to the manager with the date and building", "Write-up honestly states what the record would prove \u2014 and any gap it would not"]'::jsonb
where not exists (select 1 from public.training_practicals x
  where x.course_id = (select cid from c) and x.title = 'One Real Shift, Fully Documented');

commit;
