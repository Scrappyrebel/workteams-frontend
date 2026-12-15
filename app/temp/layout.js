import TempAgencyConstructionNotice from "../../components/TempAgencyConstructionNotice";
import { TEMP_AGENCY_OPEN } from "../../lib/temp-agency-release.mjs";

export default function TempPublicLayout({ children }) {
  if (!TEMP_AGENCY_OPEN) {
    return <main className="site-shell"><TempAgencyConstructionNotice /></main>;
  }
  return children;
}
