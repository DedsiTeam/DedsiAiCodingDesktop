use std::collections::VecDeque;
use std::fs;
use std::path::Path;

const MAX_RESULTS: usize = 40;
const MAX_VISITS: usize = 20_000;

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    ".dedsi",
    "build",
    "out",
    "coverage",
    ".next",
    ".nuxt",
    ".output",
    ".cache",
    ".parcel-cache",
    ".turbo",
    ".svelte-kit",
    ".angular",
    "__pycache__",
    ".venv",
    "venv",
    ".tox",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    ".gradle",
    ".pnpm-store",
    "bower_components",
    ".yarn",
];

struct IgnoreRule {
    negated: bool,
    dir_only: bool,
    anchored: bool,
    pattern: String,
}

/// Lists project files for composer mentions.
pub fn list_project_files(cwd: &Path, query: &str) -> Result<Vec<String>, String> {
    if !cwd.is_dir() {
        return Err(format!("目录不存在：{}", cwd.display()));
    }

    let root = fs::canonicalize(cwd).map_err(|e| format!("目录不存在：{}（{e}）", cwd.display()))?;
    let ignores = read_top_gitignore(cwd);
    let needle = query.trim().replace('\\', "/").to_lowercase();
    let mut results = Vec::new();
    let mut queue = VecDeque::from([cwd.to_path_buf()]);
    let mut visits = 0usize;

    while let Some(dir) = queue.pop_front() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => continue,
        };

        let mut children: Vec<_> = entries.filter_map(|entry| entry.ok()).collect();
        children.sort_by(|a, b| a.file_name().cmp(&b.file_name()));

        for entry in children {
            visits += 1;
            if visits > MAX_VISITS {
                return Ok(results);
            }

            let path = entry.path();
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(_) => continue,
            };

            if file_type.is_symlink() {
                if let Some(rel) = symlink_file_rel(cwd, &root, &path) {
                    if is_ignored(&rel, false, &ignores) {
                        continue;
                    }
                    if needle.is_empty() || rel.to_lowercase().contains(&needle) {
                        results.push(rel);
                        if results.len() >= MAX_RESULTS {
                            return Ok(results);
                        }
                    }
                }
                continue;
            }

            if file_type.is_dir() {
                if should_skip_dir(&name) {
                    continue;
                }
                let Some(rel) = relative_slash(cwd, &path) else {
                    continue;
                };
                if is_ignored(&rel, true, &ignores) || !is_inside(&root, &path) {
                    continue;
                }
                queue.push_back(path);
                continue;
            }

            if !file_type.is_file() || !is_inside(&root, &path) {
                continue;
            }
            let Some(rel) = relative_slash(cwd, &path) else {
                continue;
            };
            if is_ignored(&rel, false, &ignores) {
                continue;
            }
            if needle.is_empty() || rel.to_lowercase().contains(&needle) {
                results.push(rel);
                if results.len() >= MAX_RESULTS {
                    return Ok(results);
                }
            }
        }
    }

    Ok(results)
}

fn should_skip_dir(name: &str) -> bool {
    SKIP_DIRS.iter().any(|skip| name.eq_ignore_ascii_case(skip))
}

