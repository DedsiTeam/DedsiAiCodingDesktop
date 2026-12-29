use base64::{engine::general_purpose::STANDARD, Engine};
use std::path::{Path, PathBuf};

const LIMIT: usize = 24 * 1024 * 1024;

fn data_url(bytes: &[u8]) -> Option<String> {
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        return None;
    };
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

fn generated_dir() -> PathBuf {
    std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::agents::acp::home_dir().join(".codex"))
        .join("generated_images")
}

fn read_under(root: &Path, path: &Path) -> Option<String> {
    let root = root.canonicalize().ok()?;
    let path = root.join(path).canonicalize().ok()?;
    if !path.starts_with(&root) {
        return None;
    }
    let meta = path.metadata().ok()?;
    if !meta.is_file() || meta.len() > LIMIT as u64 {
        return None;
    }
    data_url(&std::fs::read(path).ok()?)
}

pub fn generated(result: Option<&str>, saved: Option<&str>) -> Option<String> {
    let inline = result.and_then(|raw| {
        let encoded = raw.trim();
        let encoded = encoded
            .split_once(";base64,")
            .map_or(encoded, |(_, data)| data);
        if encoded.len() > LIMIT / 3 * 4 {
            return None;
        }
        data_url(&STANDARD.decode(encoded).ok()?)
    });
    inline.or_else(|| read_under(&generated_dir(), Path::new(saved?)))
}

#[tauri::command]
pub fn preview_image(cwd: String, path: String) -> Option<String> {
    let path = Path::new(&path);
    if !Path::new(&cwd).is_absolute() {
        return None;
    }
    read_under(Path::new(&cwd), path).or_else(|| {
        if path.is_absolute() {
            read_under(&generated_dir(), path)
        } else {
            None
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_is_scoped_and_checks_the_file_type() {
        let root = std::env::temp_dir().join(format!("dedsi-preview-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        std::fs::create_dir(root.join("project")).unwrap();
        let cwd = root.join("project").to_string_lossy().into_owned();
        std::fs::write(root.join("project/test.png"), b"not an image").unwrap();
        std::fs::write(root.join("outside.png"), b"\x89PNG\r\n\x1a\n").unwrap();
        assert!(preview_image(cwd.clone(), "test.png".into()).is_none());
        assert!(preview_image(cwd.clone(), "../outside.png".into()).is_none());
        std::fs::copy(root.join("outside.png"), root.join("project/test.png")).unwrap();
        assert!(preview_image(cwd, "./test.png".into())
            .unwrap()
            .starts_with("data:image/png;base64,"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
