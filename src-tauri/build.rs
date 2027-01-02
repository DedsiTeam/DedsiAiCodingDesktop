fn main() {
    // 调试构建单独用开发标识。否则它会和安装版共用窗口锁、数据目录和通知身份。
    if std::env::var("PROFILE").ok().as_deref() == Some("debug") {
        apply_dev_identity();
    }
    println!("cargo:rerun-if-changed=tauri.dev.conf.json");
    // 托盘图标由 include_image! 在编译时嵌入，单独替换图标也需要重新编译。
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}

fn apply_dev_identity() {
    let overlay: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string("tauri.dev.conf.json").expect("缺少 tauri.dev.conf.json"))
            .expect("tauri.dev.conf.json 不是合法 JSON");
    let mut config = match std::env::var("TAURI_CONFIG") {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({})),
        Err(_) => serde_json::json!({}),
    };
    if let (Some(target), Some(source)) = (config.as_object_mut(), overlay.as_object()) {
        for (key, value) in source {
            target.insert(key.clone(), value.clone());
        }
    }
    // Rust 1.99 起改进程环境需要显式 unsafe。这里只在构建脚本里改，编译子进程随后读取。
    unsafe {
        std::env::set_var("TAURI_CONFIG", config.to_string());
    }
}
