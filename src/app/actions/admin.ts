"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  AdminInputError,
  createNiche,
  createSource,
  getSource,
  parseTopics,
  previewSource,
  readFiltersForm,
  readIndustrySettingsForm,
  readSourceForm,
  removeAssignment,
  saveAssignment,
  setNicheStatus,
  setSourceStatus,
  updateNiche,
  updateSource,
} from "@/server/admin";
import { requireAdmin } from "@/server/auth";
import { describeError } from "@/server/connectors";
import { refreshSource } from "@/server/ingest/scheduler";
import { UnsafeUrlError } from "@/server/net";

// Every action re-checks admin rights: Server Actions can be called directly by POST.

/** What was submitted, so the form can show it again: React resets forms after an action. */
export type FormValues = Record<string, string>;

function formValues(form: FormData): FormValues {
  const values: FormValues = {};
  for (const [key, value] of form.entries()) if (typeof value === "string" && !key.startsWith("$")) values[key] = value;
  return values;
}

export interface SourceFormState {
  values?: FormValues;
  error?: string;
  preview?: { title: string; url: string; publishedAt: string; publisher: string }[];
  previewedAt?: number;
}

const message = (err: unknown) =>
  err instanceof AdminInputError || err instanceof UnsafeUrlError ? err.message : `Couldn't read the source: ${describeError(err)}`;

/** One form, three buttons: preview, save as a draft, or save and enable. */
export async function submitSourceForm(_prev: SourceFormState, form: FormData): Promise<SourceFormState> {
  await requireAdmin();
  const values = formValues(form);
  const result = await handleSourceForm(form);
  return { ...result, values };
}

async function handleSourceForm(form: FormData): Promise<Omit<SourceFormState, "values">> {
  const intent = String(form.get("intent") ?? "preview");
  const id = String(form.get("id") ?? "");
  let input;
  try {
    input = readSourceForm(form);
  } catch (err) {
    return { error: message(err) };
  }

  if (intent === "preview") {
    try {
      const items = await previewSource(input);
      if (!items.length && input.connector !== "reference") return { error: "The source responded but had no usable items." };
      return {
        preview: items.map((i) => ({ title: i.title, url: i.url, publishedAt: i.publishedAt, publisher: i.publisher })),
        previewedAt: Date.now(),
      };
    } catch (err) {
      return { error: message(err) };
    }
  }

  try {
    if (id) {
      await updateSource(id, input);
    } else {
      // A new feed must preview cleanly before it can be enabled.
      if (intent === "enable" && input.connector !== "reference") await previewSource(input);
      const newId = await createSource(input, intent === "enable");
      revalidatePath("/admin/sources");
      redirect(`/admin/sources/${newId}?created=1`);
    }
  } catch (err) {
    if ((err as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw err;
    return { error: message(err) };
  }
  revalidatePath("/admin/sources");
  revalidatePath(`/admin/sources/${id}`);
  return {};
}

export async function changeSourceStatus(form: FormData): Promise<void> {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const status = form.get("status") === "paused" ? "paused" : "active";
  await setSourceStatus(id, status);
  revalidatePath("/admin/sources");
  revalidatePath(`/admin/sources/${id}`);
}

export async function refreshNow(form: FormData): Promise<void> {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const source = await getSource(id);
  if (source?.status === "active") await refreshSource(id, "manual");
  revalidatePath("/admin/sources");
  revalidatePath(`/admin/sources/${id}`);
}

export async function saveSourceAssignment(form: FormData): Promise<void> {
  await requireAdmin();
  const sourceId = String(form.get("sourceId") ?? "");
  const nicheId = String(form.get("nicheId") ?? "");
  if (form.get("intent") === "remove") {
    await removeAssignment(sourceId, nicheId);
  } else {
    await saveAssignment(sourceId, nicheId, readFiltersForm(form), form.get("isDefault") === "on");
  }
  revalidatePath(`/admin/sources/${sourceId}`);
}

export interface NicheFormState {
  values?: FormValues;
  error?: string;
  saved?: boolean;
}

export async function submitNicheForm(_prev: NicheFormState, form: FormData): Promise<NicheFormState> {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const input = {
    name: String(form.get("name") ?? ""),
    slug: String(form.get("slug") ?? ""),
    description: String(form.get("description") ?? ""),
    topics: parseTopics(String(form.get("topics") ?? "")),
    settings: readIndustrySettingsForm(form),
  };
  try {
    if (id) {
      await updateNiche(id, input);
    } else {
      const newId = await createNiche(input);
      redirect(`/admin/niches/${newId}`);
    }
  } catch (err) {
    if ((err as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw err;
    return { error: err instanceof AdminInputError ? err.message : "Couldn't save the niche.", values: formValues(form) };
  }
  revalidatePath("/admin/niches");
  return { saved: true };
}

export async function changeNicheStatus(form: FormData): Promise<void> {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  await setNicheStatus(id, form.get("status") === "archived" ? "archived" : "active");
  revalidatePath("/admin/niches");
  revalidatePath(`/admin/niches/${id}`);
}
