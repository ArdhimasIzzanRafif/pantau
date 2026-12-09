-- Session-local helpers. Remove the whole word and its leftover empty marker.
-- Other punctuation, whitespace and values remain byte-for-byte.
CREATE OR REPLACE FUNCTION pg_temp.pantau_clean_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $fn$
  SELECT coalesce(string_agg(
    CASE WHEN part[1] ~ '://|@|^data:|^/uploads/' THEN part[1]
      ELSE replace(regexp_replace(part[1], '\muji\M', '', 'gi'), '[]', '') END, '' ORDER BY ordinal), '')
  FROM regexp_matches(value, '(\s+|\S+)', 'g') WITH ORDINALITY AS words(part, ordinal)
$fn$;

CREATE OR REPLACE FUNCTION pg_temp.pantau_clean_json(value jsonb, field text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT AS $fn$
DECLARE result jsonb; normalized text;
BEGIN
  normalized := lower(regexp_replace(field, '([a-z0-9])([A-Z])', '\1_\2', 'g'));
  -- Keep identifiers, dates, authentication, contact details and attachments,
  -- including copies nested in audit snapshots, exactly as they were.
  IF normalized ~ '(^|_)(id|ids|at|date|dates|url|urls|uri|path|paths|file|files|filename|email|phone|token|password|secret|hash|key|slug|sku|ip|reference)(_|$)'
     OR normalized ~ '^(period_start|period_end|source_files|attachment.*|image.*)$' THEN
    RETURN value;
  END IF;
  CASE jsonb_typeof(value)
    WHEN 'string' THEN RETURN to_jsonb(pg_temp.pantau_clean_text(value #>> '{}'));
    WHEN 'object' THEN
      SELECT coalesce(jsonb_object_agg(key, pg_temp.pantau_clean_json(val, key)), '{}'::jsonb)
      INTO result FROM jsonb_each(value) AS fields(key, val);
    WHEN 'array' THEN
      SELECT coalesce(jsonb_agg(pg_temp.pantau_clean_json(val, field) ORDER BY ordinal), '[]'::jsonb)
      INTO result FROM jsonb_array_elements(value) WITH ORDINALITY AS items(val, ordinal);
    ELSE RETURN value;
  END CASE;
  RETURN result;
END
$fn$;

CREATE OR REPLACE FUNCTION pg_temp.pantau_clean_row(value jsonb, columns text[]) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT AS $fn$
DECLARE field text;
BEGIN
  FOREACH field IN ARRAY columns LOOP
    value := jsonb_set(value, ARRAY[field], pg_temp.pantau_clean_json(value -> field, field));
  END LOOP;
  RETURN value;
END
$fn$;
