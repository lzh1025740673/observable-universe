-- Reference migration used by the embedded SQLite bootstrap in src/main/services/storage.ts.
-- sql.js writes the resulting database to PaperProofStudio/database/paperproof.sqlite.
CREATE TABLE papers(id TEXT PRIMARY KEY, display_name TEXT NOT NULL, kind TEXT NOT NULL, main_file TEXT, source_mode TEXT NOT NULL, content_hash TEXT NOT NULL, compiled_pdf TEXT, tags_json TEXT NOT NULL, notes TEXT NOT NULL, arxiv_id TEXT, arxiv_version INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_opened_at TEXT);
CREATE TABLE selections(id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, paper_version_id TEXT NOT NULL, source_file TEXT NOT NULL, start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, start_column INTEGER NOT NULL, end_column INTEGER NOT NULL, selected_text TEXT NOT NULL, content_hash TEXT NOT NULL, snapshot_path TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE patches(id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, source_file TEXT NOT NULL, selection_id TEXT NOT NULL, base_hash TEXT NOT NULL, before_text TEXT NOT NULL, after_text TEXT NOT NULL, unified_diff TEXT NOT NULL, user_instruction TEXT NOT NULL, model TEXT NOT NULL, created_at TEXT NOT NULL, applied_at TEXT, status TEXT NOT NULL);
CREATE TABLE snapshots(id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, source_file TEXT NOT NULL, content_hash TEXT NOT NULL, snapshot_path TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE conversations(id TEXT PRIMARY KEY, title TEXT NOT NULL, paper_ids_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, citations_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE proof_checks(id TEXT PRIMARY KEY, selection_id TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE settings(key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
CREATE TABLE arxiv_cache(cache_key TEXT PRIMARY KEY, payload_json TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
