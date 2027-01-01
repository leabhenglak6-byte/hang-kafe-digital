import { PublicMenu } from "./public-menu";

export const dynamic = "force-dynamic";

export default async function MenuPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ table?: string | string[] }>;
}) {
  const { slug } = await params;
  const { table } = await searchParams;
  return <PublicMenu slug={slug} tableId={typeof table === "string" ? table : undefined}/>;
}
