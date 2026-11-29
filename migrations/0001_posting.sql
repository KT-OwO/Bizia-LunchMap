INSERT OR IGNORE INTO areas (id, name, center_latitude, center_longitude, default_radius_m) VALUES
    ('kokura', '小倉駅', 33.8862, 130.8826, 1000),
    ('nishi-kokura', '西小倉駅', 33.8872, 130.8731, 1000),
    ('tanga', '旦過', 33.8804, 130.8812, 1000);

INSERT OR IGNORE INTO categories (id, name, display_order) VALUES
    ('japanese', '和食', 0), ('western', '洋食', 1), ('noodles', '麺', 2),
    ('cafe', 'カフェ', 3), ('international', '多国籍', 4);

ALTER TABLE restaurants ADD COLUMN mutation_token TEXT;

CREATE TABLE IF NOT EXISTS restaurant_ratings (
    id TEXT PRIMARY KEY NOT NULL,
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
    visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_ratings_restaurant_created
    ON restaurant_ratings (restaurant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS restaurant_photo_posts (
    id TEXT PRIMARY KEY NOT NULL,
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    object_key TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
    status TEXT NOT NULL CHECK (status IN ('uploading', 'pending', 'published', 'rejected', 'failed')),
    removed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_photo_posts_restaurant_status
    ON restaurant_photo_posts (restaurant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_photo_posts_status
    ON restaurant_photo_posts (status, created_at);
