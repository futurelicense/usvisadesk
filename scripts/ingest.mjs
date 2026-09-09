/**
 * Standalone ingest (no Next server required).
 * Usage: node scripts/ingest.mjs
 */
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import Parser from "rss-parser";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const DATA_FILE = path.join(ROOT, "data", "updates.json");

const FEEDS = [
  {
    id: "fr-dhs",
    name: "Federal Register (DHS)",
    tier: "official",
    kind: "federal-register",
    url: "https://www.federalregister.gov/api/v1/documents.json?per_page=25&order=newest&conditions%5Bpublication_date%5D%5Bgte%5D=2025-01-01&conditions%5Bagencies%5D%5B%5D=homeland-security-department&conditions%5Bterm%5D=visa+OR+USCIS+OR+immigration+OR+H-1B+OR+%22green+card%22+OR+%22permanent+resident%22",
  },
  {
    id: "fr-state",
    name: "Federal Register (State)",
    tier: "official",
    kind: "federal-register",
    url: "https://www.federalregister.gov/api/v1/documents.json?per_page=15&order=newest&conditions%5Bpublication_date%5D%5Bgte%5D=2025-01-01&conditions%5Bagencies%5D%5B%5D=state-department&conditions%5Bterm%5D=visa+OR+immigrant+OR+nonimmigrant+OR+%22visa+bulletin%22",
  },
  {
    id: "gnews-uscis",
    name: "USCIS via Google News",
    tier: "official",
    kind: "rss",
    url: "https://news.google.com/rss/search?q=site:uscis.gov+(newsroom+OR+alert+OR+guidance+OR+announces+OR+policy)+when:120d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    id: "gnews-bulletin",
    name: "Visa Bulletin",
    tier: "official",
    kind: "rss",
    url: "https://news.google.com/rss/search?q=%22visa+bulletin%22+(site:travel.state.gov+OR+site:uscis.gov)+when:180d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    id: "gnews-visa",
    name: "U.S. Visa News",
    tier: "news",
    kind: "rss",
    url: "https://news.google.com/rss/search?q=(USCIS+OR+%22green+card%22+OR+%22H-1B%22+OR+%22visa+bulletin%22+OR+%22permanent+resident%22+OR+%22immigrant+visa%22)+when:14d&hl=en-US&gl=US&ceid=US:en",
  },
];

const ALLOW =
  /\b(uscis|green\s*card|visa\s*bulletin|h-?1b|h-?2[ab]?|l-?1|o-?1|eb-?[123]|i-?485|i-?140|i-?130|i-?129|permanent\s*resident|adjustment\s*of\s*status|immigrant\s*visa|nonimmigrant|naturalization|citizenship|tps|temporary\s*protected|asylum|public\s*charge|deport|removal|ice\b|cbp\b|dhs\b|consular|diversity\s*visa|dv\s*lottery|parole|refugee|f-?1\b|opt\b|ead\b|employment\s*authorization|immigration)\b/i;

const BLOCK =
  /\b(credit\s*card|schengen|uk\s*visa|canadian\s*visa|tourist\s*packing|visa\s*gift\s*card|mastercard|visa\s*inc\.?|stock\s*price)\b/i;

const parser = new Parser({
  timeout: 20000,
  headers: {
    "User-Agent": "USVisaDesk/1.0 (+local aggregator)",
    Accept: "application/rss+xml, application/xml, text/xml, */*",
  },
});

