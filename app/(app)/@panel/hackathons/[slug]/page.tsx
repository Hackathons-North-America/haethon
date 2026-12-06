import { HackathonDetailView } from "@/components/hackathon-detail-view";
import { HackathonSidePanel } from "@/components/hackathon-side-panel";
import { getCurrentUserId } from "@/lib/auth";
import { getHackathonPageData, getHackathonViewerData } from "@/lib/hackathons/detail-data";

/* The side panel on a direct visit to /hackathons/[slug] (a shared or Discord
   link, or a reload), opened over the catalog that app/(app)/hackathons/[slug]
   renders. Client-side navigation is intercepted by @panel/(.)hackathons
   instead. */
export default async function HackathonDirectPanelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [pageData, userId] = await Promise.all([getHackathonPageData(slug), getCurrentUserId()]);

  // The page underneath already renders the 404.
  if (!pageData) {
    return null;
  }

  const viewer = await getHackathonViewerData(userId, slug);

  return (
    <HackathonSidePanel directEntry>
      <HackathonDetailView data={pageData} variant="panel" viewer={viewer} />
    </HackathonSidePanel>
  );
}
