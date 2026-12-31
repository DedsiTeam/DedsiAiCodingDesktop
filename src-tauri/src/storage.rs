use anyhow::Result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub path: String,
    pub name: String,
}

pub struct Storage {
    db: Mutex<Connection>,
}

impl Storage {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let db = Connection::open(path)?;
        db.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS projects (path TEXT PRIMARY KEY COLLATE NOCASE, name TEXT NOT NULL, used_at INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS todos (
                 id TEXT PRIMARY KEY,
                 title TEXT NOT NULL,
                 content_html TEXT NOT NULL DEFAULT '',
                 content_text TEXT NOT NULL DEFAULT '',
                 priority INTEGER NOT NULL DEFAULT 1,
                 status INTEGER NOT NULL DEFAULT 0,
                 created_at TEXT NOT NULL,
                 due_date TEXT NULL,
                 completed_at TEXT NULL
             );
             CREATE TABLE IF NOT EXISTS canvas_folders (
                 id TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 created_at INTEGER NOT NULL,
                 parent_id TEXT NULL
             );
             CREATE TABLE IF NOT EXISTS canvases (
                 id TEXT PRIMARY KEY,
                 title TEXT NOT NULL,
                 description TEXT NOT NULL DEFAULT '',
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL,
                 folder_id TEXT NULL
             );
             CREATE TABLE IF NOT EXISTS canvas_views (
                 canvas_id TEXT PRIMARY KEY REFERENCES canvases(id) ON DELETE CASCADE,
                 x REAL NOT NULL,
                 y REAL NOT NULL,
                 zoom REAL NOT NULL
             );
             CREATE TABLE IF NOT EXISTS canvas_elements (
                 canvas_id TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
                 id TEXT NOT NULL,
                 payload TEXT NOT NULL,
                 PRIMARY KEY (canvas_id, id)
             );
             CREATE TABLE IF NOT EXISTS canvas_templates (
                 id TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 description TEXT NOT NULL DEFAULT '',
                 payload TEXT NOT NULL,
                 created_at INTEGER NOT NULL
             );",
        )?;
        Ok(Self { db: Mutex::new(db) })
    }

    pub fn with_db<T>(&self, f: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        let mut db = self.db.lock().unwrap();
        f(&mut db)
    }

    pub fn get(&self, key: &str) -> Result<Option<serde_json::Value>> {
        let db = self.db.lock().unwrap();
        let raw: Option<String> = db
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0))
            .optional()?;
        Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
    }

    pub fn set(&self, key: &str, value: &serde_json::Value) -> Result<()> {
        self.db.lock().unwrap().execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value.to_string()],
        )?;
        Ok(())
    }

    pub fn projects(&self) -> Result<Vec<Project>> {
        let db = self.db.lock().unwrap();
        let mut stmt = db.prepare("SELECT path, name FROM projects ORDER BY used_at DESC")?;
        let rows = stmt.query_map([], |r| Ok(Project { path: r.get(0)?, name: r.get(1)? }))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn touch_project(&self, p: &Project) -> Result<()> {
        self.db.lock().unwrap().execute(
            "INSERT INTO projects (path, name, used_at) VALUES (?1, ?2, ?3) ON CONFLICT(path) DO UPDATE SET used_at = excluded.used_at",
            params![p.path, p.name, chrono::Utc::now().timestamp_millis()],
        )?;
        Ok(())
    }

    pub fn remove_project(&self, path: &str) -> Result<()> {
        self.db.lock().unwrap().execute("DELETE FROM projects WHERE path = ?1", [path])?;
        Ok(())
    }
}