function stripHtml(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function shorten(text, max = 220) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function isRelevant(title, summary = "", url = "") {
  const text = `${title} ${summary}`;
  if (BLOCK.test(text)) return false;
  if (/how\s+to\s+change\s+your\s+address|affidavit of support|contract between sponsor|alien registration requirement|^i-\d+/i.test(title)
    && !/newsroom|alert|announce|guidance|policy memo|final rule|proposed rule|fee/i.test(text)) {
    return false;
  }
  if (/religious worker \(r-1\) resources|adjustment of status filing charts from the visa bulletin/i.test(title)) {
    return false;
  }
  return ALLOW.test(text);
}

function tagItem(title, summary = "") {
  const text = `${title} ${summary}`.toLowerCase();
  const tags = new Set();
  if (/visa bulletin|priority date|cutoff/.test(text)) tags.add("visa-bulletin");
  if (/h-?1b/.test(text)) tags.add("h1b");
  if (/green\s*card|permanent\s*resident|i-?485|adjustment of status|eb-?[123]/.test(text)) {
    tags.add("green-card");
  }
  if (/uscis|policy|guidance|memo|rule|federal register/.test(text)) tags.add("uscis-policy");
  if (/form i-|revised form|fee/.test(text)) tags.add("forms");
  if (/\btps\b|temporary protected/.test(text)) tags.add("tps");
  if (/travel|consular|visa interview|entry-exit|cbp/.test(text)) tags.add("travel");
  if (tags.size === 0) tags.add("general");
  return [...tags];
}

function makeId(url, title) {
  return createHash("sha1").update(`${url}|${title}`).digest("hex").slice(0, 16);
}

async function fetchRss(source) {
  const feed = await parser.parseURL(source.url);
  const items = [];
  for (const entry of (feed.items || []).slice(0, 40)) {
    const title = (entry.title || "").trim();
    const url = entry.link || entry.guid || "";
    if (!title || !url) continue;
    const summary = shorten(stripHtml(entry.contentSnippet || entry.content || entry.summary || ""));
    if (!isRelevant(title, summary)) continue;
    const publishedAt = entry.isoDate
      ? new Date(entry.isoDate).toISOString()
      : entry.pubDate
        ? new Date(entry.pubDate).toISOString()
        : new Date().toISOString();
    if (Number.isNaN(new Date(publishedAt).getTime())) continue;
    items.push({
      id: makeId(url, title),
      title,
      summary,
      url,
      publishedAt,
      sourceName: source.name,
      sourceTier: source.tier,
      tags: tagItem(title, summary),
    });
  }
  return items;
}

async function fetchFederalRegister(source) {
  const res = await fetch(source.url, {
    headers: { Accept: "application/json", "User-Agent": "USVisaDesk/1.0" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const items = [];
  for (const doc of data.results || []) {
    const title = (doc.title || "").trim();
    const url = doc.html_url || "";
    if (!title || !url) continue;
    const summary = shorten(stripHtml(doc.abstract || doc.type || ""));
    if (!isRelevant(title, summary)) continue;
    const publishedAt = doc.publication_date
      ? new Date(`${doc.publication_date}T12:00:00.000Z`).toISOString()
      : new Date().toISOString();
    const agency = doc.agencies?.[0]?.name;
    items.push({
      id: makeId(url, title),
      title,
      summary,
      url,
      publishedAt,
      sourceName: agency ? `Federal Register · ${agency}` : source.name,
      sourceTier: "official",
      tags: tagItem(title, summary),
    });
  }
  return items;
}

async function main() {
  const all = [];
  const errors = [];

  for (const source of FEEDS) {
    try {
      const items =
        source.kind === "federal-register"
          ? await fetchFederalRegister(source)
          : await fetchRss(source);
      console.log(`${source.id}: ${items.length} items`);
      all.push(...items);
    } catch (err) {
      const msg = `${source.id}: ${err instanceof Error ? err.message : String(err)}`;
      console.error(msg);
      errors.push(msg);
    }
  }

  let existing = [];
  try {
    const prev = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
    existing = Array.isArray(prev.items) ? prev.items : [];
  } catch {
    existing = [];
  }

  const byId = new Map();
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  for (const item of existing) {
    if (new Date(item.publishedAt).getTime() >= cutoff && isRelevant(item.title, item.summary || "", item.url || "")) {
      byId.set(item.id, item);
    }
  }
  for (const item of all) byId.set(item.id, item);

  const items = [...byId.values()].sort(
    (a, b) => new Date(b.publishedAt) - new Date(a.publishedAt),
  );

  const store = {
    lastRefreshedAt: new Date().toISOString(),
    items: items.slice(0, 200),
  };

  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2));

  const official = items.filter((i) => i.sourceTier === "official").length;
  const news = items.filter((i) => i.sourceTier === "news").length;
  console.log(`Wrote ${items.length} items (${official} official, ${news} news) → data/updates.json`);
  if (errors.length) console.log("Errors:", errors);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
