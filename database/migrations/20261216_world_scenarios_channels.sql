ALTER TABLE club_scenario_versions ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'production' CHECK (channel IN ('production','development'));
CREATE INDEX IF NOT EXISTS club_scenario_versions_channel_id_idx ON club_scenario_versions(channel,id DESC);
