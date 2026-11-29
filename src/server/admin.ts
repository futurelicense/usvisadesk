import { parseKeywordList, type AssignmentFilters, type Connector, type SourceConfig, type Topic } from "@/lib/catalog";
import { normalizeIndustrySettings, type IndustrySettings } from "@/lib/industry";
import { TEMPLATES } from "@/lib/studio/draft";
import { fetchSourceItems, federalRegisterUrl, type FetchedItem } from "./connectors";
import { jsonb, sql } from "./db";

/** Platform-admin catalog operations. Callers must have checked requireAdmin() first. */

export interface SourceHealth {
  id: string;
  slug: string;
  name: string;
  connector: Connector;
  url: string;
  tier: "official" | "news";
  status: "draft" | "active" | "paused";
  refreshMinutes: number;
  config: SourceConfig;
  lastAttemptAt: Date | null;
  lastSuccessAt: Date | null;
  latestItemAt: Date | null;
  lastNewItems: number | null;
  lastError: string | null;
  nextRunAt: Date | null;
  running: boolean;
  itemCount: number;
  niches: { id: string; name: string }[];
}

export async function listSources(): Promise<SourceHealth[]> {
  return sql<SourceHealth[]>`
    select s.id, s.slug, s.name, s.connector, s.url, s.tier, s.status, s.config,
           s.refresh_minutes as "refreshMinutes",
           s.last_attempt_at as "lastAttemptAt", s.last_success_at as "lastSuccessAt",
           s.latest_item_at as "latestItemAt", s.last_new_items as "lastNewItems",
           s.last_error as "lastError", s.next_run_at as "nextRunAt",
           coalesce(s.locked_until > now(), false) as running,
           (select count(*)::int from update_sources us where us.source_id = s.id) as "itemCount",
           coalesce((select json_agg(json_build_object('id', n.id, 'name', n.name) order by n.name)
                       from source_niches sn join niches n on n.id = sn.niche_id where sn.source_id = s.id), '[]') as niches
      from sources s
     order by s.connector = 'reference', s.name`;
}

export async function getSource(id: string): Promise<SourceHealth | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await listSources()).find((s) => s.id === id) ?? null;
}

export async function recentRuns(sourceId: string) {
  return sql<{ id: number; trigger: string; status: string; startedAt: Date; finishedAt: Date | null; fetched: number | null; newItems: number | null; error: string | null }[]>`
    select id, trigger, status, started_at as "startedAt", finished_at as "finishedAt", fetched,
           new_items as "newItems", error
      from refresh_runs where source_id = ${sourceId} order by started_at desc limit 10`;
}

export async function sourceAssignments(sourceId: string) {
  return sql<{ nicheId: string; nicheName: string; filters: AssignmentFilters; isDefault: boolean }[]>`
    select sn.niche_id as "nicheId", n.name as "nicheName", sn.filters, sn.is_default as "isDefault"
      from source_niches sn join niches n on n.id = sn.niche_id
     where sn.source_id = ${sourceId} order by n.name`;
}

// Forms --------------------------------------------------------------------

export interface SourceInput {
  name: string;
  slug: string;
  connector: Connector;
  url: string;
  tier: "official" | "news";
  refreshMinutes: number;
  config: SourceConfig;
}

