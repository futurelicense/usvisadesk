import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/forms/AuthForm";
import { getCurrentUser } from "@/server/auth";

export const metadata: Metadata = { title: "Sign in — USVisa Desk" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect(next?.startsWith("/") && !next.startsWith("//") ? next : "/updates");
  return (
    <main className="auth-page">
      <AuthForm mode="login" next={next} />
    </main>
  );
}
