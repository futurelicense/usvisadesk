import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/forms/AuthForm";
import { AuthFrame } from "@/components/forms/AuthFrame";
import { getCurrentUser } from "@/server/auth";
import { googleEnabled } from "@/server/google";

export const metadata: Metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  if (await getCurrentUser()) redirect(next?.startsWith("/") && !next.startsWith("//") ? next : "/updates");
  return (
    <AuthFrame>
      <AuthForm mode="login" next={next} googleEnabled={googleEnabled()} error={error?.slice(0, 200)} />
    </AuthFrame>
  );
}
