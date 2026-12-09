"use client";

import { useContext, useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { CompanyContext } from "../../../../lib/company-context";

function playbookKey(companyId, memberId, id) {
  if (!companyId || !memberId) return null;
  return "temp-playbook:v2:" + JSON.stringify([companyId, memberId, id]);
}

function useChecklist(id, count) {
  const { company, member } = useContext(CompanyContext) || {};
  const key = playbookKey(company?.id, member?.id, id);
  const [checked, setChecked] = useState({});
  useEffect(() => {
    try {
      const stored = key ? JSON.parse(localStorage.getItem(key) || "{}") : {};
      const safe = {};
      for (let i = 0; i < count; i++) if (stored?.[i] === true) safe[i] = true;
      setChecked(safe);
    } catch { setChecked({}); }
  }, [key, count]);
  const toggle = (i) =>
    setChecked((c) => {
      const n = { ...c, [i]: !c[i] };
      try {
        if (key) localStorage.setItem(key, JSON.stringify(n));
      } catch {}
      return n;
    });
  const reset = () => {
    setChecked({});
    try {
      if (key) localStorage.removeItem(key);
    } catch {}
  };
  const done = Object.values(checked).filter(Boolean).length;
  return { checked, toggle, reset, done, count };
}

function Checklist({ id, items }) {
  const { checked, toggle, reset, done } = useChecklist(id, items.length);
  return (
    <div style={{ marginTop: 10 }}>
      {items.map((item, i) => (
        <label
          key={i}
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            padding: "8px 0",
            borderBottom: "1px solid var(--border)",
            cursor: "pointer",
            fontSize: 14,
          }}
        >
          <input
            type="checkbox"
            checked={!!checked[i]}
            onChange={() => toggle(i)}
            style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }}
          />
          <span
            style={{
              textDecoration: checked[i] ? "line-through" : "none",
              color: checked[i] ? "var(--muted)" : "inherit",
            }}
          >
            {item}
          </span>
        </label>
      ))}
      <div style={{ marginTop: 8, fontSize: 13, color: "var(--muted)" }}>
        {done} of {items.length} done
        {done > 0 && (
          <button
            onClick={reset}
            style={{
              marginLeft: 12,
              background: "none",
              border: "none",
              color: "var(--brand-deep)",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

function Step({ step, idPrefix }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 12,
        marginBottom: 10,
        overflow: "hidden",
      }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%",
          textAlign: "left",
          background: "var(--bg)",
          border: "none",
          padding: "14px 16px",
          cursor: "pointer",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 15 }}>{step.title}</span>
        <span style={{ color: "var(--muted)" }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ padding: "4px 16px 16px" }}>
          {step.detail && (
            <p style={{ color: "var(--muted)", fontSize: 14, margin: "8px 0" }}>
              {step.detail}
            </p>
          )}
          {step.checklist && (
            <Checklist id={`${idPrefix}-${step.title}`} items={step.checklist} />
          )}
        </div>
      )}
    </div>
  );
}

