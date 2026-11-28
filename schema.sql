-- Initial Cloudflare D1 schema. D1 enforces foreign keys by default.
-- Store timestamps in UTC and weekly opening hours in Asia/Tokyo local time.

CREATE TABLE IF NOT EXISTS areas (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    center_latitude REAL NOT NULL CHECK (center_latitude BETWEEN -90 AND 90),
    center_longitude REAL NOT NULL CHECK (center_longitude BETWEEN -180 AND 180),
    default_radius_m INTEGER NOT NULL CHECK (default_radius_m > 0)
) STRICT;

CREATE TABLE IF NOT EXISTS restaurants (
    -- Generate a UUID in the application before inserting a restaurant.
    id TEXT PRIMARY KEY NOT NULL CHECK (
        length(id) = 36
        AND substr(id, 9, 1) = '-' AND substr(id, 14, 1) = '-'
        AND substr(id, 19, 1) = '-' AND substr(id, 24, 1) = '-'
        AND length(replace(id, '-', '')) = 32
        AND replace(lower(id), '-', '') NOT GLOB '*[^0-9a-f]*'
    ),
    area_id TEXT REFERENCES areas (id) ON DELETE RESTRICT,
    name TEXT,
    address TEXT,
    latitude REAL CHECK (latitude BETWEEN -90 AND 90),
    longitude REAL CHECK (longitude BETWEEN -180 AND 180),
    lunch_budget_min INTEGER CHECK (lunch_budget_min >= 0),
    lunch_budget_max INTEGER CHECK (lunch_budget_max >= 0),
    description TEXT,
    phone TEXT,
    website_url TEXT CHECK (
        lower(website_url) GLOB 'https://?*' OR lower(website_url) GLOB 'http://?*'
    ),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    checked_at TEXT CHECK (checked_at IS date(checked_at, '+0 days')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    CHECK (lunch_budget_min <= lunch_budget_max),
    CHECK (
        status <> 'published' OR (
            area_id IS NOT NULL AND name IS NOT NULL AND length(trim(name)) > 0
            AND address IS NOT NULL AND length(trim(address)) > 0
            AND latitude IS NOT NULL AND longitude IS NOT NULL AND checked_at IS NOT NULL
        )
    )
) STRICT;

-- On updates, set updated_at and increment version in the same statement.
-- Include the version read by the editor in the UPDATE's WHERE clause.
CREATE INDEX IF NOT EXISTS idx_restaurants_area_status_location
    ON restaurants (area_id, status, latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_restaurants_status_updated_at
    ON restaurants (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_restaurants_updated_at
    ON restaurants (updated_at DESC);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
    display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0)
) STRICT;

CREATE TABLE IF NOT EXISTS restaurant_categories (
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
    PRIMARY KEY (restaurant_id, category_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_restaurant_categories_category
    ON restaurant_categories (category_id, restaurant_id);

-- Weekdays use 0 = Sunday through 6 = Saturday.
-- An absent weekday is unknown. A weekday with no time ranges is closed.
CREATE TABLE IF NOT EXISTS business_days (
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    PRIMARY KEY (restaurant_id, weekday)
) STRICT;

-- Minutes are measured from local midnight. 00:00 on the following day
-- is represented by closes_minute = 0 and closes_next_day = 1.
CREATE TABLE IF NOT EXISTS business_hours (
    restaurant_id TEXT NOT NULL,
    weekday INTEGER NOT NULL,
    opens_minute INTEGER NOT NULL CHECK (opens_minute BETWEEN 0 AND 1439),
    closes_minute INTEGER NOT NULL CHECK (closes_minute BETWEEN 0 AND 1439),
    closes_next_day INTEGER NOT NULL DEFAULT 0 CHECK (closes_next_day IN (0, 1)),
    PRIMARY KEY (restaurant_id, weekday, opens_minute),
    FOREIGN KEY (restaurant_id, weekday) REFERENCES business_days (restaurant_id, weekday)
        ON DELETE CASCADE,
    CHECK (closes_minute + 1440 * closes_next_day - opens_minute BETWEEN 1 AND 1440)
) STRICT;

CREATE TABLE IF NOT EXISTS restaurant_images (
    id INTEGER PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
    url TEXT NOT NULL CHECK (lower(url) GLOB 'https://?*' OR lower(url) GLOB 'http://?*'),
    alt_text TEXT NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
    source TEXT NOT NULL CHECK (length(trim(source)) > 0)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_restaurant_images_display_order
    ON restaurant_images (restaurant_id, display_order, id);

CREATE TABLE IF NOT EXISTS admin_users (
    provider TEXT NOT NULL CHECK (length(trim(provider)) > 0),
    provider_user_id TEXT NOT NULL CHECK (length(trim(provider_user_id)) > 0),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    PRIMARY KEY (provider, provider_user_id)
) STRICT;
