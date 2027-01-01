use serde::Serialize;
use std::collections::VecDeque;
use std::fs;
use std::path::{Component, Path, PathBuf};

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_SCAN_FILES: usize = 6_000;
const MAX_DEFS: usize = 30;

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "bin",
    "obj",
    ".vs",
    ".idea",
    ".vscode",
    ".dedsi",
    ".next",
    ".nuxt",
    ".output",
    ".cache",
    ".turbo",
    "coverage",
    "__pycache__",
    ".venv",
    "venv",
    ".gradle",
    "packages",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeTreeEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub ext: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeFileContent {
    pub path: String,
    pub content: String,
    pub size: u64,
    pub binary: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeSymbolLocation {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub kind: String,
    pub preview: String,
}

fn should_skip_dir(name: &str) -> bool {
    SKIP_DIRS.iter().any(|s| name.eq_ignore_ascii_case(s))
}

fn resolve_inside(root: &Path, rel: &str) -> Result<(PathBuf, PathBuf), String> {
    let canon_root = fs::canonicalize(root).map_err(|e| format!("目录不存在：{}（{e}）", root.display()))?;
    let trimmed = rel.trim().replace('\\', "/");
    let trimmed = trimmed.trim_start_matches('/');
    let target = if trimmed.is_empty() {
        canon_root.clone()
    } else {
        let mut p = canon_root.clone();
        for part in trimmed.split('/') {
            if part.is_empty() || part == "." {
                continue;
            }
            if part == ".." {
                return Err("非法路径".into());
            }
            p.push(part);
        }
        p
    };
    let canon_target = fs::canonicalize(&target).map_err(|e| format!("路径不存在：{trimmed}（{e}）"))?;
    if !canon_target.starts_with(&canon_root) {
        return Err("不允许访问项目目录之外的文件".into());
    }
    Ok((canon_root, canon_target))
}

fn rel_slash(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for c in rel.components() {
        match c {
            Component::Normal(p) => parts.push(p.to_string_lossy().into_owned()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(parts.join("/"))
}

pub fn list_dir(root: &Path, rel: &str) -> Result<Vec<CodeTreeEntry>, String> {
    let (canon_root, target) = resolve_inside(root, rel)?;
    if !target.is_dir() {
        return Err("目标不是目录".into());
    }
    let entries = fs::read_dir(&target).map_err(|e| format!("读取目录失败：{e}"))?;
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let is_dir = ft.is_dir();
        if is_dir && should_skip_dir(&name) {
            continue;
        }
        if !is_dir && !ft.is_file() {
            continue;
        }
        let Some(rel_path) = rel_slash(&canon_root, &path) else {
            continue;
        };
        let ext = if is_dir {
            String::new()
        } else {
            path.extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
        };
        out.push(CodeTreeEntry {
            name,
            path: rel_path,
            is_dir,
            ext,
        });
    }
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

pub fn read_file(root: &Path, rel: &str) -> Result<CodeFileContent, String> {
    let (canon_root, target) = resolve_inside(root, rel)?;
    if !target.is_file() {
        return Err("目标不是文件".into());
    }
    let meta = fs::metadata(&target).map_err(|e| format!("读取文件信息失败：{e}"))?;
    let size = meta.len();
    let rel_path = rel_slash(&canon_root, &target).unwrap_or_else(|| rel.to_owned());

    let bytes = if size > MAX_FILE_BYTES {
        use std::io::Read;
        let mut f = fs::File::open(&target).map_err(|e| format!("打开文件失败：{e}"))?;
        let mut buf = vec![0u8; MAX_FILE_BYTES as usize];
        let n = f.read(&mut buf).map_err(|e| format!("读取文件失败：{e}"))?;
        buf.truncate(n);
        buf
    } else {
        fs::read(&target).map_err(|e| format!("读取文件失败：{e}"))?
    };

    let sample = &bytes[..bytes.len().min(8192)];
    if sample.contains(&0) {
        return Ok(CodeFileContent {
            path: rel_path,
            content: String::new(),
            size,
            binary: true,
            truncated: false,
        });
    }

    let content = String::from_utf8_lossy(&bytes).into_owned();
    Ok(CodeFileContent {
        path: rel_path,
        content,
        size,
        binary: false,
        truncated: size > MAX_FILE_BYTES,
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Lang {
    CSharp,
    TsJs,
    Java,
}

fn lang_of_ext(ext: &str) -> Option<Lang> {
    match ext.to_ascii_lowercase().as_str() {
        "cs" => Some(Lang::CSharp),
        "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" => Some(Lang::TsJs),
        "java" => Some(Lang::Java),
        _ => None,
    }
}

fn lang_of_path(path: &str) -> Option<Lang> {
    Path::new(path).extension().and_then(|e| e.to_str()).and_then(lang_of_ext)
}

fn is_ident_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'$'
}

fn find_word_col(line: &str, symbol: &str) -> Option<usize> {
    let bytes = line.as_bytes();
    let sym = symbol.as_bytes();
    if sym.is_empty() || sym.len() > bytes.len() {
        return None;
    }
    let mut start = 0;
    while let Some(pos) = line[start..].find(symbol) {
        let idx = start + pos;
        let left_ok = idx == 0 || !is_ident_char(bytes[idx - 1]);
        let right_idx = idx + sym.len();
        let right_ok = right_idx == bytes.len() || !is_ident_char(bytes[right_idx]);
        if left_ok && right_ok {
            return Some(idx);
        }
        start = idx + 1;
    }
    None
}

fn strip_line_comment(line: &str) -> &str {
    // Simple split on // when not inside quotes
    let mut in_single = false;
    let mut in_double = false;
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'\\' && (in_single || in_double) {
            i += 2;
            continue;
        }
        if b == b'\'' && !in_double {
            in_single = !in_single;
        } else if b == b'"' && !in_single {
            in_double = !in_double;
        } else if !in_single && !in_double && b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
            return &line[..i];
        }
        i += 1;
    }
    line
}

fn is_control_keyword(word: &str) -> bool {
    matches!(
        word,
        "if" | "else"
            | "for"
            | "foreach"
            | "while"
            | "switch"
            | "catch"
            | "lock"
            | "using"
            | "return"
            | "throw"
            | "new"
            | "typeof"
            | "nameof"
            | "sizeof"
            | "await"
            | "yield"
            | "case"
            | "default"
            | "delete"
            | "super"
            | "this"
            | "synchronized"
    )
}

fn match_definition(line: &str, symbol: &str, lang: Lang) -> Option<(&'static str, usize)> {
    let code = strip_line_comment(line);
    let trimmed = code.trim();
    if trimmed.is_empty() || trimmed.starts_with('*') || trimmed.starts_with("/*") {
        return None;
    }
    let col = find_word_col(code, symbol)?;
    let before = code[..col].trim_end();
    let after = code[col + symbol.len()..].trim_start();

    // 1. Type declarations across all languages
    let last_before_word = before
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '@')
        .filter(|w| !w.is_empty())
        .last()
        .unwrap_or("");

    match lang {
        Lang::TsJs => {
            if matches!(last_before_word, "class" | "interface" | "type" | "enum") {
                return Some((
                    if last_before_word == "class" {
                        "class"
                    } else if last_before_word == "interface" {
                        "interface"
                    } else {
                        "type"
                    },
                    col + 1,
                ));
            }
            if last_before_word == "function" && (after.starts_with('(') || after.starts_with('<')) {
                return Some(("function", col + 1));
            }
            // const/let/var foo = (...) => ... or const foo = function(...)
            if matches!(last_before_word, "const" | "let" | "var") {
                let is_fn_assign = after.starts_with('=')
                    || after.starts_with(':')
                    || after.starts_with('?');
                if is_fn_assign && (after.contains("=>") || after.contains("function")) {
                    return Some(("function", col + 1));
                }
            }
            // Class / object method: [modifiers] name<T>(...) [: Ret] {
            if (after.starts_with('(') || after.starts_with('<'))
                && !before.ends_with('.')
                && !before.ends_with("?.")
                && !before.ends_with("new")
                && !is_control_keyword(last_before_word)
            {
                let before_clean = before.trim();
                let modifiers_ok = before_clean.is_empty()
                    || before_clean.split_whitespace().all(|tok| {
                        matches!(
                            tok,
                            "public"
                                | "private"
                                | "protected"
                                | "static"
                                | "async"
                                | "readonly"
                                | "override"
                                | "abstract"
                                | "get"
                                | "set"
                                | "export"
                                | "default"
                        )
                    });
                if modifiers_ok {
                    // Reject bare function calls like `foo(a, b);` — method definitions end with `{`, `=>`, or have a type annotation / interface signature
                    let ends_like_def = trimmed.ends_with('{')
                        || trimmed.ends_with("=>")
                        || trimmed.ends_with(')')
                        || (trimmed.contains("):") && trimmed.ends_with(';'));
                    let looks_like_call = trimmed.ends_with(");") && !trimmed.contains("):");
                    if ends_like_def && !looks_like_call && !before_clean.ends_with('=') {
                        return Some(("method", col + 1));
                    }
                }
            }
            // Object literal arrow property: `foo: (...) =>`
            if after.starts_with(':') && (after.contains("=>") || after.contains("function")) && before.trim().is_empty() {
                return Some(("method", col + 1));
            }
        }
        Lang::CSharp => {
            if matches!(last_before_word, "class" | "struct" | "record" | "interface" | "enum" | "delegate") {
                return Some((
                    if last_before_word == "interface" {
                        "interface"
                    } else if matches!(last_before_word, "class" | "struct" | "record") {
                        "class"
                    } else {
                        "type"
                    },
                    col + 1,
                ));
            }
            // C# method / constructor: must have `(` or `<` after symbol, not preceded by `.` or `new` or control keywords
            if (after.starts_with('(') || after.starts_with('<'))
                && !before.is_empty()
                && !before.ends_with('.')
                && !before.ends_with("?.")
                && !before.ends_with("=>")
                && !before.ends_with('=')
                && !before.ends_with('(')
                && !before.ends_with(',')
                && !is_control_keyword(last_before_word)
            {
                let has_modifier_or_type = before.split_whitespace().next().is_some();
                let is_call_stmt = trimmed.ends_with(");")
                    && !before.split_whitespace().any(|w| {
                        matches!(
                            w,
                            "public" | "private" | "protected" | "internal" | "abstract" | "extern" | "partial" | "void" | "Task"
                        )
                    })
                    && !trimmed.starts_with("Task<");
                if has_modifier_or_type && !is_call_stmt {
                    return Some(("method", col + 1));
                }
            }
            // C# property: `public string Name { get; set; }` or `public int Count => ...`
            if (after.starts_with('{') || after.starts_with("=>"))
                && !before.is_empty()
                && !before.ends_with('.')
                && !before.ends_with('=')
                && before.split_whitespace().any(|w| matches!(w, "public" | "private" | "protected" | "internal"))
            {
                return Some(("property", col + 1));
            }
        }
        Lang::Java => {
            if matches!(last_before_word, "class" | "interface" | "record" | "enum" | "@interface") {
                return Some((
                    if last_before_word == "interface" || last_before_word == "@interface" {
                        "interface"
                    } else if matches!(last_before_word, "class" | "record") {
                        "class"
                    } else {
                        "type"
                    },
                    col + 1,
                ));
            }
            if after.starts_with('(')
                && !before.is_empty()
                && !before.ends_with('.')
                && !before.ends_with('=')
                && !before.ends_with('(')
                && !before.ends_with(',')
                && !is_control_keyword(last_before_word)
            {
                let has_modifier = before.split_whitespace().any(|w| {
                    matches!(
                        w,
                        "public" | "private" | "protected" | "static" | "final" | "abstract" | "synchronized" | "default" | "native"
                    )
                });
                let ends_like_method = trimmed.ends_with('{') || trimmed.contains("throws ") || (has_modifier && trimmed.ends_with(';'));
                let is_interface_method = !trimmed.ends_with(");")
                    || has_modifier
                    || before.split_whitespace().count() == 1;
                if (ends_like_method || is_interface_method) && !trimmed.starts_with("return ") {
                    return Some(("method", col + 1));
                }
            }
        }
    }

    None
}

pub fn find_definitions(root: &Path, current_file: &str, symbol: &str) -> Result<Vec<CodeSymbolLocation>, String> {
    let symbol = symbol.trim();
    if symbol.is_empty() || !symbol.bytes().all(is_ident_char) || is_control_keyword(symbol) {
        return Ok(Vec::new());
    }
    let canon_root = fs::canonicalize(root).map_err(|e| format!("目录不存在：{}（{e}）", root.display()))?;
    let current_norm = current_file.replace('\\', "/");
    let current_dir = Path::new(&current_norm).parent().and_then(|p| p.to_str()).unwrap_or("");
    let current_lang = lang_of_path(&current_norm);

    let mut hits: Vec<(i32, CodeSymbolLocation)> = Vec::new();
    let mut queue = VecDeque::from([canon_root.clone()]);
    let mut scanned = 0usize;

    while let Some(dir) = queue.pop_front() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                if !should_skip_dir(&name) {
                    queue.push_back(path);
                }
                continue;
            }
            if !ft.is_file() {
                continue;
            }
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
            let Some(lang) = lang_of_ext(ext) else { continue };
            scanned += 1;
            if scanned > MAX_SCAN_FILES {
                break;
            }
            let Ok(meta) = fs::metadata(&path) else { continue };
            if meta.len() > MAX_FILE_BYTES {
                continue;
            }
            let Ok(text) = fs::read_to_string(&path) else { continue };
            if !text.contains(symbol) {
                continue;
            }
            let Some(rel_path) = rel_slash(&canon_root, &path) else { continue };
            let rel_dir = Path::new(&rel_path).parent().and_then(|p| p.to_str()).unwrap_or("");

            for (idx, line) in text.lines().enumerate() {
                if !line.contains(symbol) {
                    continue;
                }
                if let Some((kind, col)) = match_definition(line, symbol, lang) {
                    let mut score = 0;
                    if rel_path == current_norm {
                        score += 100;
                    } else if !current_dir.is_empty() && rel_dir == current_dir {
                        score += 30;
                    }
                    if current_lang == Some(lang) {
                        score += 20;
                    }
                    if matches!(kind, "method" | "function") {
                        score += 15;
                    }
                    hits.push((
                        score,
                        CodeSymbolLocation {
                            path: rel_path.clone(),
                            line: idx + 1,
                            column: col,
                            kind: kind.to_owned(),
                            preview: line.trim().chars().take(120).collect(),
                        },
                    ));
                }
            }
        }
        if scanned > MAX_SCAN_FILES {
            break;
        }
    }

    hits.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.path.cmp(&b.1.path)).then_with(|| a.1.line.cmp(&b.1.line)));
    hits.truncate(MAX_DEFS);
    Ok(hits.into_iter().map(|(_, loc)| loc).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_csharp_ts_js_java_methods() {
        assert_eq!(match_definition("  public async Task<Order> PlaceOrderAsync(Guid id) {", "PlaceOrderAsync", Lang::CSharp).map(|m| m.0), Some("method"));
        assert_eq!(match_definition("  public class OrderService {", "OrderService", Lang::CSharp).map(|m| m.0), Some("class"));
        assert_eq!(match_definition("  await service.PlaceOrderAsync(id);", "PlaceOrderAsync", Lang::CSharp), None);

        assert_eq!(match_definition("export async function fetchOrders(id: string) {", "fetchOrders", Lang::TsJs).map(|m| m.0), Some("function"));
        assert_eq!(match_definition("const calcTotal = (items: Item[]) => {", "calcTotal", Lang::TsJs).map(|m| m.0), Some("function"));
        assert_eq!(match_definition("  async loadData(id: string): Promise<void> {", "loadData", Lang::TsJs).map(|m| m.0), Some("method"));
        assert_eq!(match_definition("  this.loadData(id);", "loadData", Lang::TsJs), None);

        assert_eq!(match_definition("  public static List<String> parseTokens(String input) throws IOException {", "parseTokens", Lang::Java).map(|m| m.0), Some("method"));
        assert_eq!(match_definition("  public interface OrderRepository {", "OrderRepository", Lang::Java).map(|m| m.0), Some("interface"));
        assert_eq!(match_definition("  return parseTokens(raw);", "parseTokens", Lang::Java), None);
    }
}
