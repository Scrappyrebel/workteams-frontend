import { notFound } from "next/navigation";
import { GuidedWorkflowPage, getGuide, getWorkflowSlugs } from "../../../components/WorkTeamsPublicGuide";

export const dynamicParams = false;
export function generateStaticParams() {
  return getWorkflowSlugs().map(workflow => ({ workflow }));
}

export async function generateMetadata({ params }) {
  const guide = getGuide((await params).workflow);
  if (!guide) return {};
  return { title: guide.title + " | WorkTeams", description: guide.description };
}

export default async function WorkflowPage({ params }) {
  const guide = getGuide((await params).workflow);
  if (!guide) notFound();
  return <GuidedWorkflowPage guide={guide} />;
}
