import TempAgencyConstructionNotice from "../../components/TempAgencyConstructionNotice";
import { PublicLangProvider, LangSwitch } from "../../components/PublicLang";
import { TEMP_AGENCY_OPEN } from "../../lib/temp-agency-release.mjs";

export default function TempPublicLayout({ children }) {
  if (!TEMP_AGENCY_OPEN) {
    // Bilingual closed notice (Kelly, 2026-12-19): English/Español switch
    // above the same under-construction notice. Nothing else changes.
    return (
      <PublicLangProvider page="temp">
        <main className="site-shell">
          <div className="wt2-lang-bar"><LangSwitch /></div>
          <TempAgencyConstructionNotice />
        </main>
      </PublicLangProvider>
    );
  }
  return children;
}
