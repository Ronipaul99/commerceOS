import {
  contentDocumentResponseSchema,
  contentDocumentsResponseSchema,
  contentKeySchema,
  billingProfileResponseSchema,
} from "@tiyas/shared";
import { adminGet } from "@/lib/admin-server";
import { ContentEditor } from "@/features/admin/content-editor";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminPageSkeleton } from "@/features/admin/loading-ui";
import { BillingEditor } from "@/features/admin/billing-editor";
import { legacyReels } from "@/features/reels/home-reels";
import { withExperienceSections } from "@/lib/experience-content";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  if (query.tab === "reels")
    redirect("/admin/content?tab=homepage&section=reels");
  return (
    <Suspense
      key={JSON.stringify(query)}
      fallback={<AdminPageSkeleton kind="cms" />}
    >
      <ContentPage query={query} />
    </Suspense>
  );
}
async function ContentPage({
  query,
}: {
  query: Record<string, string | undefined>;
}) {
  if (query.tab === "billing") {
    const { data } = await adminGet("/billing", billingProfileResponseSchema);
    return <BillingEditor profile={data} />;
  }
  const tab = ["homepage", "banners", "pages", "menus"].includes(
    query.tab ?? "",
  )
    ? query.tab!
    : "homepage";
  const candidate =
    tab === "menus"
      ? "navigation"
      : tab === "pages"
        ? (query.key ?? "page-new")
        : "homepage";
  const parsed = contentKeySchema.safeParse(candidate),
    key = parsed.success ? parsed.data : "page-new";
  const [{ data }, { data: documents }] = await Promise.all([
    tab === "pages" && !query.key
      ? Promise.resolve({ data: null })
      : adminGet(`/content/${key}`, contentDocumentResponseSchema),
    adminGet("/content", contentDocumentsResponseSchema),
  ]);
  const document =
    tab === "homepage" && data?.draft.type === "homepage"
      ? {
          ...data,
          draft: {
            ...data.draft,
            content: withExperienceSections(data.draft.content),
          },
        }
      : data;
  const needsLegacyReels =
    tab === "homepage" &&
    (!document ||
      (document.draft.type === "homepage" &&
        document.draft.content.sections.some(
          (section) =>
            section.kind === "reels" && section.reelLinks === undefined,
        )));
  const previousReels = needsLegacyReels
    ? (await legacyReels()).map(({ id, title, instagramUrl }) => ({
        id,
        title,
        instagramUrl,
      }))
    : [];
  return (
    <ContentEditor
      key={`${key}-${tab}-${tab === "pages" && !query.key ? "new" : "saved"}-${query.section ?? ""}`}
      document={document}
      documents={documents}
      tab={tab}
      documentKey={key}
      initialSection={
        tab === "homepage" && query.section === "reels" ? "reels" : undefined
      }
      previousReels={previousReels}
    />
  );
}