export class AdminInputError extends Error {}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Reads and checks the source form. Throws AdminInputError with a message for the admin. */
export function readSourceForm(form: FormData): SourceInput {
  const name = String(form.get("name") ?? "").trim();
  const connector = String(form.get("connector") ?? "rss") as Connector;
  const url = String(form.get("url") ?? "").trim();
  const tier = form.get("tier") === "news" ? "news" : "official";
  const refreshMinutes = Number(form.get("refreshMinutes") ?? 60);
  if (!name) throw new AdminInputError("Give the source a name.");
  if (!["rss", "federal_register", "reference"].includes(connector)) throw new AdminInputError("Choose a supported connector.");
  if (!Number.isInteger(refreshMinutes) || refreshMinutes < 5 || refreshMinutes > 10080) {
    throw new AdminInputError("The refresh interval must be between 5 minutes and 7 days.");
  }

  const config: SourceConfig = {};
  const alwaysTopics = parseKeywordList(String(form.get("alwaysTopics") ?? ""));
  if (alwaysTopics.length) config.alwaysTopics = alwaysTopics;

  if (connector === "rss" || connector === "reference") {
    if (!/^https?:\/\/\S+$/i.test(url)) throw new AdminInputError("Enter the full feed or page URL, starting with https://.");
    if (connector === "rss") {
      if (form.get("googleNews") === "on") config.googleNews = true;
      if (form.get("requireGovPublisher") === "on") config.requireGovPublisher = true;
    }
  } else {
    config.mode = form.get("frMode") === "public_inspection" ? "public_inspection" : "documents";
    const agencies = parseKeywordList(String(form.get("agencies") ?? ""));
    if (agencies.some((a) => !/^[a-z0-9-]+$/.test(a))) {
      throw new AdminInputError("Agencies must be Federal Register agency slugs, such as labor-department.");
    }
    if (agencies.length) config.agencies = agencies;
    const term = String(form.get("term") ?? "").trim();
    if (term) config.term = term.slice(0, 500);
    const perPage = Number(form.get("perPage") ?? 25);
    config.perPage = Number.isInteger(perPage) ? Math.min(Math.max(perPage, 1), 100) : 25;
  }

  const slug = slugify(String(form.get("slug") ?? "") || name);
  if (!slug) throw new AdminInputError("Give the source a name with letters or numbers.");
  return {
    name: name.slice(0, 120),
    slug,
    connector,
    url: connector === "federal_register" ? federalRegisterUrl(config) : url,
    tier,
    refreshMinutes,
    config,
  };
}

export function readFiltersForm(form: FormData, prefix = ""): AssignmentFilters {
  const list = (key: string) => parseKeywordList(String(form.get(prefix + key) ?? ""));
  const filters: AssignmentFilters = {};
  if (list("include").length) filters.include = list("include");
  if (form.get(prefix + "includeIn") === "title") filters.includeIn = "title";
  if (list("exclude").length) filters.exclude = list("exclude");
  if (list("topics").length) filters.topics = list("topics");
  if (list("locations").length) filters.locations = list("locations");
  return filters;
}

/** Fetches a source without saving anything, so an admin can check it before enabling. */
export async function previewSource(input: SourceInput): Promise<FetchedItem[]> {
  if (input.connector === "reference") return [];
  return (await fetchSourceItems(input)).slice(0, 15);
}

export async function createSource(input: SourceInput, enable: boolean): Promise<string> {
  try {
    const [row] = await sql<{ id: string }[]>`
      insert into sources (slug, name, connector, url, tier, refresh_minutes, config, status, next_run_at)
      values (${input.slug}, ${input.name}, ${input.connector}, ${input.url}, ${input.tier}, ${input.refreshMinutes},
              ${jsonb(input.config)}, ${enable ? "active" : "draft"}, ${enable ? new Date() : null})
      returning id`;
    return row.id;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new AdminInputError("A source with that slug already exists.");
    throw err;
  }
}

export async function updateSource(id: string, input: SourceInput): Promise<void> {
  try {
    await sql`
      update sources
         set slug = ${input.slug}, name = ${input.name}, connector = ${input.connector}, url = ${input.url},
             tier = ${input.tier}, refresh_minutes = ${input.refreshMinutes}, config = ${jsonb(input.config)},
             updated_at = now()
       where id = ${id}`;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new AdminInputError("A source with that slug already exists.");
    throw err;
  }
}

/** Enable, pause, or resume. Enabling or resuming schedules a refresh right away. */
export async function setSourceStatus(id: string, status: "active" | "paused"): Promise<void> {
  await sql`
    update sources
       set status = ${status},
           next_run_at = case when ${status} = 'active' then now() else next_run_at end,
           updated_at = now()
     where id = ${id}`;
}

