CREATE TABLE IF NOT EXISTS demo_sellers (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL,
  bio TEXT NOT NULL,
  game_specialization TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sample_label TEXT NOT NULL DEFAULT 'DEMO' CHECK(sample_label='DEMO')
);

CREATE TABLE IF NOT EXISTS demo_listings (
  id INTEGER PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  seller_id INTEGER NOT NULL REFERENCES demo_sellers(id),
  title TEXT NOT NULL,
  game TEXT NOT NULL,
  description TEXT NOT NULL,
  price_php INTEGER NOT NULL CHECK(price_php > 0),
  image TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
  created_at TEXT NOT NULL,
  sample_label TEXT NOT NULL DEFAULT 'DEMO' CHECK(sample_label='DEMO')
);

CREATE TABLE IF NOT EXISTS demo_reviews (
  id INTEGER PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  reviewer_username TEXT NOT NULL,
  reviewer_display_name TEXT NOT NULL,
  reviewer_avatar TEXT NOT NULL,
  seller_id INTEGER NOT NULL REFERENCES demo_sellers(id),
  game TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  transaction_reference TEXT NOT NULL DEFAULT '',
  sample_label TEXT NOT NULL DEFAULT 'DEMO' CHECK(sample_label='DEMO')
);

CREATE TABLE IF NOT EXISTS demo_members (
  id INTEGER PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL UNIQUE,
  avatar TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','banned')),
  created_at TEXT NOT NULL,
  sample_label TEXT NOT NULL DEFAULT 'DEMO' CHECK(sample_label='DEMO')
);

CREATE INDEX IF NOT EXISTS idx_demo_listings_game_status ON demo_listings(game,status);
CREATE INDEX IF NOT EXISTS idx_demo_listings_created ON demo_listings(created_at);
CREATE INDEX IF NOT EXISTS idx_demo_listings_price ON demo_listings(price_php);
CREATE INDEX IF NOT EXISTS idx_demo_reviews_game_rating ON demo_reviews(game,rating);
CREATE INDEX IF NOT EXISTS idx_demo_reviews_created ON demo_reviews(created_at);
CREATE INDEX IF NOT EXISTS idx_demo_reviews_seller ON demo_reviews(seller_id);
CREATE INDEX IF NOT EXISTS idx_demo_members_status_created ON demo_members(status,created_at);
