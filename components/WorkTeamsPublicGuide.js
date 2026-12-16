import Link from "next/link";
import Image from "next/image";
import { SUPPORT_EMAIL } from "../lib/app-url";
import styles from "./WorkTeamsGuide.module.css";

const navigation = [
  ["/features", "Workflows"],
  ["/help", "Help center"],
  ["/login", "Team sign-in"],
];

const guides = [
  {
    id: "janitorial",
    number: "01",
    title: "Janitorial operations",
    image: "/workteams/cleaning-crew.webp",
    description: "From the first walkthrough to a routine the crew can follow.",
    steps: [
      ["Plan the account", "Record the rooms, tasks, and service frequency. Use your own labor and supply assumptions when reviewing a bid."],
      ["Prepare the site", "Review the scope with the crew, set up shifts, and check that the right supplies will be available."],
      ["Review the work", "Use your work records to check completed visits and plan follow-up. Review hours and supplies before revisiting the price."],
    ],
  },
  {
    id: "crew-management",
    number: "02",
    title: "Crew management",
    image: "/workteams/field-operations.webp",
    description: "Give office teams and field crews a clear path through the workday.",
    steps: [
      ["Set up the week", "Build shifts and give crew members the job details they need before arriving."],
      ["Record the shift", "Use the same WorkTeams account in a browser or the installed app. Desktop clock-out does not require a notebook photo or video."],
      ["Review follow-up", "Use the phone app for end-of-shift video when a site supervisor requires it. Cleaning teams can choose to use the optional Communication Book for notebook photos."],
    ],
  },
  {
    id: "work-orders",
    number: "03",
    title: "Work orders and quality",
    image: "/workteams/field-operations.webp",
    description: "Turn a service issue into a task someone can own and follow through.",
    steps: [
      ["Record the issue", "Use a work order for the specific location and describe what needs to change. Add an owner and due date when you know them."],
      ["Follow the queue", "Use priority and status to separate active work from completed requests. The crew opens assigned work from its own account."],
      ["Verify the result", "Open the work order and review the outcome. Use the inspection record for a separate quality check where the company uses inspections."],
    ],
  },
  {
    id: "team-training",
    number: "04",
    title: "Team and training",
    image: "/workteams/crew-planning.webp",
    description: "Give people a clear starting point before their first shift.",
    steps: [
      ["Set up access", "A manager opens Team to review membership and the roles that fit the work. Crew members sign in with their own account."],
      ["Open training", "Use Training to find available instruction and review what a crew member needs to learn before working independently."],
      ["Keep work moving", "Post practical day-to-day information in the tools your company uses, and make sure new crew members know where to find their schedule and ask questions."],
    ],
  },
  {
    id: "clients-money",
    number: "05",
    title: "Clients, invoices and job costs",
    image: "/workteams/cleaning-crew.webp",
    description: "Follow a job from its agreed price to the numbers you review afterward.",
    steps: [
      ["Check the paperwork", "Review the agreement and service location before preparing invoices. Make sure amounts and terms reflect the work you agreed to do."],
      ["Review the invoice", "Use Invoices to review billing records and open drafts. Client access uses its own sign-in and applies only to the information shared with that client."],
      ["Review what the job cost", "Use Profitability and Money by Location to review the available sales and cost records. Verify hours, supplies, and any missing costs before relying on the result."],
    ],
  },
  {
    id: "staffing",
    number: "06",
    title: "Temporary staffing",
    image: "/workteams/crew-planning.webp",
    description: "A separate workflow for temporary staffing agencies.",
    hold: true,
    steps: [
      ["Plan an order", "Review the role, timing, and coverage required."],
      ["Review coverage", "Compare worker availability and qualifications against the order. Model offer coverage before making commitments."],
      ["Review the numbers", "Use staffing estimates to review loaded hourly costs, billing rates, and the effect of a shortfall."],
    ],
  },
];

