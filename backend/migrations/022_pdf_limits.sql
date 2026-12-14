-- Execute as a single migration. Separate from the existing login rate_limits table.
BEGIN;
CREATE TABLE IF NOT EXISTS rate_limit_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT true,
  gap_seconds int NOT NULL DEFAULT 3 CHECK (gap_seconds BETWEEN 0 AND 60),
  per_book int NOT NULL DEFAULT 3 CHECK (per_book BETWEEN 1 AND 500),
  per_minute int NOT NULL DEFAULT 10 CHECK (per_minute BETWEEN 1 AND 500),
  per_hour int NOT NULL DEFAULT 30 CHECK (per_hour BETWEEN 1 AND 1000),
  per_day int NOT NULL DEFAULT 100 CHECK (per_day BETWEEN 1 AND 2000),
  read_minute int NOT NULL DEFAULT 30 CHECK (read_minute BETWEEN 1 AND 500),
  strikes int NOT NULL DEFAULT 10 CHECK (strikes BETWEEN 2 AND 100),
  block_minutes int NOT NULL DEFAULT 15 CHECK (block_minutes BETWEEN 1 AND 1440)
);
INSERT INTO rate_limit_settings DEFAULT VALUES ON CONFLICT DO NOTHING;

-- Two rows at most per user. Keep only grants from the current rolling window.
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  kind text CHECK (kind IN ('read','download')),
  grants jsonb NOT NULL DEFAULT '[]',
  exempt boolean NOT NULL DEFAULT false,
  strike_start timestamptz,
  denials int NOT NULL DEFAULT 0,
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,kind)
);
CREATE INDEX IF NOT EXISTS pdf_counter_age ON rate_limit_counters(updated_at) WHERE NOT exempt;
CREATE TABLE IF NOT EXISTS rate_limit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  reason text NOT NULL,
  book_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pdf_event_age ON rate_limit_events(created_at);

CREATE OR REPLACE FUNCTION pdf_authorize(p_user uuid,p_book text,p_kind text)
RETURNS TABLE(reason text, retry_seconds int) LANGUAGE plpgsql AS $$
DECLARE
  cfg rate_limit_settings;
  state rate_limit_counters;
  t timestamptz;
  ms bigint;
  pending jsonb;
  wait_ms bigint;
  why text;
  strikes_now int;
  first_denial boolean;
BEGIN
  SELECT * INTO STRICT cfg FROM rate_limit_settings WHERE singleton;
  IF NOT cfg.enabled THEN RETURN QUERY SELECT 'disabled'::text,0; RETURN; END IF;
  INSERT INTO rate_limit_counters(user_id,kind) VALUES(p_user,p_kind) ON CONFLICT DO NOTHING;
  -- Serialize even simultaneous authorizations from distinct serverless instances.
  SELECT * INTO STRICT state FROM rate_limit_counters
    WHERE user_id=p_user AND kind=p_kind FOR UPDATE;
  t := clock_timestamp();
  ms := floor(extract(epoch FROM t)*1000);
  IF state.exempt THEN RETURN QUERY SELECT 'exempt'::text,0; RETURN; END IF;
  IF state.blocked_until > t THEN
    RETURN QUERY SELECT 'blocked'::text,ceil(extract(epoch FROM state.blocked_until-t))::int;
    RETURN;
  END IF;

  SELECT coalesce(jsonb_agg(item),'[]'::jsonb) INTO pending
    FROM jsonb_array_elements(state.grants) item
    WHERE (item->>0)::bigint > ms - CASE WHEN p_kind='read' THEN 60000 ELSE 86400000 END;
  -- Each rule finds its Nth most recent grant. Use the longest remaining wait.
  WITH rules(label,span,quota) AS (
    SELECT * FROM (VALUES ('gap',cfg.gap_seconds*1000,1),('book',300000,cfg.per_book),
      ('minute',60000,cfg.per_minute),('hour',3600000,cfg.per_hour),
      ('day',86400000,cfg.per_day)) r WHERE p_kind='download'
    UNION ALL SELECT 'read',60000,cfg.read_minute WHERE p_kind='read'
  )
  SELECT label,last_hit+span-ms INTO why,wait_ms FROM rules
  CROSS JOIN LATERAL (
    SELECT (item->>0)::bigint last_hit FROM jsonb_array_elements(pending) item
      WHERE label <> 'book' OR item->>1=p_book
      ORDER BY last_hit DESC OFFSET (quota-1) LIMIT 1
  ) recent WHERE last_hit+span>ms ORDER BY 2 DESC LIMIT 1;

  IF why IS NULL THEN
    UPDATE rate_limit_counters SET grants=pending||jsonb_build_array(jsonb_build_array(ms,p_book)),
      blocked_until=NULL, updated_at=t WHERE user_id=p_user AND kind=p_kind;
    RETURN QUERY SELECT 'allowed'::text,0; RETURN;
  END IF;
  first_denial := state.strike_start IS NULL OR state.strike_start <= t-interval '1 minute';
  strikes_now := CASE WHEN first_denial THEN 1 ELSE state.denials+1 END;
  IF strikes_now>=cfg.strikes THEN
    why := 'blocked';
    wait_ms := greatest(wait_ms,cfg.block_minutes*60000);
  END IF;
  UPDATE rate_limit_counters SET grants=pending, updated_at=t,
    strike_start=CASE WHEN first_denial THEN t ELSE state.strike_start END, denials=strikes_now,
    blocked_until=CASE WHEN why='blocked' THEN t+make_interval(mins=>cfg.block_minutes) END
    WHERE user_id=p_user AND kind=p_kind;
  IF first_denial OR why='blocked' THEN
    INSERT INTO rate_limit_events(user_id,kind,reason,book_id) VALUES(p_user,p_kind,why,p_book);
  END IF;
  RETURN QUERY SELECT why,ceil(wait_ms/1000.0)::int;
END $$;

CREATE OR REPLACE FUNCTION pdf_limit_cleanup() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM rate_limit_counters WHERE NOT exempt AND updated_at < now()-interval '25 hours';
  DELETE FROM rate_limit_events WHERE created_at < now()-interval '30 days';
END $$;
COMMIT;
