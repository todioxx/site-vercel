-- Independent, additive settings for the editorial cover flow.
CREATE TABLE IF NOT EXISTS homepage_carousel_settings (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  config jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