const DEPARTMENTS = [
  {
    key: "sales",
    icon: "📞",
    title: "Sales — Getting Clients",
    intro:
      "How to find clients for cleaning, office, manufacturing, hospitality and general labor staffing. Confirm the worksite and written scope before quoting.",
    steps: [
      {
        title: "1. Know who to call",
        detail:
          "Identify companies with staffing gaps in the lanes your agency actually supports. Confirm the role, worksite, shift coverage and supervisor before making a proposal.",
        checklist: [
          "Build a target list: 20 companies in our service area to start",
          "Note the decision maker (office manager, plant manager, property manager)",
          "Ask which roles need coverage, what skills are required and what gaps the client wants to solve",
        ],
      },
      {
        title: "2. Make the pitch",
        detail:
          "Describe the services your agency actually offers, the agreed billing basis and any approved temp-to-hire terms. Never promise a conversion date, rate or availability that has not been confirmed.",
        checklist: [
          "Introduce your staffing agency and the relevant service lane",
          "Ask how the client currently covers the role and what needs to improve",
          "Explain the written rate terms and what is included; escalate exceptions",
          "Discuss temp-to-hire only if offered, using the approved agreement",
          "Ask for a 20-minute site walk — that's the goal of the call",
        ],
      },
      {
        title: "3. The site walk (never skip this)",
        detail:
          "Review every work area the temp will enter, the actual assigned tasks, the expected output and any access restrictions. Use the walkthrough to identify gaps before quoting.",
        checklist: [
          "Meet the decision maker — get their cell number and email",
          "Walk the assigned work areas with the site contact",
          "Measure square footage for cleaning where applicable; document task volume or coverage for other lanes",
          "List specific duties, excluded tasks, expected output and who provides instructions",
          "Note hazards: chemicals, machinery, locked areas, ladders/heights",
          "Access: keys, door codes, alarm codes, parking, which entrance",
          "Supplies: who provides chemicals, paper products, equipment?",
          "Schedule: which days, what times, how often",
          "Take photos of each area (ask permission first)",
          "Ask how the client evaluates successful coverage and work quality",
        ],
      },
      {
        title: "4. Build and send the quote",
        detail:
          "Use the approved agency rate card and actual staffing requirements. Estimate hours from the work scope and verified site conditions; distinguish estimates from confirmed prices.",
        checklist: [
          "Pick the rate for the job type from the rate card",
          "Estimate labor hours from square footage and scope",
          "Send the written quote within 24 hours of the walk",
          "Include the approved rate, estimated hours, minimums if applicable and written inclusions",
        ],
      },
      {
        title: "5. Follow up and close",
        detail:
          "Most deals close on the follow-up, not the first visit. If they go quiet, they're still deciding — stay on it without being pushy.",
        checklist: [
          "Follow up 2 days after the quote (call, not just text)",
          "Follow up again at 7 days if no answer",
          "When they say yes: get billing contact + payment method on file",
          "Confirm start date, schedule, and site contact",
          "Hand off to customer service with all site notes and photos",
        ],
      },
    ],
  },
  {
    key: "service",
    icon: "💬",
    title: "Customer Service — Keeping Clients",
    intro:
      "Sales begins the relationship; customer service confirms expectations and follows up on assignment quality.",
    steps: [
      {
        title: "1. Welcome every new client",
        detail:
          "Before the first shift, confirm everything in writing so there's no confusion on day one.",
        checklist: [
          "Send a welcome message with your name and cell number",
          "Confirm schedule, site address, and where temps check in",
          "Confirm the site contact's name and number",
          "Share any site notes (alarms, locked areas, supply closet)",
        ],
      },
      {
        title: "2. Check in after the first shift",
        detail:
          "Follow up promptly after the first shift to identify issues and agree on next steps.",
        checklist: [
          "Call the client: how did the first shift go?",
          "Ask specifically: on time? right areas? anything missed?",
          "Escalate issues, confirm a safe and authorized correction, and follow up",
          "Log their feedback with the job record",
        ],
      },
      {
        title: "3. Ongoing check-ins",
        detail:
          "Don't wait for complaints. A quick monthly check-in keeps small issues from becoming cancellations.",
        checklist: [
          "Monthly check-in call or text for ongoing clients",
          "Ask: anything we should do differently?",
          "Note any schedule changes (holidays, shutdowns, events)",
        ],
      },
      {
        title: "4. Handle complaints fast",
        detail:
          "A complaint is a client giving you a second chance. Move fast, fix it, and follow up.",
        checklist: [
          "Listen and write down exactly what went wrong",
          "Apologize and tell them what you'll do — today",
          "Agree on the appropriate correction; refer staffing or financial decisions to authorized managers",
          "Follow up within 48 hours to confirm it's resolved",
        ],
      },
      {
        title: "5. Temp-to-hire handoff",
        detail:
          "Review the conversion date and conditions in the signed agreement before discussing direct hiring with the client.",
        checklist: [
          "Flag assignments approaching their approved conversion review date",
          "Ask the client: want to hire them on? Here's how it works",
          "Coordinate the last temp shift and the hire date",
          "Invoice any conversion fee per the agreement",
        ],
      },
    ],
  },
  {
    key: "accounting",
    icon: "🧾",
    title: "Accounting — Money In, Money Out",
    intro:
      "Review assignment records, approved rates and supporting documents before billing or payroll.",
    steps: [
      {
        title: "1. Verify hours before billing",
        detail:
          "Never invoice off memory. Hours come from the GPS-verified clock in/out — that's the source of truth.",
        checklist: [
          "Pull clock-in/out times for every temp, every job",
          "Flag anything odd: missed clock-out, very short/long shifts",
          "Resolve discrepancies with the field supervisor before invoicing",
        ],
      },
      {
        title: "2. Bill the clients",
        detail:
          "Invoice per the schedule in the client agreement (weekly or biweekly). Each line: temp name, dates, hours, rate.",
        checklist: [
          "Generate invoices from verified hours × the quoted rate",
          "Send invoices on the agreed schedule — same day every cycle",
          "Follow up on unpaid invoices at 7 and 14 days overdue",
        ],
      },
      {
        title: "3. Pay the temps",
        detail:
          "Temps are our W-2 employees on the regular payroll. Late or wrong pay kills retention faster than anything.",
        checklist: [
          "Approve verified hours for payroll by the cutoff",
          "Run payroll on schedule — every time, no exceptions",
          "Handle pay questions within 24 hours",
        ],
      },
      {
        title: "4. Overtime",
        detail:
          "Have the payroll specialist confirm applicable overtime rules for the work location and worker classification. Client billing follows the approved agreement; it is not automatically identical to worker pay.",
        checklist: [
          "Review hours across assignments and flag possible overtime before payroll",
          "Verify the approved client billing terms with accounting",
          "Confirm the required worker pay with payroll and record the review",
        ],
      },
      {
        title: "5. Month-end",
        detail:
          "Once a month, reconcile everything so nothing leaks.",
        checklist: [
          "Reconcile client invoices vs. payments received",
          "Reconcile temp hours vs. payroll paid",
          "Review profit per client: (billed − temp pay − taxes − comp)",
          "Confirm payroll tax deposits are current",
        ],
      },
    ],
  },
  {
    key: "hr",
    icon: "📝",
    title: "HR — Hiring Temps",
    intro:
      "Every temp is our W-2 employee. Hire carefully, paper them correctly, and set expectations on day one.",
    steps: [
      {
        title: "1. Recruit",
        detail:
          "Good temps come from referrals more than job boards. Always be recruiting — you need a bench, not just enough for today.",
        checklist: [
          "Post openings: Facebook community groups, job boards, walk-in flyers",
          "Ask current temps for referrals (best source)",
          "Keep a waitlist — review applications weekly even when fully staffed",
        ],
      },
      {
        title: "2. Review the application",
        detail:
          "Applications come in through the /temp/apply page. Review within 48 hours — good people don't wait.",
        checklist: [
          "Review application in the Temp Pool tab",
          "Check: reliable transportation? availability matches our needs?",
          "Phone screen: 10 minutes — why temp work, any cleaning experience",
        ],
      },
      {
        title: "3. Background check (do it right)",
        detail:
          "Retain the required background-check step. Have HR verify the applicable screening rules, approved disclosure and authorization, timing, and required review process for the work location before ordering a check.",
        checklist: [
          "Give the standalone background-check disclosure (separate document)",
          "Get signed written authorization",
          "Make the conditional offer ('pending background check')",
          "Run the check through our screening provider",
          "If a concern appears, use the approved adverse-action workflow and obtain HR review before deciding",
        ],
      },
      {
        title: "4. New-hire paperwork",
        detail:
          "No one works a shift until paperwork is done. No exceptions.",
        checklist: [
          "Complete the current employment-eligibility process using approved HR instructions",
          "Complete applicable federal, state and local withholding forms",
          "Direct deposit authorization",
          "Confirm the applicable new-hire reporting jurisdiction and deadline with HR",
        ],
      },
      {
        title: "5. Orientation",
        detail:
          "30 minutes before the first shift. Temps who know what's expected don't guess.",
        checklist: [
          "Expectations: on time, dress code, phone policy, no-show = no more shifts",
          "Safety basics: wet-floor signs, chemical labels, lifting, PPE",
          "How clock-in/out works (GPS — clock in on site, not in the car)",
          "Who to call if they're running late or sick",
          "Where to find the handbook and who to report problems to",
        ],
      },
      {
        title: "6. Letting a temp go",
        detail:
          "Record factual events and have HR review the approved separation process and local requirements before acting.",
        checklist: [
          "Document every incident: date, what happened, who saw it",
          "Verbal warning → written warning → removal from schedule",
          "Confirm final-pay timing and any required notices with payroll and HR before separation",
          "Collect any keys, badges, or equipment",
        ],
      },
    ],
  },
  {
    key: "field",
    icon: "🦺",
    title: "Field Ops — Running the Jobs",
    intro:
      "For managers and supervisors: getting temps to the right site, keeping them safe, and making sure the work is right.",
    steps: [
      {
        title: "1. Daily dispatch",
        detail:
          "Match the right temp to the right job — skills, location, and reliability matter more than who's available first.",
        checklist: [
          "Review today's jobs: location, shift, required staffing, skills and scope",
          "Assign temps: consider experience, past performance, drive distance",
          "Confirm every temp the evening before (text: site, time, contact)",
          "Have 1–2 backup temps on standby for no-shows",
        ],
      },
      {
        title: "2. Pre-shift check",
        detail:
          "Before the temp leaves for the site, confirm they have everything.",
        checklist: [
          "Temp confirmed and knows the site address + start time",
          "Temp has the site contact's name and number",
          "Supplies and equipment loaded (if we provide them)",
          "PPE packed: gloves, safety glasses, vest — whatever the site needs",
        ],
      },
      {
        title: "3. Site safety check",
        detail:
          "Do this on the first visit to every new site, and spot-check after. If it's not safe, the temp doesn't work — period.",
        checklist: [
          "Walk the site: note wet floors, machinery, chemicals, heights",
          "PPE is worn correctly for the task",
          "Temp knows where emergency exits and first aid are",
          "Check in with the site contact on arrival",
          "Stop work immediately if conditions are unsafe — call the manager",
        ],
      },
      {
        title: "4. Quality spot-checks",
        detail:
          "Show up unannounced. Clients notice when we check our own work — and temps work better knowing we might.",
        checklist: [
          "Visit active sites unannounced at least weekly",
          "Check the agreed scope and quality standard for the assigned service lane",
          "Take photos of the finished work",
          "Give the temp feedback on the spot — good and bad",
          "Log the visit: date, site, temp, result",
        ],
      },
      {
        title: "Assignment-specific equipment and preparation",
        detail: "Review these starter prompts with the client and qualified site supervisor. Confirm actual duties, approved equipment, training, access and responsibility before assignment. This list is not authorization to operate equipment.",
        checklist: [
          "Cleaning / Janitorial: review room scope, approved products, cart, mop, vacuum, consumables and site-specific training",
          "Office / Administrative: confirm authorized workstation, software access, confidentiality instructions, phone duties and handoff",
          "Manufacturing / Industrial: confirm exact station, supervisor, approved tools, required qualifications and site-provided instruction",
          "Hospitality / Events: confirm venue layout, assigned role, supplies, dress expectations, guest escalation contact and closeout",
          "General Labor: confirm task boundaries, material handling plan, approved tools, qualified supervision and escalation instructions",
          "For each assignment: identify what the client provides, what the agency provides and what remains missing",
          "Pause assignment preparation if requirements or training are unclear; obtain supervisor confirmation",
        ],
      },
      {
        title: "5. End-of-shift verification",
        detail:
          "Confirm the hours and the work before the temp leaves the site.",
        checklist: [
          "Temp clocked out on site (GPS verifies location)",
          "Walk the scope: is everything on the list actually done?",
          "Get client sign-off or a quick 'all good' text when possible",
          "Note any issues for the next shift",
        ],
      },
      {
        title: "6. Incident reporting",
        detail:
          "Injuries, damage, or near-misses get documented the same day. Memories fade — paper doesn't.",
        checklist: [
          "Injury: get medical help first, then document everything",
          "Damage to client property: photos, what happened, notify the client same day",
          "Near-miss (almost got hurt): document it — that's how you prevent the real one",
          "Report workers' comp injuries to the carrier promptly",
        ],
      },
    ],
  },
  {
    key: "compliance",
    icon: "⚖️",
    title: "Compliance — Work Location Review",
    intro:
      "Use this as a review checklist, not a legal determination. Requirements vary by work location and assignment. Verify current rules with qualified HR, payroll, insurance and legal advisers before launch or dispatch.",
    steps: [
      {
        title: "1. Location and employment review",
        checklist: [
          "Confirm the worksite state and locality, employer entity and approved service lane",
          "Have HR verify current wage, overtime, break, timekeeping and worker classification requirements",
          "Confirm employment eligibility, reporting deadlines and required notices using approved current instructions",
          "Record the reviewer, date, jurisdiction and applicable policy source",
        ],
      },
      {
        title: "2. Client and worker readiness",
        checklist: [
          "Verify any required agency registrations and insurance coverage for the actual assignment",
          "Confirm the written client agreement, role scope, rate terms and conversion conditions",
          "Verify background-check disclosure, authorization, timing and decision procedures with HR",
          "Confirm that worker credentials, training and site requirements are documented before approval",
        ],
      },
      {
        title: "3. Changes and incident escalation",
        checklist: [
          "Recheck requirements when adding a new state, service lane, worksite or client arrangement",
          "Confirm reporting responsibilities and escalation contacts before work begins",
          "Refer pay disputes, injuries, screening concerns and separation decisions to qualified staff",
          "Use the current approved state and company procedures; do not rely on this checklist as authorization",
        ],
      },
    ],
  },
];

