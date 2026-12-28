import ClosedTempPublicNotice from "../../components/ClosedTempPublicNotice";
import { TEMP_AGENCY_OPEN } from "../../lib/temp-agency-release.mjs";

export default function TempPublicLayout({ children }) {
  if (!TEMP_AGENCY_OPEN) {
    return <ClosedTempPublicNotice />;
  }
  return children;
}
