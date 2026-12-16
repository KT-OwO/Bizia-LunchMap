CREATE TABLE restaurant_reviews (
    id TEXT PRIMARY KEY NOT NULL,
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 1000),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE INDEX idx_reviews_restaurant_status_created
    ON restaurant_reviews (restaurant_id, status, created_at DESC, id);
CREATE INDEX idx_reviews_status_created
    ON restaurant_reviews (status, created_at DESC, id);
CREATE INDEX idx_reviews_created ON restaurant_reviews (created_at DESC);
