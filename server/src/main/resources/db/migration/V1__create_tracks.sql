-- Local music library. Tracks created through the local API; optional metadata columns
-- are part of the agreed data model and are filled by later import work.

CREATE TABLE tracks (
    id                TEXT    PRIMARY KEY,
    title             TEXT    NOT NULL,
    artist            TEXT    NOT NULL,
    album             TEXT,
    genre             TEXT,
    duration_ms       INTEGER,
    isrc              TEXT,
    favorite          INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    created_at        INTEGER NOT NULL,
    title_normalized  TEXT    NOT NULL,
    artist_normalized TEXT    NOT NULL
);

-- Listing is newest first; ties on created_at fall back to the ID.
CREATE INDEX idx_tracks_created_at_id ON tracks (created_at DESC, id DESC);

-- Normalized title and artist support duplicate matching during import.
CREATE INDEX idx_tracks_title_normalized ON tracks (title_normalized);
CREATE INDEX idx_tracks_artist_normalized ON tracks (artist_normalized);
