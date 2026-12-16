import Link from "next/link";
import { SUPPORT_EMAIL } from "../lib/app-url";
import styles from "./WorkTeamsWebAccess.module.css";

const desktopJobs = [
  ["Plan", "Build the week’s schedule and review job details before crews arrive."],
  ["Review", "Check recorded hours and export a CSV for your payroll provider."],
  ["Manage", "Open work orders, supply records and client tools when your plan and role allow them."],
];

const install = [
  ["iPhone or iPad", "Open WorkTeams in Safari. Tap Share, then Add to Home Screen if it’s available."],
  ["Android", "Open WorkTeams in Chrome. Open the browser menu and choose Install app or Add to Home screen if offered."],
  ["Windows or Mac", "Open WorkTeams in your browser. Check the address bar or browser menu for an install option, or keep the website bookmarked."],
];

export default function WorkTeamsWebAccess() {
  return (
    <section className={styles.section} id="access" aria-labelledby="wt-access-title">
      <div className={styles.intro}>
        <p className={styles.eyebrow}>WorkTeams at the office and on site</p>
        <h2 id="wt-access-title">Run the workday from your desk. Keep the crew connected on site.</h2>
        <p className={styles.lede}>
          Start on the WorkTeams website or open the installed app with the same WorkTeams
          account. Your company, role and plan determine what you can see and do.
        </p>
      </div>
      <div className={styles.grid}>
        <article className={styles.desktop}>
          <div className={styles.graphic} aria-hidden="true">
            <svg viewBox="0 0 460 200" fill="none" focusable="false">
              <rect x="22" y="16" width="334" height="163" rx="13" fill="#101e35" />
              <rect x="31" y="25" width="316" height="144" rx="7" fill="#eff5ff" />
              <rect x="31" y="25" width="316" height="24" rx="7" fill="#cfdef6" />
              <circle cx="47" cy="37" r="3" fill="#2c5288" />
              <circle cx="57" cy="37" r="3" fill="#2c5288" />
              <circle cx="67" cy="37" r="3" fill="#2c5288" />
              <rect x="43" y="61" width="63" height="95" rx="5" fill="#d9e7fb" />
              <path d="M54 77h37m-37 14h26m-26 14h34m-34 14h27" stroke="#617b9f" strokeWidth="3" strokeLinecap="round" />
              <rect x="119" y="61" width="214" height="95" rx="6" fill="#fff" />
              <path d="M135 77h96m-96 13h181m-181 19h181m-181 19h181m-181 19h181" stroke="#d2dfef" strokeWidth="2" strokeLinecap="round" />
              <path d="M141 100h51m18 19h39m-107 19h86" stroke="#2f65ad" strokeWidth="6" strokeLinecap="round" />
              <path d="M156 179h67m-34 0v14m-55 0h110" stroke="#101e35" strokeWidth="7" strokeLinecap="round" />
              <rect x="344" y="77" width="91" height="118" rx="13" fill="#101e35" />
              <rect x="352" y="86" width="75" height="100" rx="7" fill="#f6f9ff" />
              <path d="M371 105h36m-36 13h29" stroke="#2c5288" strokeWidth="3" strokeLinecap="round" />
              <rect x="364" y="135" width="51" height="23" rx="6" fill="#2f65ad" />
              <path d="m386 146 3 3 6-7" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M382 177h15" stroke="#617b9f" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>
          <h3>At the office</h3>
          <p>Desktop clock-out does not require a notebook photo or video.</p>
          <ul className={styles.jobs}>
            {desktopJobs.map(([title, copy]) => (
              <li key={title}><strong>{title}.</strong> {copy}</li>
            ))}
          </ul>
          <Link href="/login" className={styles.primary}>Sign in to WorkTeams</Link>
        </article>
        <article className={styles.field}>
          <h3>On the job site</h3>
          <p>Crew members use their existing sign-in to see shifts and record time. Use the phone app for end-of-shift video when a site supervisor requires proof. Cleaning teams can choose to use the optional Communication Book for notebook photos.</p>
          <h4>Keep WorkTeams handy</h4>
          <p>Installation is optional. The browser and installed app use the same account.</p>
          <div className={styles.install}>
            {install.map(([title, copy]) => (
              <details key={title}>
                <summary>{title}</summary>
                <p>{copy}</p>
              </details>
            ))}
          </div>
        </article>
      </div>
      <div className={styles.support} id="support">
        <div><strong>Need help getting in?</strong><p>Use the entry point that matches your account.</p></div>
        <div className={styles.links}>
          <Link href="/forgot-password">Reset your password</Link>
          <Link href="/customer-login">Client portal sign-in</Link>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Email WorkTeams support</a>
        </div>
      </div>
    </section>
  );
}