fn relative_slash(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in rel.components() {
        match component {
            std::path::Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            std::path::Component::CurDir => {}
            _ => return None,
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn is_inside(root: &Path, path: &Path) -> bool {
    let Ok(candidate) = fs::canonicalize(path) else {
        return false;
    };
    path_is_within(root, &candidate)
}

fn path_is_within(root: &Path, candidate: &Path) -> bool {
    #[cfg(windows)]
    {
        let root_s = normalize_win(root);
        let cand_s = normalize_win(candidate);
        cand_s == root_s || cand_s.starts_with(&(root_s + "\\"))
    }
    #[cfg(not(windows))]
    {
        candidate.starts_with(root)
    }
}

#[cfg(windows)]
fn normalize_win(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn symlink_file_rel(cwd: &Path, root: &Path, path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || !is_inside(root, path) {
        return None;
    }
    relative_slash(cwd, path)
}

fn read_top_gitignore(cwd: &Path) -> Vec<IgnoreRule> {
    let Ok(text) = fs::read_to_string(cwd.join(".gitignore")) else {
        return Vec::new();
    };
    text.lines().filter_map(parse_ignore_line).collect()
}

fn parse_ignore_line(line: &str) -> Option<IgnoreRule> {
    let mut raw = line.trim();
    if raw.is_empty() || raw.starts_with('#') {
        return None;
    }
    let mut negated = false;
    if let Some(rest) = raw.strip_prefix('!') {
        negated = true;
        raw = rest.trim();
        if raw.is_empty() {
            return None;
        }
    }
    let dir_only = raw.ends_with('/');
    raw = raw.trim_end_matches('/');
    let anchored = raw.starts_with('/');
    raw = raw.trim_start_matches('/');
    if raw.is_empty() {
        return None;
    }
    Some(IgnoreRule {
        negated,
        dir_only,
        anchored,
        pattern: raw.replace('\\', "/"),
    })
}

fn is_ignored(rel: &str, is_dir: bool, rules: &[IgnoreRule]) -> bool {
    let mut ignored = false;
    for rule in rules {
        if rule_matches(rule, rel, is_dir) {
            ignored = !rule.negated;
        }
    }
    ignored
}

fn rule_matches(rule: &IgnoreRule, rel: &str, is_dir: bool) -> bool {
    if pattern_matches_path(rule, rel) {
        return !rule.dir_only || is_dir;
    }
    // A directory rule also hides files under that directory.
    ancestor_paths(rel).any(|ancestor| pattern_matches_path(rule, ancestor))
}

fn pattern_matches_path(rule: &IgnoreRule, rel: &str) -> bool {
    if rule.anchored || rule.pattern.contains('/') {
        return glob_match(&rule.pattern, rel);
    }
    glob_match(&rule.pattern, rel) || rel.split('/').any(|part| glob_match(&rule.pattern, part))
}

fn ancestor_paths(rel: &str) -> impl Iterator<Item = &str> {
    rel.match_indices('/').map(|(idx, _)| &rel[..idx])
}

fn glob_match(pattern: &str, text: &str) -> bool {
    let pat: Vec<char> = pattern.chars().collect();
    let txt: Vec<char> = text.chars().collect();
    glob_rec(&pat, &txt)
}

fn glob_rec(pat: &[char], text: &[char]) -> bool {
    match (pat.first().copied(), text.first().copied()) {
        (None, None) => true,
        (Some('*'), _) => {
            if pat.get(1) == Some(&'*') {
                let rest = if pat.get(2) == Some(&'/') { &pat[3..] } else { &pat[2..] };
                if glob_rec(rest, text) {
                    return true;
                }
                if text.is_empty() {
                    return false;
                }
                return glob_rec(pat, &text[1..]);
            }
            if glob_rec(&pat[1..], text) {
                return true;
            }
            if text.is_empty() || text[0] == '/' {
                return false;
            }
            glob_rec(pat, &text[1..])
        }
        (Some('?'), Some(ch)) => ch != '/' && glob_rec(&pat[1..], &text[1..]),
        (Some(p), Some(t)) if p == t || p.eq_ignore_ascii_case(&t) => glob_rec(&pat[1..], &text[1..]),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_project() -> std::path::PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("dedsi-files-{nanos}"));
        fs::create_dir_all(dir.join("src/chat")).unwrap();
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(dir.join("dist")).unwrap();
        fs::write(dir.join("README.md"), "readme").unwrap();
        fs::write(dir.join("src/chat/Composer.tsx"), "composer").unwrap();
        fs::write(dir.join("src/chat/slash.ts"), "slash").unwrap();
        fs::write(dir.join("node_modules/pkg/index.js"), "dep").unwrap();
        fs::write(dir.join("dist/bundle.js"), "built").unwrap();
        fs::write(dir.join("debug.local"), "local").unwrap();
        fs::write(dir.join(".gitignore"), "node_modules\ndist\n*.local\n").unwrap();
        dir
    }

    #[test]
    fn missing_cwd_is_an_error() {
        let err = list_project_files(Path::new("definitely-missing-dedsi-cwd"), "").unwrap_err();
        assert!(err.contains("目录不存在"));
    }

    #[test]
    fn lists_relative_files_and_skips_ignored_dirs() {
        let dir = temp_project();
        let files = list_project_files(&dir, "").unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert!(files.iter().any(|p| p == "src/chat/Composer.tsx"));
        assert!(files.iter().any(|p| p == "README.md"));
        assert!(files.iter().all(|p| !p.contains('\\')));
        assert!(files.iter().all(|p| !p.starts_with("node_modules/") && !p.starts_with("dist/")));
        assert!(!files.iter().any(|p| p == "debug.local"));
        assert!(files.len() <= 40);
    }

    #[test]
    fn query_is_case_insensitive_substring() {
        let dir = temp_project();
        let files = list_project_files(&dir, "COMPOSER").unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(files, vec!["src/chat/Composer.tsx".to_string()]);
    }
}
