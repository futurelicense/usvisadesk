"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/server/auth";
import { AdminActionError, extendTrial, restoreUser, signOutEverywhere, suspendUser } from "@/server/admin-dashboard";

export interface AdminActionState {
  ok?: string;
  error?: string;
}

async function run(fn: (adminId: string) => Promise<string>, paths: string[]): Promise<AdminActionState> {
  const admin = await requireAdmin();
  try {
    const ok = await fn(admin.id);
    for (const p of paths) revalidatePath(p);
    return { ok };
  } catch (err) {
    if (err instanceof AdminActionError) return { error: err.message };
    throw err;
  }
}

export async function extendTrialAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const id = String(form.get("workspaceId") ?? "");
  const days = Number(form.get("days"));
  return run(async (adminId) => {
    const until = await extendTrial(adminId, id, days);
    return `Trial now ends ${new Date(until).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.`;
  }, ["/admin", "/admin/workspaces", `/admin/workspaces/${id}`]);
}

export async function suspendUserAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const id = String(form.get("userId") ?? "");
  const reason = String(form.get("reason") ?? "");
  const back = String(form.get("back") ?? "/admin/users");
  return run(async (adminId) => {
    await suspendUser(adminId, id, reason);
    return "Suspended and signed out everywhere.";
  }, ["/admin", "/admin/users", back]);
}

export async function restoreUserAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const id = String(form.get("userId") ?? "");
  const back = String(form.get("back") ?? "/admin/users");
  return run(async (adminId) => {
    await restoreUser(adminId, id);
    return "Restored. They can sign in again.";
  }, ["/admin", "/admin/users", back]);
}

export async function signOutUserAction(_prev: AdminActionState, form: FormData): Promise<AdminActionState> {
  const id = String(form.get("userId") ?? "");
  const back = String(form.get("back") ?? "/admin/users");
  return run(async (adminId) => {
    const n = await signOutEverywhere(adminId, id);
    return n ? `Signed out of ${n} session${n === 1 ? "" : "s"}.` : "They weren't signed in anywhere.";
  }, ["/admin/users", back]);
}
