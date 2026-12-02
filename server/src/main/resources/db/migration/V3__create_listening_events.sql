CREATE TABLE listening_events (
    id          INTEGER PRIMARY KEY,
    track_id    TEXT    REFERENCES tracks (id) ON DELETE SET NULL,
    title       TEXT    NOT NULL,
    artist      TEXT    NOT NULL,
    recorded_at INTEGER NOT NULL
);

CREATE INDEX idx_listening_events_recorded_at ON listening_events (recorded_at DESC, id DESC);
CREATE INDEX idx_listening_events_track_id ON listening_events (track_id);
