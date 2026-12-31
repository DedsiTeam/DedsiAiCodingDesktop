use crate::storage::Storage;
use crate::todos::new_ulid;
use anyhow::Result;
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasFolder {
    pub id: String,
    pub name: String,
    pub canvas_count: i64,
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasDocument {
    pub id: String,
    pub title: String,
    pub description: String,
    pub updated_at: i64,
    pub folder_id: Option<String>,
    pub folder_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasView {
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
}

impl Default for CanvasView {
    fn default() -> Self {
        Self { x: 0.0, y: 0.0, zoom: 1.0 }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasContent {
    pub view: CanvasView,
    pub items: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasTemplate {
    pub id: String,
    pub name: String,
    pub description: String,
    pub items: Vec<Value>,
    pub created_at: i64,
}

pub fn list_folders(storage: &Storage) -> Result<Vec<CanvasFolder>> {
    storage.with_db(|db| {
        let mut stmt = db.prepare(
            "SELECT f.id, f.name, COUNT(c.id), f.parent_id
             FROM canvas_folders f
             LEFT JOIN canvases c ON c.folder_id = f.id
             GROUP BY f.id, f.name, f.created_at, f.parent_id
             ORDER BY f.created_at ASC, f.id ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(CanvasFolder {
                id: r.get(0)?,
                name: r.get(1)?,
                canvas_count: r.get(2)?,
                parent_id: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn save_folder(storage: &Storage, id: Option<String>, name: String, parent_id: Option<String>) -> Result<String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        anyhow::bail!("文件夹名称不能为空");
    }
    let parent_id = parent_id.filter(|s| !s.trim().is_empty());
    let folder_id = id.clone().unwrap_or_else(new_ulid);
    let now = Utc::now().timestamp_millis();
    storage.with_db(|db| {
        let changed = match id {
            None => db.execute(
                "INSERT INTO canvas_folders (id, name, created_at, parent_id) VALUES (?1, ?2, ?3, ?4)",
                params![folder_id, trimmed, now, parent_id],
            )?,
            Some(_) => db.execute(
                "UPDATE canvas_folders SET name = ?1, parent_id = ?2 WHERE id = ?3",
                params![trimmed, parent_id, folder_id],
            )?,
        };
        if changed != 1 {
            anyhow::bail!("文件夹已不存在");
        }
        Ok(folder_id)
    })
}

pub fn delete_folder_cascade(storage: &Storage, folder_ids: Vec<String>) -> Result<()> {
    let ids: Vec<String> = folder_ids
        .into_iter()
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if ids.is_empty() {
        return Ok(());
    }
    storage.with_db(|db| {
        let tx = db.transaction()?;
        for id in &ids {
            tx.execute("DELETE FROM canvases WHERE folder_id = ?1", [id])?;
            tx.execute("DELETE FROM canvas_folders WHERE id = ?1", [id])?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn list_canvases(storage: &Storage) -> Result<Vec<CanvasDocument>> {
    storage.with_db(|db| {
        let mut stmt = db.prepare(
            "SELECT c.id, c.title, c.description, c.updated_at, c.folder_id, f.name
             FROM canvases c
             LEFT JOIN canvas_folders f ON f.id = c.folder_id
             ORDER BY c.updated_at DESC, c.id DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(CanvasDocument {
                id: r.get(0)?,
                title: r.get(1)?,
                description: r.get(2)?,
                updated_at: r.get(3)?,
                folder_id: r.get(4)?,
                folder_name: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn save_canvas(
    storage: &Storage,
    id: Option<String>,
    title: String,
    description: String,
    folder_id: Option<String>,
) -> Result<String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        anyhow::bail!("画布名称不能为空");
    }
    let description = description.trim().to_string();
    let folder_id = folder_id.filter(|s| !s.trim().is_empty());
    let canvas_id = id.clone().unwrap_or_else(new_ulid);
    let now = Utc::now().timestamp_millis();
    storage.with_db(|db| {
        let changed = match id {
            None => db.execute(
                "INSERT INTO canvases (id, title, description, created_at, updated_at, folder_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![canvas_id, title, description, now, now, folder_id],
            )?,
            Some(_) => db.execute(
                "UPDATE canvases SET title = ?1, description = ?2, updated_at = ?3, folder_id = ?4 WHERE id = ?5",
                params![title, description, now, folder_id, canvas_id],
            )?,
        };
        if changed != 1 {
            anyhow::bail!("画布已不存在");
        }
        Ok(canvas_id)
    })
}

pub fn delete_canvases(storage: &Storage, ids: Vec<String>) -> Result<()> {
    let unique: Vec<String> = ids.into_iter().collect::<HashSet<_>>().into_iter().collect();
    if unique.is_empty() {
        return Ok(());
    }
    storage.with_db(|db| {
        let tx = db.transaction()?;
        for id in &unique {
            tx.execute("DELETE FROM canvases WHERE id = ?1", [id])?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn load_content(storage: &Storage, id: &str) -> Result<CanvasContent> {
    storage.with_db(|db| {
        let view = db
            .query_row(
                "SELECT x, y, zoom FROM canvas_views WHERE canvas_id = ?1",
                [id],
                |r| {
                    Ok(CanvasView {
                        x: r.get(0)?,
                        y: r.get(1)?,
                        zoom: r.get(2)?,
                    })
                },
            )
            .optional()?
            .unwrap_or_default();

        let mut stmt = db.prepare("SELECT payload FROM canvas_elements WHERE canvas_id = ?1 ORDER BY id")?;
        let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
        let mut items = Vec::new();
        for row in rows {
            let raw = row?;
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                items.push(val);
            }
        }
        Ok(CanvasContent { view, items })
    })
}

pub fn save_content(storage: &Storage, id: &str, view: CanvasView, items: Vec<Value>) -> Result<()> {
    let now = Utc::now().timestamp_millis();
    storage.with_db(|db| {
        let tx = db.transaction()?;
        tx.execute(
            "INSERT INTO canvas_views (canvas_id, x, y, zoom) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(canvas_id) DO UPDATE SET x = excluded.x, y = excluded.y, zoom = excluded.zoom",
            params![id, view.x, view.y, view.zoom],
        )?;

        let mut keep_ids: HashSet<String> = HashSet::with_capacity(items.len());
        for item in &items {
            if let Some(el_id) = item.get("id").and_then(|v| v.as_str()) {
                keep_ids.insert(el_id.to_string());
            }
        }

        // Remove deleted elements
        let existing_ids: Vec<String> = {
            let mut stmt = tx.prepare("SELECT id FROM canvas_elements WHERE canvas_id = ?1")?;
            let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        let mut changed = false;
        for old_id in existing_ids {
            if !keep_ids.contains(&old_id) {
                tx.execute(
                    "DELETE FROM canvas_elements WHERE canvas_id = ?1 AND id = ?2",
                    params![id, old_id],
                )?;
                changed = true;
            }
        }

        // Upsert current elements
        for item in &items {
            let Some(el_id) = item.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            let payload = serde_json::to_string(item)?;
            tx.execute(
                "INSERT INTO canvas_elements (canvas_id, id, payload) VALUES (?1, ?2, ?3)
                 ON CONFLICT(canvas_id, id) DO UPDATE SET payload = excluded.payload",
                params![id, el_id, payload],
            )?;
            changed = true;
        }

        if changed {
            tx.execute("UPDATE canvases SET updated_at = ?1 WHERE id = ?2", params![now, id])?;
        }
        tx.commit()?;
        Ok(())
    })
}

pub fn list_templates(storage: &Storage) -> Result<Vec<CanvasTemplate>> {
    storage.with_db(|db| {
        let mut stmt = db.prepare(
            "SELECT id, name, description, payload, created_at
             FROM canvas_templates
             ORDER BY created_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let raw: String = r.get(3)?;
            let items: Vec<Value> = serde_json::from_str(&raw).unwrap_or_default();
            Ok(CanvasTemplate {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                items,
                created_at: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    })
}

pub fn save_template(storage: &Storage, name: String, description: String, items: Vec<Value>) -> Result<CanvasTemplate> {
    let name = name.trim().to_string();
    if name.is_empty() {
        anyhow::bail!("模板名称不能为空");
    }
    let description = description.trim().to_string();
    let id = new_ulid();
    let now = Utc::now().timestamp_millis();
    let payload = serde_json::to_string(&items)?;
    storage.with_db(|db| {
        db.execute(
            "INSERT INTO canvas_templates (id, name, description, payload, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, name, description, payload, now],
        )?;
        Ok(())
    })?;
    Ok(CanvasTemplate {
        id,
        name,
        description,
        items,
        created_at: now,
    })
}

pub fn delete_template(storage: &Storage, id: &str) -> Result<bool> {
    storage.with_db(|db| {
        let changed = db.execute("DELETE FROM canvas_templates WHERE id = ?1", [id])?;
        Ok(changed > 0)
    })
}

pub fn save_export_file(path: &str, content: &str, is_base64: bool) -> Result<()> {
    let target = Path::new(path);
    if !target.is_absolute() {
        anyhow::bail!("导出路径必须是绝对路径");
    }
    if is_base64 {
        let raw = content.split_once(";base64,").map_or(content, |(_, b)| b);
        let bytes = STANDARD.decode(raw.trim())?;
        std::fs::write(target, bytes)?;
    } else {
        std::fs::write(target, content.as_bytes())?;
    }
    Ok(())
}

pub fn read_image_data_url(path: &str) -> Result<String> {
    let target = Path::new(path);
    if !target.is_absolute() || !target.is_file() {
        anyhow::bail!("图片文件不存在");
    }
    let meta = target.metadata()?;
    if meta.len() > 24 * 1024 * 1024 {
        anyhow::bail!("图片文件超过 24MB 限制");
    }
    let bytes = std::fs::read(target)?;
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        anyhow::bail!("不支持的图片格式");
    };
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    struct TempStorage {
        storage: Option<Storage>,
        path: PathBuf,
    }

    impl TempStorage {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "dedsi_canvas_test_{}_{}_{}.db",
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

    struct TempFileGuard(PathBuf);

    impl TempFileGuard {
        fn new(name: &str) -> Self {
            Self(std::env::temp_dir().join(format!(
                "dedsi_canvas_file_{}_{}_{}",
                std::process::id(),
                new_ulid(),
                name
            )))
        }

        fn path_str(&self) -> &str {
            self.0.to_str().unwrap()
        }
    }

    impl Drop for TempFileGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    #[test]
    fn folder_crud_nested_and_cascade_delete() {
        let tmp = TempStorage::new("folders");
        let storage = tmp.storage();

        // Reject empty folder name
        assert!(save_folder(storage, None, "   ".into(), None).is_err());

        let root_id = save_folder(storage, None, "  Root Folder  ".into(), None).unwrap();
        let child_id =
            save_folder(storage, None, "Child Folder".into(), Some(root_id.clone())).unwrap();
        let keep_id = save_folder(storage, None, "Keep Folder".into(), None).unwrap();

        // Rename child folder
        let updated_id = save_folder(
            storage,
            Some(child_id.clone()),
            "Renamed Child".into(),
            Some(root_id.clone()),
        )
        .unwrap();
        assert_eq!(updated_id, child_id);

        // Updating non-existent folder fails
        assert!(save_folder(storage, Some(new_ulid()), "Ghost".into(), None).is_err());

        // Attach canvases to root, child, and keep folders
        let c1 = save_canvas(storage, None, "Root Canvas".into(), "".into(), Some(root_id.clone()))
            .unwrap();
        let c2 = save_canvas(
            storage,
            None,
            "Child Canvas 1".into(),
            "".into(),
            Some(child_id.clone()),
        )
        .unwrap();
        let c3 = save_canvas(
            storage,
            None,
            "Child Canvas 2".into(),
            "".into(),
            Some(child_id.clone()),
        )
        .unwrap();
        let keep_canvas = save_canvas(
            storage,
            None,
            "Keep Canvas".into(),
            "".into(),
            Some(keep_id.clone()),
        )
        .unwrap();

        // Persist views & elements so we can verify FK cascade
        save_content(
            storage,
            &c1,
            CanvasView { x: 10.0, y: 20.0, zoom: 1.5 },
            vec![json!({"id": "el-1", "type": "rect"})],
        )
        .unwrap();
        save_content(
            storage,
            &c2,
            CanvasView { x: 30.0, y: 40.0, zoom: 2.0 },
            vec![json!({"id": "el-2", "type": "text"})],
        )
        .unwrap();
        save_content(
            storage,
            &keep_canvas,
            CanvasView { x: 5.0, y: 6.0, zoom: 1.0 },
            vec![json!({"id": "el-keep", "type": "note"})],
        )
        .unwrap();

        let folders = list_folders(storage).unwrap();
        assert_eq!(folders.len(), 3);
        let f_root = folders.iter().find(|f| f.id == root_id).unwrap();
        assert_eq!(f_root.name, "Root Folder");
        assert_eq!(f_root.parent_id, None);
        assert_eq!(f_root.canvas_count, 1);

        let f_child = folders.iter().find(|f| f.id == child_id).unwrap();
        assert_eq!(f_child.name, "Renamed Child");
        assert_eq!(f_child.parent_id.as_deref(), Some(root_id.as_str()));
        assert_eq!(f_child.canvas_count, 2);

        // Cascade delete root and child folders
        delete_folder_cascade(storage, vec![root_id.clone(), child_id.clone(), root_id.clone()])
            .unwrap();

        let remaining_folders = list_folders(storage).unwrap();
        assert_eq!(remaining_folders.len(), 1);
        assert_eq!(remaining_folders[0].id, keep_id);

        let remaining_canvases = list_canvases(storage).unwrap();
        assert_eq!(remaining_canvases.len(), 1);
        assert_eq!(remaining_canvases[0].id, keep_canvas);

        // Verify canvas_views and canvas_elements were cascaded away for deleted canvases
        let (view_count, elem_count): (i64, i64) = storage
            .with_db(|db| {
                let views: i64 = db.query_row(
                    "SELECT COUNT(*) FROM canvas_views WHERE canvas_id IN (?1, ?2, ?3)",
                    params![c1, c2, c3],
                    |r| r.get(0),
                )?;
                let elems: i64 = db.query_row(
                    "SELECT COUNT(*) FROM canvas_elements WHERE canvas_id IN (?1, ?2, ?3)",
                    params![c1, c2, c3],
                    |r| r.get(0),
                )?;
                Ok((views, elems))
            })
            .unwrap();
        assert_eq!(view_count, 0, "canvas_views should cascade delete");
        assert_eq!(elem_count, 0, "canvas_elements should cascade delete");

        // Keep canvas content remains intact
        let kept = load_content(storage, &keep_canvas).unwrap();
        assert_eq!(kept.view.x, 5.0);
        assert_eq!(kept.items.len(), 1);
    }

    #[test]
    fn canvas_crud_lifecycle() {
        let tmp = TempStorage::new("canvases");
        let storage = tmp.storage();

        // Reject empty canvas title
        assert!(save_canvas(storage, None, "  ".into(), "desc".into(), None).is_err());

        let folder_id = save_folder(storage, None, "Design".into(), None).unwrap();

        let c1 = save_canvas(
            storage,
            None,
            "  Architecture  ".into(),
            "  system diagram  ".into(),
            Some(folder_id.clone()),
        )
        .unwrap();
        let c2 = save_canvas(storage, None, "Scratchpad".into(), "".into(), None).unwrap();

        // Update c1
        let updated = save_canvas(
            storage,
            Some(c1.clone()),
            "Architecture v2".into(),
            "updated desc".into(),
            Some(folder_id.clone()),
        )
        .unwrap();
        assert_eq!(updated, c1);

        // Updating non-existent canvas fails
        assert!(save_canvas(storage, Some(new_ulid()), "Missing".into(), "".into(), None).is_err());

        let list = list_canvases(storage).unwrap();
        assert_eq!(list.len(), 2);
        let doc1 = list.iter().find(|d| d.id == c1).unwrap();
        assert_eq!(doc1.title, "Architecture v2");
        assert_eq!(doc1.description, "updated desc");
        assert_eq!(doc1.folder_id.as_deref(), Some(folder_id.as_str()));
        assert_eq!(doc1.folder_name.as_deref(), Some("Design"));

        let doc2 = list.iter().find(|d| d.id == c2).unwrap();
        assert_eq!(doc2.folder_id, None);
        assert_eq!(doc2.folder_name, None);

        // Delete empty list is a no-op
        delete_canvases(storage, vec![]).unwrap();
        assert_eq!(list_canvases(storage).unwrap().len(), 2);

        // Delete c1 (with duplicate id)
        delete_canvases(storage, vec![c1.clone(), c1]).unwrap();
        let after = list_canvases(storage).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, c2);
    }

    #[test]
    fn content_persistence_upserts_deletes_and_updates_timestamp() {
        let tmp = TempStorage::new("content");
        let storage = tmp.storage();

        let canvas_id = save_canvas(storage, None, "Board".into(), "".into(), None).unwrap();

        // Default content before first save
        let initial = load_content(storage, &canvas_id).unwrap();
        assert_eq!(initial.view.x, 0.0);
        assert_eq!(initial.view.y, 0.0);
        assert_eq!(initial.view.zoom, 1.0);
        assert!(initial.items.is_empty());

        // Set updated_at to an older timestamp to deterministically verify bump
        let old_ts: i64 = 1_000_000;
        storage
            .with_db(|db| {
                db.execute(
                    "UPDATE canvases SET updated_at = ?1 WHERE id = ?2",
                    params![old_ts, canvas_id],
                )?;
                Ok(())
            })
            .unwrap();

        // Save initial view and two items
        save_content(
            storage,
            &canvas_id,
            CanvasView { x: 120.5, y: -45.0, zoom: 1.25 },
            vec![
                json!({"id": "a", "type": "rect", "label": "first"}),
                json!({"id": "b", "type": "rect", "label": "second"}),
            ],
        )
        .unwrap();

        let loaded = load_content(storage, &canvas_id).unwrap();
        assert_eq!(loaded.view.x, 120.5);
        assert_eq!(loaded.view.y, -45.0);
        assert_eq!(loaded.view.zoom, 1.25);
        assert_eq!(loaded.items.len(), 2);
        assert_eq!(loaded.items[0]["id"], "a");
        assert_eq!(loaded.items[0]["label"], "first");
        assert_eq!(loaded.items[1]["id"], "b");

        let updated_at_after_first = list_canvases(storage).unwrap()[0].updated_at;
        assert!(
            updated_at_after_first > old_ts,
            "save_content should advance updated_at"
        );

        // Reset updated_at again, then update item "a", remove "b", and add "c"
        storage
            .with_db(|db| {
                db.execute(
                    "UPDATE canvases SET updated_at = ?1 WHERE id = ?2",
                    params![old_ts, canvas_id],
                )?;
                Ok(())
            })
            .unwrap();

        save_content(
            storage,
            &canvas_id,
            CanvasView { x: 10.0, y: 20.0, zoom: 0.75 },
            vec![
                json!({"id": "a", "type": "rect", "label": "first-edited"}),
                json!({"id": "c", "type": "text", "label": "third"}),
            ],
        )
        .unwrap();

        let loaded2 = load_content(storage, &canvas_id).unwrap();
        assert_eq!(loaded2.view.x, 10.0);
        assert_eq!(loaded2.view.y, 20.0);
        assert_eq!(loaded2.view.zoom, 0.75);
        assert_eq!(loaded2.items.len(), 2);
        assert_eq!(loaded2.items[0]["id"], "a");
        assert_eq!(loaded2.items[0]["label"], "first-edited");
        assert_eq!(loaded2.items[1]["id"], "c");
        assert_eq!(loaded2.items[1]["label"], "third");

        let updated_at_after_second = list_canvases(storage).unwrap()[0].updated_at;
        assert!(
            updated_at_after_second > old_ts,
            "subsequent save_content should update updated_at"
        );
    }

    #[test]
    fn save_export_file_html_and_base64_png() {
        // Reject relative paths
        assert!(save_export_file("relative/out.html", "<html/>", false).is_err());

        // UTF-8 HTML export
        let html_file = TempFileGuard::new("export.html");
        let html_content = "<!doctype html><html><body><h1>画布导出</h1></body></html>";
        save_export_file(html_file.path_str(), html_content, false).unwrap();
        assert_eq!(std::fs::read_to_string(&html_file.0).unwrap(), html_content);

        // Base64 PNG data URL export
        let png_bytes: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRtestpayload";
        let data_url = format!("data:image/png;base64,{}", STANDARD.encode(png_bytes));
        let png_file = TempFileGuard::new("export.png");
        save_export_file(png_file.path_str(), &data_url, true).unwrap();
        assert_eq!(std::fs::read(&png_file.0).unwrap(), png_bytes);
    }

    #[test]
    fn read_image_data_url_valid_png_and_invalid_files() {
        let png_bytes: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRsample";
        let png_file = TempFileGuard::new("valid.png");
        std::fs::write(&png_file.0, png_bytes).unwrap();

        let data_url = read_image_data_url(png_file.path_str()).unwrap();
        assert_eq!(
            data_url,
            format!("data:image/png;base64,{}", STANDARD.encode(png_bytes))
        );

        // Invalid magic bytes rejected
        let invalid_file = TempFileGuard::new("invalid.bin");
        std::fs::write(&invalid_file.0, b"not an image file").unwrap();
        let err = read_image_data_url(invalid_file.path_str()).unwrap_err();
        assert!(err.to_string().contains("不支持的图片格式"));

        // Relative or non-existent path rejected
        assert!(read_image_data_url("relative.png").is_err());
        let missing = TempFileGuard::new("does_not_exist.png");
        assert!(read_image_data_url(missing.path_str()).is_err());
    }

    #[test]
    fn template_crud_lifecycle() {
        let tmp = TempStorage::new("templates");
        let saved = save_template(
            tmp.storage(),
            "微服务模板".into(),
            "网关+服务+数据库".into(),
            vec![serde_json::json!({"id": "n1", "kind": "rectangle", "text": "Gateway"})],
        )
        .unwrap();
        assert_eq!(saved.name, "微服务模板");
        assert_eq!(saved.items.len(), 1);

        let list = list_templates(tmp.storage()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, saved.id);
        assert_eq!(list[0].items[0]["text"], "Gateway");

        assert!(delete_template(tmp.storage(), &saved.id).unwrap());
        assert!(list_templates(tmp.storage()).unwrap().is_empty());
        assert!(save_template(tmp.storage(), "   ".into(), "".into(), vec![]).is_err());
    }
}