const questions = [
  ["I already have a WorkTeams account. Where do I go?", "Owners, managers, and crew start at Team sign-in. What you see depends on the company, role, and plan assigned to you.", "/login", "Open team sign-in"],
  ["I forgot my WorkTeams password. What should I do?", "Start with the password reset page and use the email associated with your account. If you were invited or do not know which email was used, ask your company administrator before creating a second account.", "/forgot-password", "Open password reset"],
  ["I’m a client, not an employee. Where should I sign in?", "Use the client portal sign-in. If you were not invited or your account does not show the right property, contact the business that manages your service.", "/customer-login", "Open client portal sign-in"],
  ["Can I book temporary staffing now?", "No. Temporary staffing is closed, and WorkTeams is not accepting staffing bookings or applications."],
  ["Can I use the site and the installed app?", "Yes. They use the same WorkTeams account. Installation is optional: use your browser’s install option if offered, or bookmark the site."],
  ["Do I need a photo or video to clock out?", "Desktop clock-out does not require a notebook photo or video. If a site supervisor requires end-of-shift video, use the phone app. Cleaning teams can choose the optional Communication Book for notebook photos. A notebook photo is separate from a video."],
  ["My time or proof does not look right. Who should I tell?", "Tell your supervisor or company administrator so they can check the shift. For a product problem, email WorkTeams support with your browser or phone type and a short description. Do not send passwords, private videos, or payroll records."],
];

