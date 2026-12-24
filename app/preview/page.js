import LandingContent from "../../components/LandingContent";

export const metadata = {
  title: "WorkTeams | Public preview",
  description: "Browse WorkTeams features and listed plans. New registrations and purchases are not open.",
};

// Public landing only. Existing signed-in home/app routing is unchanged.
export default function PublicPreviewPage() {
  return <LandingContent homeHref="/preview" />;
}
