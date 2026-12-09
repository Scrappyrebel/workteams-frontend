# WorkTeams — repository-wide development agent instructions

## MANDATORY OWNER DIRECTIVE — CHATGPT DATE/TIME FOOTER ON EVERY RESPONSE (October 23, 2026)

**Every ChatGPT reply about this repository — including coding, builds, audits, tests, planning, questions, brief “go” updates, incident reviews, PR notes, and copy-and-paste handoffs — MUST END with these two lines:**

```text
LAST WORKED: Month Day, Year — H:MM AM/PM CST or CDT
CURRENT UPDATE: Month Day, Year — H:MM AM/PM CST or CDT
```

- Use the **real America/Chicago clock**, including the correct daylight-saving designation (CST or CDT). Check current local time whenever a reliable time source is available; **never guess or fabricate exact times**.
- **LAST WORKED** means the exact date/time of the last meaningful work performed **in this specific ChatGPT conversation/thread**. Do not copy the last-worked time from another app, thread, phone or device. Do not update it merely because the owner opened the chat, requested a timestamp, or asked a status-only question. Update it after genuine work in this thread.
- **CURRENT UPDATE** is the actual Central date/time when this answer is sent, not a GitHub commit timestamp or a prior handoff date. If an exact historical work timestamp is unavailable, explicitly say it is unavailable instead of inventing it; similarly disclose if live current time cannot be verified.
- Include both footer fields **at the absolute end of every response**, not just major handoffs. Every handoff also needs the actual date/time and last verified GitHub SHA, migration/CI and deployed state, with unknowns identified.
- This is an **assistant communication and continuity rule**. It does not mean putting these owner-facing ChatGPT timestamps on public product pages, customer accounts, employee screens, generated customer documents or application UI unless the owner separately asks for that.
- Follow this same rule when work spans multiple apps, while keeping the apps’ code, data and development threads separate. Do not state that GitHub repo instructions alone can enforce responses in unrelated ChatGPT chats; the owner also maintains the account-wide instruction in ChatGPT personalization.

## Existing product and development boundaries

- WorkTeams is a separate application; do not confuse or modify Workforce, Business HQ, or Control Hub work when operating in this repository.
- Preserve operational owner/employee tools and live customer records. Public subscription/marketing surfaces for unfinished commercial features must retain **UNDER CONSTRUCTION — Available at a Later Date** until individually accepted and approved; private operating screens remain functional.
- Build commercial capabilities for nationwide companies, per-company roles, mobile access, and supported subscription configurations. Avoid single-company hardcoding unless the owner expressly directs an isolated exception.
- Reconcile current main, other open PRs and production first. Keep CI/security gates, avoid needless paid builds, and prepare complete copy-paste handoffs before chats grow long.


## PERMANENT PROTECTED-CORE AUTHORITY — WENDY AND SEBASTIAN ONLY (December 9, 2026)

This directive is non-negotiable and applies to ChatGPT Work, Codex, automation, developers, auditors, and every other agent operating in this repository.

- **Wendy is the sole owner authority and the only person who may override Sebastian.**
- **Sebastian is the sole responsible lead for protected-core work.** All protected-core investigation, guidance, approval, repair, release, migration, rollback, and protection changes must follow Sebastian's rules and explicit direction.
- ChatGPT Work must never aggressively push, directly modify, bypass, replace, weaken, disable, or work around protected-core code, tests, branch rules, migrations, validation, audit controls, deployment controls, or production data.
- Work may inspect and report on protected areas, but it must not change them without Sebastian's explicit approval. Silence, a general expansion request, an audit request, a deadline, or available repository access is not approval.
- Robin, Candy, Callie, auditors, helpers, and other agents have no authority to approve or perform protected-core changes. They may report findings to Sebastian.
- All permitted changes must use a reviewed pull request, pass every required protected regression and production gate, preserve production data, and receive Sebastian's approval before merge or deployment. No direct pushes, force pushes, bypasses, emergency skips, test weakening, or protection-rule changes.
- Ordinary feature expansion must stop at the protected boundary. If an expansion touches or could indirectly affect protected functionality, Work must pause that portion and escalate to Sebastian.

Protected core includes clock-in/out, original device timestamps, offline queues, punch channels, active shifts, timers, GPS/geofencing, schedules, walkthrough videos, Communication Book pictures, proof requirements and exceptions, media uploads/storage/retention, payroll/timekeeping records, audit trails, authentication, RLS/customer isolation, protected database functions and migrations, release gates, deployment controls, rollback controls, and repository protection settings.

Memory or written instructions are policy reminders, not the security boundary. Repository permissions, non-bypassable branch protection, required checks, required review, CODEOWNERS where supported, production access controls, and audit monitoring must remain enabled. If policy and technical access differ, use the more restrictive rule and notify Sebastian and Wendy.