export default function Playbook() {
  const { company, member } = useContext(CompanyContext) || {};
  if (!company?.id || !member?.id) return <p role="status">Loading playbook…</p>;
  return <ScopedPlaybook key={JSON.stringify([company.id, member.id, member.role])} />;
}

function ScopedPlaybook() {
  const { company, member } = useContext(CompanyContext) || {};
  const [dept, setDept] = useState("sales");
  const [allowedDepts, setAllowedDepts] = useState(null); // null = all

  const isOwner = member?.role === "owner";

  useEffect(() => {
    if (!member?.id) return;
    (async () => {
      try {
        const { data } = await supabase()
          .from("company_members")
          .select("departments")
          .eq("id", member.id)
          .maybeSingle();
        // Column may not exist until migration 045 runs — then allow all.
        setAllowedDepts(data && "departments" in data ? data.departments : null);
      } catch {
        setAllowedDepts(null);
      }
    })();
  }, [member?.id]);

  const visibleDepts = DEPARTMENTS.filter((d) => {
    if (isOwner) return true;
    if (!allowedDepts || allowedDepts.length === 0) return true;
    return allowedDepts.includes(d.key);
  });

  useEffect(() => {
    if (!visibleDepts.some((d) => d.key === dept) && visibleDepts.length > 0) {
      setDept(visibleDepts[0].key);
    }
  }, [allowedDepts]);

  const active = visibleDepts.find((d) => d.key === dept);
  return (
    <section className="panel" style={{ padding: 24, marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>📖 Operations Playbook</h2>
      <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 0 }}>
        Step-by-step for every department. Tap a step to open its checklist —
        check things off as you go. Your checkmarks save on this device for this company and member. They are not official training or dispatch records.
      </p>
      <div
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 20,
        }}
      >
        {visibleDepts.map((d) => (
          <button
            key={d.key}
            onClick={() => setDept(d.key)}
            style={{
              padding: "10px 16px",
              borderRadius: 999,
              border: "1px solid var(--border)",
              background: dept === d.key ? "var(--brand)" : "var(--bg)",
              color: dept === d.key ? "#fff" : "inherit",
              fontWeight: 600,
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            {d.icon} {d.title.split(" — ")[0]}
          </button>
        ))}
      </div>
      {active && (
        <div>
          <h3 style={{ margin: "0 0 6px" }}>
            {active.icon} {active.title}
          </h3>
          <p style={{ color: "var(--muted)", fontSize: 14 }}>{active.intro}</p>
          <div style={{ marginTop: 16 }}>
            {active.steps.map((s) => (
              <Step key={JSON.stringify([active.key,s.title])} step={s} idPrefix={active.key} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
