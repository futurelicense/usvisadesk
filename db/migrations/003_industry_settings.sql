-- Industry packs: per-industry disclaimer, AI audience and rules, template names,
-- default colors, and whether posts need a source check before export.
alter table niches add column settings jsonb not null default '{}';

update niches set settings = '{
  "disclaimer": "General information only, not legal advice. Check the source for details.",
  "aiAudience": "immigration attorneys and consultants, writing about U.S. immigration developments",
  "aiGuidance": "Where the source uses charged terms for people, such as \"illegal alien\", write \"noncitizen\" or a more specific status the source supports, unless you are quoting.",
  "requireVerification": true,
  "defaultPalette": "Harbor",
  "templateLabels": {},
  "originalBadge": "Announcement"
}'::jsonb where slug = 'immigration' and settings = '{}'::jsonb;

update niches set settings = '{
  "disclaimer": "General information only, not legal advice. Check the source for details.",
  "aiAudience": "employment lawyers, HR leaders, and employers, writing about U.S. labor and employment rules",
  "aiGuidance": "Say which employers a rule covers (size, industry, location) when the source states it.",
  "requireVerification": true,
  "defaultPalette": "Ledger",
  "templateLabels": {"alert": {"label": "Rule update", "badge": "Rule update"}},
  "originalBadge": "Announcement"
}'::jsonb where slug = 'employment-labor' and settings = '{}'::jsonb;
