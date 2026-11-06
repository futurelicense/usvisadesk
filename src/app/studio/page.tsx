import type { Metadata } from "next";
import Studio from "@/components/studio/StudioLoader";
import { readStore } from "@/lib/store";
import "./studio.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Studio — USVisa Desk",
  description: "Turn U.S. visa and green card updates into branded social graphics.",
};

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string | string[] }>;
}) {
  const { item } = await searchParams;
  const { items } = await readStore();
  return <Studio items={items} initialItemId={typeof item === "string" ? item : undefined} />;
}
