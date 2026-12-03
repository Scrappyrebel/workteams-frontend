-- Review candidate only: not applied to production.
-- Adds written instruction without changing punches, proof rules or existing lessons.
BEGIN;
DO $seed$
DECLARE c uuid;s uuid;
BEGIN
 IF (SELECT count(*) FROM public.training_courses WHERE slug='app-essentials' AND is_active)=1 THEN
  SELECT id INTO c FROM public.training_courses WHERE slug='app-essentials' AND is_active FOR UPDATE;
 ELSE RAISE EXCEPTION 'Expected exactly one active App Essentials course';END IF;
 IF (SELECT count(*) FROM public.training_steps WHERE course_id=c AND step_number=1 AND step_key='reading')<>1 THEN RAISE EXCEPTION 'Expected the existing reading step';END IF;
 SELECT id INTO s FROM public.training_steps WHERE course_id=c AND step_number=1 AND step_key='reading';
 INSERT INTO public.training_lessons(course_id,step_id,sort_order,kind,title,body)
 SELECT c,s,101,'reading','The paper Communication Book photo: what clock-out requires', $body$
A written Communication Book entry and a photo of the site's paper book are two different records. A written entry explains the shift. A required book photo shows the actual notebook record. Completing one does not automatically complete the other. The Time Clock checks the proof required for your company and site; a required Communication Book photo is checked separately from the end-of-shift video.

WHAT THE WORDS MEAN. Required proof is evidence your site is configured to require before an online clock-out. Verified means the app has accepted that piece of proof; selecting a file or seeing an upload start is not the same as verified. An exemption means management has configured the site not to require a particular item. It is not something a worker should assume or create to get past an error.

WHEN THE BOOK APPLIES. Follow the site's instructions. Communication Book requirements belong to cleaning/janitorial work and sites where the book is required. Some sites use a client notebook or have an approved exemption. Do not invent a book requirement for another industry or use a claimed exemption to bypass a required item.

ONLINE CLOCK-OUT: A SAFE ORDER.
1. Finish the work and the required written record.
2. On the Time Clock screen, review the proof items the app says this shift requires.
3. Where a Communication Book photo is required, provide a readable photo of the actual book/notebook. An unrelated picture does not satisfy a book-photo requirement.
4. Complete the end-of-shift video where required. A video does not replace a required book photo.
5. Wait for the required items to show that the app has accepted them. Check each item, not only the first upload.
6. Clock out and check the resulting shift state. If it remains blocked, read which item is missing and ask your manager for help rather than changing the recorded work time.

IF THE VIDEO IS DONE BUT CLOCK-OUT IS STILL BLOCKED. Check the book-photo item separately. The required-photo check and the required-video check are different checks. Do not keep recording replacement videos when the message names a missing book photo. Do not change site proof settings yourself. If the app shows all required evidence as accepted but still blocks the action, tell your manager the site, actual finishing time and exact message.

IF YOU ARE OFFLINE. The offline exception preserves the actual time you finish; it does not mean the evidence requirement disappears. Use the app's saved/pending states honestly, protect the only local copy and check delivery after signal returns. Do not submit another punch or reinstall the app to try to force synchronization. Report a stuck record to management with the site, date and finishing time.

WORKED EXAMPLE. A cleaner finishes and the video is accepted. The Time Clock still identifies Communication Book photo as missing. The right next action is to supply the required notebook photo and verify its acceptance. Recording a second video would duplicate evidence while leaving the actual missing item unresolved.

PRACTICE WITHOUT CHANGING A LIVE SHIFT. In an authorized training demonstration, explain the difference between the written entry, the book photo and the video. Point out which two proof checks would apply at a site requiring both photo and video. Explain why an offline saved record must later be checked for delivery. Do not clock a pretend live shift to complete this exercise.
$body$
 WHERE NOT EXISTS(SELECT 1 FROM public.training_lessons WHERE course_id=c AND title='The paper Communication Book photo: what clock-out requires');
 INSERT INTO public.training_lessons(course_id,step_id,sort_order,kind,title,body)
 SELECT c,s,102,'reading','Finding elapsed shift time and reporting a clock problem', $body$
Elapsed time means the amount of time since the shift's recorded clock-in. It is different from the time of day and different from the time a saved punch reaches the office. The Time Clock screen displays an Elapsed time line for an open shift. Its hours, minutes and seconds describe that open record; they are not permission to change the original clock-in or clock-out.

HOW TO CHECK IT. Open the Time Clock for the correct company. Check the open shift and location, then find Elapsed time. If you work in more than one business, first confirm that you are looking at the business where that shift belongs. A different company or a closed shift will not represent the open shift you expected.

IF THE TIME OR DISPLAY LOOKS WRONG. Note the date, site, actual start/finish and the message or display you see. Tell your manager. Do not create another clock-in just to make a timer appear. Do not edit an original time or clear app storage to make the display agree with your memory. A display problem, a saved punch and a server-record problem need to be distinguished before anyone corrects a record.

SAVED IS NOT SENT. Saved on this phone means the record still needs delivery. Pending means delivery is not yet confirmed. Confirm the app's delivered/sent state when connection is available. Do not claim the office has a record that the app still says is only saved locally. If management review is required, provide the original finishing time and follow the existing review/retry instructions; do not replace it with the later upload time.

PRACTICE. Explain the difference between a 6:00 PM clock-in, a 2-hour elapsed display, an 8:00 PM finishing time and an 8:20 PM delivery time. The finishing time does not become 8:20 PM merely because the connection returned then. For a real discrepancy, management follows the existing authorization and audit process.
$body$
 WHERE NOT EXISTS(SELECT 1 FROM public.training_lessons WHERE course_id=c AND title='Finding elapsed shift time and reporting a clock problem');
END $seed$;
COMMIT;