export async function saveAssignment(sourceId: string, nicheId: string, filters: AssignmentFilters, isDefault: boolean): Promise<void> {
  await sql`
    insert into source_niches (source_id, niche_id, filters, is_default)
    values (${sourceId}, ${nicheId}, ${jsonb(filters)}, ${isDefault})
    on conflict (source_id, niche_id) do update set filters = excluded.filters, is_default = excluded.is_default`;
}

export async function removeAssignment(sourceId: string, nicheId: string): Promise<void> {
  await sql`delete from source_niches where source_id = ${sourceId} and niche_id = ${nicheId}`;
}

// Niches -------------------------------------------------------------------

/**
 * Topics are edited as lines of "Label [id] (title): keyword, keyword". The [id] keeps a
 * topic's identity when its label is edited, since filters and templates refer to it; new
 * topics can leave it out and get one made from the label. (title) means match titles only.
 */
export function parseTopics(text: string): Topic[] {
  const topics: Topic[] = [];
  const seen = new Set<string>();
  // Browsers submit textarea line breaks as \r\n.
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:[(]+?)\s*(?:\[([a-z0-9-]+)\])?\s*(\(title\))?\s*:\s*(.*)$/i);
    if (!match) continue;
    const label = match[1].trim();
    const slug = (match[2] || slugify(label)).toLowerCase();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    topics.push({ slug, label, keywords: parseKeywordList(match[4]), ...(match[3] ? { titleOnly: true } : {}) });
  }
  return topics;
}

export function formatTopics(topics: Topic[]): string {
  return topics.map((t) => `${t.label} [${t.slug}]${t.titleOnly ? " (title)" : ""}: ${t.keywords.join(", ")}`).join("\n");
}

/** Reads the industry pack fields from the industry form. */
export function readIndustrySettingsForm(form: FormData): IndustrySettings {
  const templateLabels: Record<string, { label: string; badge: string }> = {};
  for (const id of Object.keys(TEMPLATES)) {
    templateLabels[id] = {
      label: String(form.get(`template_${id}_label`) ?? ""),
      badge: String(form.get(`template_${id}_badge`) ?? ""),
    };
  }
  return normalizeIndustrySettings({
    disclaimer: String(form.get("disclaimer") ?? ""),
    aiAudience: String(form.get("aiAudience") ?? ""),
    aiGuidance: String(form.get("aiGuidance") ?? ""),
    requireVerification: form.get("requireVerification") === "on",
    defaultPalette: String(form.get("defaultPalette") ?? ""),
    originalBadge: String(form.get("originalBadge") ?? ""),
    templateLabels,
  });
}

export async function createNiche(input: {
  name: string;
  slug: string;
  description: string;
  topics: Topic[];
  settings: IndustrySettings;
}): Promise<string> {
  const slug = slugify(input.slug || input.name);
  if (!input.name.trim() || !slug) throw new AdminInputError("Give the industry a name.");
  try {
    const [row] = await sql<{ id: string }[]>`
      insert into niches (slug, name, description, topics, settings)
      values (${slug}, ${input.name.trim()}, ${input.description.trim()}, ${jsonb(input.topics)}, ${jsonb(input.settings)})
      returning id`;
    return row.id;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new AdminInputError("An industry with that slug already exists.");
    throw err;
  }
}

export async function updateNiche(
  id: string,
  input: { name: string; description: string; topics: Topic[]; settings: IndustrySettings },
): Promise<void> {
  if (!input.name.trim()) throw new AdminInputError("Give the industry a name.");
  await sql`
    update niches set name = ${input.name.trim()}, description = ${input.description.trim()},
                      topics = ${jsonb(input.topics)}, settings = ${jsonb(input.settings)}, updated_at = now()
     where id = ${id}`;
}

export async function setNicheStatus(id: string, status: "active" | "archived"): Promise<void> {
  await sql`update niches set status = ${status}, updated_at = now() where id = ${id}`;
}
