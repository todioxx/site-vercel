CREATE TABLE IF NOT EXISTS author_profiles (
  author_key text PRIMARY KEY,
  author_name text NOT NULL,
  birth_date text NOT NULL DEFAULT '',
  death_date text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  genres text NOT NULL DEFAULT '',
  biography text NOT NULL DEFAULT '',
  photo_url text NOT NULL DEFAULT '',
  visible boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS author_profiles_visible_order_idx
  ON author_profiles (visible, sort_order, author_name);
