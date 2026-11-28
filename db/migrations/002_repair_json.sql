-- Rows written before the jsonb parameter fix held JSON text inside a jsonb string.
-- Turn those back into objects. Rows that are already objects are left alone.
update niches set topics = (topics #>> '{}')::jsonb where jsonb_typeof(topics) = 'string';
update sources set config = (config #>> '{}')::jsonb where jsonb_typeof(config) = 'string';
update source_niches set filters = (filters #>> '{}')::jsonb where jsonb_typeof(filters) = 'string';
update workspaces set brand = (brand #>> '{}')::jsonb where jsonb_typeof(brand) = 'string';
update drafts set design = (design #>> '{}')::jsonb where jsonb_typeof(design) = 'string';
update ai_drafts set draft = (draft #>> '{}')::jsonb where jsonb_typeof(draft) = 'string';
