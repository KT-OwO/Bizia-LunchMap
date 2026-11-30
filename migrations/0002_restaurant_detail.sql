ALTER TABLE restaurants ADD COLUMN opening_hours TEXT
    CHECK (length(trim(opening_hours)) BETWEEN 1 AND 240);

CREATE TABLE restaurant_tags (
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 32),
    display_order INTEGER NOT NULL CHECK (display_order >= 0),
    PRIMARY KEY (restaurant_id, name)
) STRICT;

UPDATE categories SET name = '麺類'
    WHERE id = 'noodles' AND name = '麺'
      AND NOT EXISTS (SELECT 1 FROM categories WHERE name = '麺類');
