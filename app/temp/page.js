import TempLandingClient from "./TempLandingClient";
import { TEMP_AGENCY_OPEN } from "../../lib/temp-agency-release.mjs";

export const metadata = TEMP_AGENCY_OPEN ? {
  title: "Lilly B's Temp Cleaning Staffing | Temp Cleaners On Demand",
  description:
    "Background-checked temp cleaners for offices, homes, construction cleanup, and warehouses in east-central Missouri. One hourly rate, temp-to-hire available.",
} : {
  title: "Temporary Staffing | WorkTeams",
  description: "Temporary staffing is not open yet.",
};

export default function TempPage() {
  return <TempLandingClient />;
}
