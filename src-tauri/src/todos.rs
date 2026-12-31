use crate::storage::Storage;
use anyhow::Result;
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};

const CROCKFORD: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
static ULID_SEQ: AtomicU64 = AtomicU64::new(0);

/// Generate a 26-char time-sortable ULID (Crockford Base32).
pub fn new_ulid() -> String {
    let ms = Utc::now().timestamp_millis().max(0) as u64;
    let seq = ULID_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id() as u64;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64)
        .unwrap_or(0);
    // Mix entropy for the 80-bit random portion.
    let mut hi = (nanos << 32) ^ (pid.wrapping_mul(0x9E37_79B9_7F4A_7C15)) ^ seq.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    hi ^= hi >> 30;
    hi = hi.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    let mut lo = seq.wrapping_mul(0x94D0_49BB_1331_11EB) ^ ms.rotate_left(17) ^ nanos;
    lo ^= lo >> 27;
    lo = lo.wrapping_mul(0x94D0_49BB_1331_11EB);

    let mut out = [0u8; 26];
    // 10 chars for 48-bit timestamp (big-endian)
    for i in 0..10 {
        let shift = (9 - i) * 5;
        let idx = ((ms >> shift) & 0x1F) as usize;
        out[i] = CROCKFORD[idx];
    }
    // 16 chars for 80-bit random (hi: 40 bits, lo: 40 bits)
    for i in 0..8 {
        let shift = (7 - i) * 5;
        out[10 + i] = CROCKFORD[((hi >> shift) & 0x1F) as usize];
    }
    for i in 0..8 {
        let shift = (7 - i) * 5;
        out[18 + i] = CROCKFORD[((lo >> shift) & 0x1F) as usize];
    }
    String::from_utf8(out.to_vec()).unwrap()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoItem {
    pub id: String,
    pub title: String,
    pub content_html: String,
    pub content_text: String,
    pub priority: i32,
    pub status: i32,
    pub created_at: String,
    pub due_date: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoCreateInput {
    pub title: String,
    #[serde(default)]
    pub content_html: String,
    #[serde(default)]
    pub content_text: String,
    #[serde(default = "default_priority")]
    pub priority: i32,
    #[serde(default)]
    pub status: i32,
    pub due_date: Option<String>,
}

fn default_priority() -> i32 {
    1
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoUpdateInput {
    pub id: String,
    pub title: String,
    pub content_html: String,
    pub content_text: String,
    pub priority: i32,
    pub status: i32,
    pub due_date: Option<String>,
    pub completed_at: Option<String>,
}

pub fn list(storage: &Storage) -> Result<Vec<TodoItem>> {
    storage.with_db(|db| {
        let mut stmt = db.prepare(
            "SELECT id, title, content_html, content_text, priority, status, created_at, due_date, completed_at
             FROM todos
             ORDER BY id DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(TodoItem {
                id: r.get(0)?,
                title: r.get(1)?,
                content_html: r.get(2)?,
                content_text: r.get(3)?,
                priority: r.get::<_, i32>(4)?.clamp(0, 2),
                status: r.get::<_, i32>(5)?.clamp(0, 2),
                created_at: r.get(6)?,
                due_date: r.get(7)?,
                completed_at: r.get(8)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn create(storage: &Storage, input: TodoCreateInput) -> Result<TodoItem> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        anyhow::bail!("待办标题不能为空");
    }
    let now = Utc::now().to_rfc3339();
    let status = input.status.clamp(0, 2);
    let completed_at = if status == 2 { Some(now.clone()) } else { None };
    let due_date = input
        .due_date
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let item = TodoItem {
        id: new_ulid(),
        title,
        content_html: input.content_html,
        content_text: input.content_text,
        priority: input.priority.clamp(0, 2),
        status,
        created_at: now,
        due_date,
        completed_at,
    };
    storage.with_db(|db| {
        db.execute(
            "INSERT INTO todos (id, title, content_html, content_text, priority, status, created_at, due_date, completed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                item.id,
                item.title,
                item.content_html,
                item.content_text,
                item.priority,
                item.status,
                item.created_at,
                item.due_date,
                item.completed_at
            ],
        )?;
        Ok(())
    })?;
    Ok(item)
}

pub fn update(storage: &Storage, input: TodoUpdateInput) -> Result<TodoItem> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        anyhow::bail!("待办标题不能为空");
    }
    let id = input.id.trim().to_uppercase();
    let status = input.status.clamp(0, 2);
    let priority = input.priority.clamp(0, 2);
    let due_date = input
        .due_date
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let completed_at = if status == 2 {
        input.completed_at.or_else(|| Some(Utc::now().to_rfc3339()))
    } else {
        None
    };

    storage.with_db(|db| {
        let changed = db.execute(
            "UPDATE todos
             SET title = ?1, content_html = ?2, content_text = ?3, priority = ?4, status = ?5, due_date = ?6, completed_at = ?7
             WHERE id = ?8",
            params![
                title,
                input.content_html,
                input.content_text,
                priority,
                status,
                due_date,
                completed_at,
                id
            ],
        )?;
        if changed == 0 {
            anyhow::bail!("待办已不存在");
        }
        let item = db.query_row(
            "SELECT id, title, content_html, content_text, priority, status, created_at, due_date, completed_at
             FROM todos WHERE id = ?1",
            [&id],
            |r| {
                Ok(TodoItem {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    content_html: r.get(2)?,
                    content_text: r.get(3)?,
                    priority: r.get::<_, i32>(4)?.clamp(0, 2),
                    status: r.get::<_, i32>(5)?.clamp(0, 2),
                    created_at: r.get(6)?,
                    due_date: r.get(7)?,
                    completed_at: r.get(8)?,
                })
            },
        )?;
        Ok(item)
    })
}

pub fn delete(storage: &Storage, id: &str) -> Result<bool> {
    let id = id.trim().to_uppercase();
    storage.with_db(|db| {
        let changed = db.execute("DELETE FROM todos WHERE id = ?1", [id])?;
        Ok(changed > 0)
    })
}

pub fn delete_done(storage: &Storage) -> Result<usize> {
    storage.with_db(|db| {
        let changed = db.execute("DELETE FROM todos WHERE status = 2", [])?;
        Ok(changed)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::path::PathBuf;

    struct TempStorage {
        storage: Option<Storage>,
        path: PathBuf,
    }

    impl TempStorage {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "dedsi_todos_test_{}_{}_{}.db",
                label,
                std::process::id(),
                new_ulid()
            ));
            let storage = Storage::open(&path).expect("failed to open temp storage");
            Self {
                storage: Some(storage),
                path,
            }
        }

        fn storage(&self) -> &Storage {
            self.storage.as_ref().unwrap()
        }
    }

    impl Drop for TempStorage {
        fn drop(&mut self) {
            self.storage.take();
            let _ = std::fs::remove_file(&self.path);
            let _ = std::fs::remove_file(format!("{}-wal", self.path.display()));
            let _ = std::fs::remove_file(format!("{}-shm", self.path.display()));
        }
    }

    #[test]
    fn new_ulid_generates_unique_26_char_crockford_base32() {
        let valid: HashSet<u8> = CROCKFORD.iter().copied().collect();
        let mut seen = HashSet::with_capacity(1000);
        for _ in 0..1000 {
            let id = new_ulid();
            assert_eq!(id.len(), 26, "ULID must be 26 chars: {id}");
            assert!(
                id.bytes().all(|b| valid.contains(&b)),
                "ULID contains invalid Crockford Base32 char: {id}"
            );
            assert!(
                !id.bytes().any(|b| matches!(b, b'I' | b'L' | b'O' | b'U' | b'a'..=b'z')),
                "ULID must be uppercase Crockford Base32 without I/L/O/U: {id}"
            );
            assert!(seen.insert(id), "duplicate ULID generated");
        }
    }

    #[test]
    fn crud_lifecycle_and_status_transitions() {
        let tmp = TempStorage::new("crud");
        let storage = tmp.storage();

        assert!(list(storage).unwrap().is_empty());

        let first = create(
            storage,
            TodoCreateInput {
                title: "  Write unit tests  ".into(),
                content_html: "<p>details</p>".into(),
                content_text: "details".into(),
                priority: 9, // clamped to 2
                status: 0,
                due_date: Some("  2026-12-31  ".into()),
            },
        )
        .unwrap();
        assert_eq!(first.title, "Write unit tests");
        assert_eq!(first.priority, 2);
        assert_eq!(first.status, 0);
        assert_eq!(first.due_date.as_deref(), Some("2026-12-31"));
        assert!(first.completed_at.is_none());

        let second = create(
            storage,
            TodoCreateInput {
                title: "Already done".into(),
                content_html: String::new(),
                content_text: String::new(),
                priority: -5, // clamped to 0
                status: 2,
                due_date: Some("   ".into()),
            },
        )
        .unwrap();
        assert_eq!(second.priority, 0);
        assert_eq!(second.status, 2);
        assert!(second.due_date.is_none());
        assert!(second.completed_at.is_some());

        let all = list(storage).unwrap();
        assert_eq!(all.len(), 2);

        // Transition Pending -> Done sets completed_at
        let done_first = update(
            storage,
            TodoUpdateInput {
                id: first.id.to_lowercase(),
                title: "Write unit tests (updated)".into(),
                content_html: "<p>updated</p>".into(),
                content_text: "updated".into(),
                priority: 1,
                status: 2,
                due_date: Some("2027-01-01".into()),
                completed_at: None,
            },
        )
        .unwrap();
        assert_eq!(done_first.id, first.id);
        assert_eq!(done_first.title, "Write unit tests (updated)");
        assert_eq!(done_first.status, 2);
        assert!(
            done_first.completed_at.is_some(),
            "transition to Done must set completed_at"
        );

        // Reverting Done -> Pending clears completed_at
        let reverted = update(
            storage,
            TodoUpdateInput {
                id: first.id.clone(),
                title: "Write unit tests (reopened)".into(),
                content_html: "<p>reopened</p>".into(),
                content_text: "reopened".into(),
                priority: 1,
                status: 0,
                due_date: None,
                completed_at: done_first.completed_at.clone(),
            },
        )
        .unwrap();
        assert_eq!(reverted.status, 0);
        assert!(
            reverted.completed_at.is_none(),
            "reverting to Pending must clear completed_at"
        );

        // Mark another item done and verify delete_done removes only Done items
        let third = create(
            storage,
            TodoCreateInput {
                title: "Second done item".into(),
                content_html: String::new(),
                content_text: String::new(),
                priority: 1,
                status: 2,
                due_date: None,
            },
        )
        .unwrap();
        let removed_done = delete_done(storage).unwrap();
        assert_eq!(removed_done, 2);

        let remaining = list(storage).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, first.id);

        // Delete remaining item and verify deleting missing item returns false
        assert!(delete(storage, &first.id).unwrap());
        assert!(!delete(storage, &first.id).unwrap());
        assert!(!delete(storage, &third.id).unwrap());
        assert!(list(storage).unwrap().is_empty());
    }

    #[test]
    fn rejects_empty_title_on_create_and_update() {
        let tmp = TempStorage::new("empty_title");
        let storage = tmp.storage();

        for bad_title in ["", "   ", "\t\n"] {
            let err = create(
                storage,
                TodoCreateInput {
                    title: bad_title.into(),
                    content_html: String::new(),
                    content_text: String::new(),
                    priority: 1,
                    status: 0,
                    due_date: None,
                },
            )
            .unwrap_err();
            assert!(err.to_string().contains("标题不能为空"));
        }

        let created = create(
            storage,
            TodoCreateInput {
                title: "Valid title".into(),
                content_html: String::new(),
                content_text: String::new(),
                priority: 1,
                status: 0,
                due_date: None,
            },
        )
        .unwrap();

        for bad_title in ["", "   "] {
            let err = update(
                storage,
                TodoUpdateInput {
                    id: created.id.clone(),
                    title: bad_title.into(),
                    content_html: String::new(),
                    content_text: String::new(),
                    priority: 1,
                    status: 0,
                    due_date: None,
                    completed_at: None,
                },
            )
            .unwrap_err();
            assert!(err.to_string().contains("标题不能为空"));
        }

        // Updating a non-existent id fails cleanly
        let err = update(
            storage,
            TodoUpdateInput {
                id: new_ulid(),
                title: "Non-existent".into(),
                content_html: String::new(),
                content_text: String::new(),
                priority: 1,
                status: 0,
                due_date: None,
                completed_at: None,
            },
        )
        .unwrap_err();
        assert!(err.to_string().contains("不存在"));
    }
}
