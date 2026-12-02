CREATE TABLE playlists (
    id   TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL
);

CREATE TABLE playlist_items (
    id          TEXT    PRIMARY KEY NOT NULL,
    playlist_id TEXT    NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
    track_id    TEXT    NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL CHECK (position >= 0),
    UNIQUE (playlist_id, position)
);

CREATE INDEX idx_playlist_items_track_id ON playlist_items (track_id);
