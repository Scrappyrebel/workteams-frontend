"use client";

import Link from "next/link";
import { useCompany } from "../../../../lib/company-context";
import { roleRank } from "../../../../lib/roles";
import { canUseWithRole } from "../../../../lib/tiers";
import styles from "./Workspace.module.css";

const groups = [
  { title: "Plan the workday", intro: "Get assignments, job details and work orders in one place.", links: [
    ["myschedule", "my-schedule", "My schedule", "See your upcoming assignments."],
    ["scheduling", "schedule", "Schedule", "Open the company schedule in your existing role."],
    ["workorders", "work-orders", "Work orders", "Find open, assigned and completed work."],
    ["locations", "locations", "Locations", "Review job sites and site instructions.", "supervisor"],
    ["inspections", "inspections", "Inspections", "Open the job quality and inspection tools.", "supervisor"],
    ["supplies", "supplies", "Inventory", "Check supply records for the work ahead."],
  ] },
  { title: "People and training", intro: "Find the people, instructions and hours that keep work organized.", links: [
    ["team", "team", "Team", "See the team directory and the controls available to your role."],
    ["training", "training", "Training", "Open company training and review next steps."],
    ["messaging", "messages", "Messages", "Open company communications."],
    ["payroll", "payroll", "Hours and payroll", "Review the hours your account can access."],
  ] },
  { title: "Bids, clients and job costs", intro: "Move from an estimate to the information you need to manage the job.", links: [
    ["walkthroughs", "walkthroughs", "Walkthroughs", "Record the scope and measurements for a job.", "manager"],
    ["bidding", "bids", "Bids", "Open estimates and work on draft pricing.", "manager"],
    ["contracts", "contracts", "Contracts", "Review and manage agreements.", "manager"],
    ["portal", "client-portal", "Client portal", "Manage the service information you share with clients.", "manager"],
    ["invoices", "invoices", "Invoices", "Open invoice records and drafts.", "manager"],
    ["profitability", "profitability", "Profitability", "Review job revenue and costs.", "manager"],
    ["locationmoney", "location-money", "Money by location", "Review financial information by site.", "manager"],
  ] },
];

export default function WorkspacePage() {
  const { company, member, loading } = useCompany();
  if (loading || !company || !member) return <p>Loading your workspace…</p>;
  const role = member.role;
  const companyPath = `/app/${company.id}`;
  const canOpen = ([key, , , , minimum]) => (!minimum || roleRank(role) >= roleRank(minimum))
    && canUseWithRole(company.effectiveTier ?? company.tier, key, role);

  return (
    <div className={styles.workspace}>
      <header className={styles.hero}>
        <p className={styles.kicker}>WORKTEAMS WORKSPACE</p>
        <h1>Run your workday</h1>
        <p>{company.name} · Open your existing tools and records without leaving WorkTeams.</p>
        <Link href={companyPath}>Back to dashboard</Link>
      </header>

      {groups.map(({ title, intro, links }, index) => {
        const visible = links.filter(canOpen);
        if (!visible.length) return null;
        return <section key={title} className={styles.section} aria-labelledby={`workspace-section-${index}`}>
          <h2 id={`workspace-section-${index}`}>{title}</h2>
          <p>{intro}</p>
          <ul className={styles.grid}>
            {visible.map(([key, path, name, summary]) =>
              <li key={key}>
                <Link prefetch={false} href={`${companyPath}/${path}`} className={styles.card}>
                  <strong>{name}</strong><span>{summary}</span><span aria-hidden="true">→</span>
                </Link>
              </li>
            )}
          </ul>
        </section>;
      })}
    </div>
  );
}
