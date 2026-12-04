CREATE TABLE library_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL
);
INSERT INTO library_state VALUES (1, 0);

CREATE TABLE import_commits (
    preview_id TEXT PRIMARY KEY NOT NULL,
    decisions_json TEXT NOT NULL,
    result_json TEXT NOT NULL
);

-- Include cascades and edits made through every library and playlist entry point.
CREATE TRIGGER revision_tracks_insert AFTER INSERT ON tracks
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_tracks_update AFTER UPDATE ON tracks
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_tracks_delete AFTER DELETE ON tracks
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_track_sources_insert AFTER INSERT ON track_sources
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_track_sources_update AFTER UPDATE ON track_sources
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_track_sources_delete AFTER DELETE ON track_sources
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_playlists_insert AFTER INSERT ON playlists
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_playlists_update AFTER UPDATE ON playlists
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_playlists_delete AFTER DELETE ON playlists
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_playlist_items_insert AFTER INSERT ON playlist_items
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_playlist_items_update AFTER UPDATE ON playlist_items
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
CREATE TRIGGER revision_playlist_items_delete AFTER DELETE ON playlist_items
BEGIN
    UPDATE library_state SET revision = revision + 1 WHERE id = 1;
END;
