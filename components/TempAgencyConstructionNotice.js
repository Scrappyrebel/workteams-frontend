"use client";

// Bilingual (Kelly, 2026-12-19): reads the public-page language when it sits
// inside <PublicLangProvider> (the signed-out /temp pages). Everywhere else,
// including the signed-in staffing screens, there is no provider, so it
// shows the original English below, exactly as before.
import { usePublicLang } from "./PublicLang";

export default function TempAgencyConstructionNotice() {
 const { lang, t } = usePublicLang();
 if (lang === "es") {
  const n = t.tempNotice;
  return <aside aria-label={n.aria} role="status" style={{background:"#fff4d6",border:"3px solid #b76b00",borderRadius:12,color:"#3c2809",padding:"16px 20px",margin:"16px auto 24px",maxWidth:1120,boxShadow:"0 2px 12px rgba(0,0,0,.12)",textAlign:"center"}}>
   <strong style={{display:"block",fontSize:"clamp(1.15rem,3vw,1.6rem)",letterSpacing:".025em"}}>{n.tag}</strong>
   <p style={{margin:"8px 0 5px",fontWeight:700}}>{n.line1}</p>
   <p style={{margin:0}}>{n.line2}</p>
  </aside>;
 }
 return <aside aria-label="Temp agency availability" role="status" style={{background:"#fff4d6",border:"3px solid #b76b00",borderRadius:12,color:"#3c2809",padding:"16px 20px",margin:"16px auto 24px",maxWidth:1120,boxShadow:"0 2px 12px rgba(0,0,0,.12)",textAlign:"center"}}>
  <strong style={{display:"block",fontSize:"clamp(1.15rem,3vw,1.6rem)",letterSpacing:".025em"}}>🚧 UNDER CONSTRUCTION — TEMP AGENCY</strong>
  <p style={{margin:"8px 0 5px",fontWeight:700}}>The temp agency is still being built and tested.</p>
  <p style={{margin:0}}>It is not part of the December 15 launch. It will be available at a later date. Please check back for release updates.</p>
 </aside>;
}