function Shell({ active, label, title, description, children }) {
  return (
    <div className={styles.site}>
      <a className={styles.skip} href="#workteams-guide">Skip to content</a>
      <header className={styles.top}>
        <div className={styles.bar}>
          <Link href="/product" className={styles.brand}><span aria-hidden="true" className={styles.mark}>WT</span> WorkTeams</Link>
          <nav className={styles.nav} aria-label="WorkTeams website">
            {navigation.map(([href, label]) => <Link key={href} href={href} aria-current={href === active ? "page" : undefined}>{label}</Link>)}
          </nav>
        </div>
      </header>
      <main id="workteams-guide" tabIndex={-1} className={styles.wrap}>
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>{label}</p>
            <h1>{title}</h1>
            <p className={styles.intro}>{description}</p>
          </div>
          <div className={styles.heroImage}>
            <Image src="/workteams/crew-planning.webp" alt="" width={900} height={600} sizes="(max-width: 760px) 100vw, 42vw" className={styles.heroPhoto} />
          </div>
        </header>
        {children}
      </main>
      <footer className={styles.footer}>
        <div className={styles.bar}>
          <Link href="/product">WorkTeams home</Link>
          <div className={styles.nav}>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/help#contact">Support</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function WorkflowsPage() {
  return (
    <Shell active="/features" label="WorkTeams workflows" title="From the first plan to the finished job." description="See how office teams and field crews organize work. Temporary staffing is shown for reference only and is closed.">
      <nav className={styles.jumps} aria-label="Workflow sections">
        {guides.map(guide => <a key={guide.id} href={`#${guide.id}`}>{guide.title}</a>)}
      </nav>
      <div className={styles.workflows}>
        {guides.map(guide => (
          <section key={guide.id} id={guide.id} className={styles.workflow} aria-labelledby={`${guide.id}-heading`}>
            <div className={styles.visual}>
              <Image src={guide.image} alt="" width={720} height={480} sizes="(max-width: 760px) 100vw, 35vw" className={styles.workflowPhoto} />
              <div className={styles.caption}>
                <p className={styles.eyebrow}>Workflow {guide.number}</p>
                <h2 id={`${guide.id}-heading`}>{guide.title}</h2>
                <p>{guide.description}</p>
                {!guide.hold && <Link href={`/features/${guide.id}`} className={styles.detailLink}>See what’s included →</Link>}
                {guide.hold && <p className={styles.hold}>Closed. WorkTeams is not accepting staffing bookings or applications.</p>}
              </div>
            </div>
            <ol className={styles.steps}>
              {guide.steps.map(([title, copy]) => <li key={title}><h3>{title}</h3><p>{copy}</p></li>)}
            </ol>
          </section>
        ))}
      </div>
      <div className={styles.cta}><div><h2>Need help with an existing account?</h2><p>Find the right sign-in or get help with your password.</p></div><Link href="/help" className={styles.action}>Open the help center</Link></div>
    </Shell>
  );
}

export function HelpGuidePage() {
  return (
    <Shell active="/help" label="WorkTeams help center" title="Get to the right place." description="Find your sign-in, recover your password, or figure out who to ask about a shift.">
      <div className={styles.helpGrid}>
        <section aria-labelledby="help-questions">
          <p className={styles.eyebrow}>Common questions</p>
          <h2 id="help-questions">Find an answer</h2>
          <div className={styles.questions}>
            {questions.map(([title, text, href, action]) => (
              <details key={title}><summary>{title}</summary><div className={styles.answer}><p>{text}</p>{href && <Link href={href}>{action}</Link>}</div></details>
            ))}
          </div>
        </section>
        <aside className={styles.contact} id="contact" aria-labelledby="contact-heading">
          <p className={styles.eyebrow}>Still need help?</p>
          <h2 id="contact-heading">Who to contact</h2>
          <p><strong>Company questions:</strong> Ask your company administrator about invitations, roles, or shift records. If you use the client portal, contact the business that invited you.</p>
          <p><strong>WorkTeams problems:</strong> Tell support what you were trying to do, what happened, and whether you were on a phone or computer.</p>
          <a href={`mailto:${SUPPORT_EMAIL}`} className={styles.action}>Email WorkTeams support</a>
        </aside>
      </div>
    </Shell>
  );
}

const workplaceExamples = {
  janitorial: [
    ["New contract", "At a new office, record the scope by room, estimate effort and supplies, and review the quote before sharing it. Once approved, turn the scope into tasks your crew can look up."],
    ["Service follow-up", "When an inspection identifies a missed area, review the record, create a follow-up work order and share only the appropriate update through the client portal."],
  ],
  "crew-management": [
    ["Before the shift", "A manager updates the schedule and site instructions from a computer. Crew members use their assigned account on site to see where they’re expected and when."],
    ["After the shift", "Review recorded time and any exceptions before exporting hours. Keep a failed upload separate from a missing punch, and contact your supervisor if a record needs correction."],
  ],
  "work-orders": [
    ["Missed service item", "Create one follow-up order for the affected site. Leave it open until the crew completes it and the right person has reviewed the result."],
  ],
  "team-training": [
    ["First week for a new hire", "Use the Team page to check their access, open Training for the relevant instruction, and have the new hire confirm they can see their own schedule."],
  ],
  "clients-money": [
    ["Month-end review", "Compare billed amounts with recorded job costs by location, check for anything missing, then decide whether the next quote needs a different rate."],
  ],
};

export function getWorkflowSlugs() {
  return guides.filter(guide => !guide.hold).map(guide => guide.id);
}

export function getGuide(workflow) {
  return guides.find(g => g.id === workflow && !g.hold);
}

export function GuidedWorkflowPage({ guide }) {
  return (
    <Shell active="/features" label="WorkTeams workflow" title={guide.title} description={guide.description}>
      <nav aria-label="Workflows" className={styles.jumps}>
        <Link href="/features">All workflows</Link>
        <Link href="/help">Account help</Link>
      </nav>
      <section className={styles.workflow} aria-label="Workflow steps">
        <div className={styles.visual}>
          <Image src={guide.image} alt="" width={720} height={480} sizes="(max-width: 760px) 100vw, 35vw" className={styles.workflowPhoto} />
        </div>
        <ol className={styles.steps}>
          {guide.steps.map(([title, copy]) => <li key={title}><h2>{title}</h2><p>{copy}</p></li>)}
        </ol>
      </section>
      <section className={styles.cta} aria-labelledby="example-heading">
        <div>
          <p className={styles.eyebrow}>On a real workday</p>
          <h2 id="example-heading">How teams use it</h2>
          {workplaceExamples[guide.id].map(([title, copy]) => <div key={title}><h3>{title}</h3><p>{copy}</p></div>)}
        </div>
        <Link className={styles.action} href="/login">Use your existing account</Link>
      </section>
    </Shell>
  );
}
