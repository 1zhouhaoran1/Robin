CREATE TABLE track_sources (
    platform  TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    track_id  TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    PRIMARY KEY (platform, remote_id)
);

CREATE INDEX idx_track_sources_track ON track_sources(track_id);
