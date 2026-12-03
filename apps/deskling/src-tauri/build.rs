fn main() {
    // tauri.conf.json 把 runtime/pipeline 作为资源；直接 cargo test/build 时
    // beforeBuildCommand 不会跑，先建一个空目录让资源 glob 能展开。
    // 真正的构建由 tauri CLI 先执行 prepare:runtime 填入文件。
    let pipeline = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("runtime")
        .join("pipeline");
    if !pipeline.exists() {
        let _ = std::fs::create_dir_all(&pipeline);
    }
    // glob 至少匹配到一个文件才不会让 tauri-build 报错。
    if !pipeline.join("cli.ts").exists() {
        let _ = std::fs::write(pipeline.join(".keep"), b"");
    }
    tauri_build::build()
}
