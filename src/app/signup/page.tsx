import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/forms/AuthForm";
import { getCurrentUser } from "@/server/auth";

export const metadata: Metadata = { title: "Create an account — USVisa Desk" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect("/updates");
  return (
    <main className="auth-page">
      <AuthForm mode="signup" next={next} />
    </main>
  );
}
