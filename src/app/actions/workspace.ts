"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { paletteFor } from "@/lib/industry";
import { normalizeBrand } from "@/lib/studio/design";
import { PALETTES } from "@/lib/studio/draft";
import type { Brand } from "@/lib/studio/types";
import { requireUser } from "@/server/auth";
import { getNiche } from "@/server/feed";
import {
  createWorkspace,
  deleteDraft,
  requireWorkspace,
  setBookmark,
  setFollows,
  updateWorkspace,
  workspaceForUser,
} from "@/server/workspace";

const MAX_LOGO_BYTES = 500_000;

async function logoFromForm(form: FormData): Promise<string | null | undefined> {
  if (form.get("removeLogo") === "on") return null;
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0) return undefined;
  if (file.size > MAX_LOGO_BYTES) throw new Error("That logo is over 500 KB. Please use a smaller file.");
  if (!["image/png", "image/jpeg", "image/svg+xml"].includes(file.type)) throw new Error("Use a PNG, JPEG, or SVG logo.");
  return `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
}

function brandFromForm(form: FormData, current: Brand, logo: string | null | undefined): Brand {
  const preset = PALETTES.find((p) => p.label === form.get("palette"))?.palette;
  return normalizeBrand({
    ...current,
    name: String(form.get("brandName") ?? current.name),
    handle: String(form.get("handle") ?? current.handle),
    font: form.get("font") ?? current.font,
    palette: preset ?? current.palette,
    logo: logo === undefined ? current.logo : logo,
  });
}

export interface FormState {
  error?: string;
  saved?: boolean;
}

export async function completeOnboarding(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("/onboarding");
  if (await workspaceForUser(user.id)) redirect("/updates");

  const name = String(form.get("workspaceName") ?? "").trim().slice(0, 120);
  const niche = await getNiche(String(form.get("nicheId") ?? ""));
  if (!name) return { error: "Name your workspace." };
  if (!niche || niche.status !== "active") return { error: "Choose an industry." };

  let logo: string | null | undefined;
  try {
    logo = await logoFromForm(form);
  } catch (err) {
    return { error: (err as Error).message };
  }
  await createWorkspace(user, {
    name,
    nicheId: niche.id,
    // Each niche's checkboxes have their own name, so only the chosen niche's sources count.
    sourceIds: form.getAll(`sources:${niche.id}`).map(String),
    // Setup lists the pinned links as checkboxes, so only the ticked ones are followed.
    includeDefaultReferences: false,
    brand: brandFromForm(form, normalizeBrand({ name, palette: paletteFor(niche.settings) }), logo),
  });
  const next = String(form.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") && next !== "/onboarding" ? next : "/updates");
}

export async function saveWorkspaceSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireWorkspace("/workspace");
  let logo: string | null | undefined;
  try {
    logo = await logoFromForm(form);
  } catch (err) {
    return { error: (err as Error).message };
  }
  const name = String(form.get("workspaceName") ?? "").trim().slice(0, 120);
  if (!name) return { error: "Name your workspace." };
  await updateWorkspace(ctx, { name, brand: brandFromForm(form, ctx.workspace.brand, logo) });
  await setFollows(ctx, form.getAll("sources").map(String));
  revalidatePath("/", "layout");
  return { saved: true };
}

export async function toggleBookmark(form: FormData): Promise<void> {
  const ctx = await requireWorkspace();
  const updateId = String(form.get("updateId") ?? "");
  await setBookmark(ctx, updateId, form.get("save") === "1");
  revalidatePath("/updates");
  revalidatePath("/saved");
}

export async function removeDraft(form: FormData): Promise<void> {
  const ctx = await requireWorkspace();
  await deleteDraft(ctx, String(form.get("draftId") ?? ""));
  revalidatePath("/drafts");
}
