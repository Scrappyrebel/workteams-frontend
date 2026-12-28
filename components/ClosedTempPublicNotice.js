"use client";

import Link from "next/link";
import { PublicUpdateScope } from "./RidgefrontUpdate";
import { LangSwitch, PublicLangProvider, usePublicLang } from "./PublicLang";
import { publicBrochureHref } from "../lib/public-i18n.mjs";

function ClosedNotice() {
  const { lang, t } = usePublicLang();
  const n = t.tempNotice;
  return (
    <main lang={lang} className="site-shell" style={{ maxWidth: 680 }}>
      <PublicUpdateScope appId="workteams" />
      <div className="wt2-lang-bar"><LangSwitch /></div>
      <section role="status" aria-label={n.aria} style={{background:"#fff4d6",border:"3px solid #b76b00",borderRadius:12,color:"#3c2809",padding:"16px 20px",margin:"16px auto 24px",textAlign:"center"}}>
        <h1 style={{fontSize:"clamp(1.15rem,3vw,1.6rem)",letterSpacing:".025em"}}>{n.tag}</h1>
        <p style={{margin:"8px 0 5px",fontWeight:700}}>{n.line1}</p>
        <p style={{margin:0}}>{n.line2}</p>
      </section>
      <Link href={publicBrochureHref(lang, "/preview")} className="back-link">← {t.preview.browse}</Link>
    </main>
  );
}

// Public presentation only. Do not mount the original staffing screens,
// forms or configuration fetches while the existing release gate is off.
export default function ClosedTempPublicNotice() {
  return <PublicLangProvider page="temp"><ClosedNotice /></PublicLangProvider>;
}
