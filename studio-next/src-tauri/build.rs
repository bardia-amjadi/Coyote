fn main() {
    // tauri::generate_context! needs the front-end folder to exist even for `cargo test`/`cargo check`.
    // `npm run build` fills it for real; this only creates a placeholder when it is missing.
    let dist = std::path::Path::new("../dist");
    if !dist.join("index.html").exists() {
        let _ = std::fs::create_dir_all(dist);
        let _ = std::fs::write(dist.join("index.html"), "<!doctype html><title>Coyote Studio</title><p>Run npm run build first.</p>");
    }
    tauri_build::build()
}
