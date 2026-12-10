//! Coyote Studio (Tauri 2): the Rust side. The window is React/TypeScript (../src); everything that touches files,
//! processes, git or the toolchain is here and reaches the UI through the commands below and the events
//! run:out, run:err, run:exit, debug:event, term:data, term:exit.
pub mod actions;
pub mod debug;
pub mod diag;
pub mod git;
pub mod project;
pub mod projectxml;
pub mod runner;
pub mod search;
pub mod settings;
pub mod term;
pub mod toolchain;
pub mod vision;
pub mod util;

use actions::RunSlot;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use util::{s, Emit};

pub struct AppState {
    settings: Mutex<settings::Settings>,
    tc: Mutex<toolchain::Toolchain>,
    run: RunSlot,
    debug: Mutex<Option<Arc<debug::Debug>>>,
    terms: Mutex<HashMap<u32, term::Term>>,
    next_term: AtomicU32,
    open_path: Mutex<Option<String>>,
}

type R<T> = Result<T, String>;

fn emitter(app: &AppHandle) -> Emit {
    let a = app.clone();
    Arc::new(move |name, payload| {
        let _ = a.emit(name, payload);
    })
}

impl AppState {
    fn tc(&self) -> toolchain::Toolchain {
        self.tc.lock().map(|t| t.clone()).unwrap_or_default()
    }
    fn refresh_tc(&self) -> toolchain::Toolchain {
        let dir = self.settings.lock().map(|s| s.get_str("toolchainDir")).unwrap_or_default();
        let t = toolchain::discover(&dir);
        if let Ok(mut g) = self.tc.lock() {
            *g = t.clone();
        }
        t
    }
}

fn docs_dir() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let app = exe.parent()?;
    [app.join("..").join("docs"), app.join("..").join("..").join("docs"), app.join("..").join("..").join("..").join("docs")].into_iter().find(|p| p.is_dir()).map(|p| s(&p.canonicalize().unwrap_or(p)))
}

// ---------------------------------------------------------------- app
#[tauri::command]
async fn app_info(st: State<'_, AppState>) -> R<Value> {
    let settings = st.settings.lock().map_err(|e| e.to_string())?;
    Ok(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "toolchain": st.tc(),
        "platform": std::env::consts::OS,
        "settings": settings.data,
        "defaults": settings::defaults(),
        "home": std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default(),
        "docs": docs_dir(),
        "shell": term::default_shell(),
    }))
}

#[tauri::command]
async fn set_setting(st: State<'_, AppState>, key: String, value: Value) -> R<Value> {
    st.settings.lock().map_err(|e| e.to_string())?.set(&key, value);
    if key == "toolchainDir" {
        st.refresh_tc();
    }
    Ok(json!({"toolchain": st.tc()}))
}

#[tauri::command]
async fn take_open_path(st: State<'_, AppState>) -> R<Option<String>> {
    Ok(st.open_path.lock().map_err(|e| e.to_string())?.take())
}

#[tauri::command]
async fn tool_versions(st: State<'_, AppState>) -> R<Value> {
    Ok(actions::versions(&st.tc()))
}

#[tauri::command]
async fn tool_doctor(st: State<'_, AppState>) -> R<String> {
    actions::doctor(&st.tc())
}

// ---------------------------------------------------------------- dialogs
fn pick(f: rfd::FileDialog, dir: Option<String>) -> rfd::FileDialog {
    match dir {
        Some(d) if !d.is_empty() => f.set_directory(d),
        _ => f,
    }
}

#[tauri::command]
async fn dialog_open_folder() -> R<Option<String>> {
    Ok(rfd::FileDialog::new().pick_folder().map(|p| s(&p)))
}

#[tauri::command]
async fn dialog_open_file(start: Option<String>) -> R<Option<String>> {
    Ok(pick(rfd::FileDialog::new().add_filter("Coyote", &["coy"]).add_filter("All files", &["*"]), start).pick_file().map(|p| s(&p)))
}

/// `<coyote>/vision/styles` next to the toolchain's bin folder (where the setup puts the design packs).
fn installed_styles(st: &AppState) -> Option<PathBuf> {
    let dir = st.tc().dir?;
    let p = Path::new(&dir).parent()?.join("vision").join("styles");
    p.is_dir().then_some(p)
}

#[tauri::command]
async fn vision_packs(state: tauri::State<'_, AppState>, project: String) -> R<Value> {
    Ok(vision::list_packs(installed_styles(&state).as_deref(), Path::new(&project)))
}

#[tauri::command]
async fn vision_pack_add(state: tauri::State<'_, AppState>, project: String, name: String) -> R<String> {
    vision::add_pack(installed_styles(&state).as_deref(), Path::new(&project), &name)
}

#[tauri::command]
async fn vision_components(project: String) -> R<Value> {
    Ok(vision::list_components(Path::new(&project)))
}

#[tauri::command]
async fn dialog_open_lib() -> R<Option<String>> {
    Ok(rfd::FileDialog::new().add_filter("Coyote library", &["lib"]).pick_file().map(|p| s(&p)))
}

#[tauri::command]
async fn lib_add_file(root: String, file: String) -> R<String> {
    actions::add_foreign_lib(Path::new(&root), Path::new(&file))
}

#[tauri::command]
async fn dialog_open_project() -> R<Option<String>> {
    Ok(rfd::FileDialog::new().add_filter("Coyote project", &["cyproj", "json"]).pick_file().and_then(|p| p.parent().map(s)))
}

#[tauri::command]
async fn dialog_save_as(default: Option<String>) -> R<Option<String>> {
    let mut d = rfd::FileDialog::new().add_filter("Coyote", &["coy"]);
    if let Some(p) = default.as_deref().map(Path::new) {
        if let Some(dir) = p.parent() {
            d = d.set_directory(dir);
        }
        if let Some(n) = p.file_name() {
            d = d.set_file_name(n.to_string_lossy());
        }
    }
    Ok(d.save_file().map(|p| s(&p)))
}

// ---------------------------------------------------------------- files
#[tauri::command]
async fn fs_list(dir: String) -> R<Vec<project::Entry>> {
    Ok(project::list_dir(Path::new(&dir)))
}

#[tauri::command]
async fn fs_read(file: String) -> R<String> {
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command]
async fn fs_write(file: String, text: String) -> R<()> {
    std::fs::write(&file, text).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_create(file: String, text: Option<String>) -> R<()> {
    let p = Path::new(&file);
    if p.exists() {
        return Err("already exists".into());
    }
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(p, text.unwrap_or_default()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_mkdir(dir: String) -> R<()> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_rename(from: String, to: String) -> R<()> {
    if Path::new(&to).exists() {
        return Err("target exists".into());
    }
    std::fs::rename(from, to).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_delete(path: String) -> R<()> {
    let p = Path::new(&path);
    if p.is_dir() { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) }.map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_reveal(path: String) -> R<()> {
    let p = Path::new(&path);
    let dir = if p.is_dir() { p.to_path_buf() } else { p.parent().map(Path::to_path_buf).unwrap_or_default() };
    let (prog, args): (&str, Vec<String>) = if cfg!(windows) {
        ("explorer.exe", if p.is_file() { vec![format!("/select,{}", s(p))] } else { vec![s(&dir)] })
    } else if cfg!(target_os = "macos") {
        ("open", vec![s(&dir)])
    } else {
        ("xdg-open", vec![s(&dir)])
    };
    std::process::Command::new(prog).args(args).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_files(root: String) -> R<Vec<String>> {
    Ok(search::list_files(Path::new(&root), 5000))
}

#[tauri::command]
async fn fs_search(root: String, query: String, opts: Option<search::Opts>) -> R<search::SearchResult> {
    Ok(search::search_text(Path::new(&root), &query, &opts.unwrap_or_default()))
}

// ---------------------------------------------------------------- projects
#[tauri::command]
async fn project_open(st: State<'_, AppState>, dir: String) -> R<Value> {
    st.settings.lock().map_err(|e| e.to_string())?.add_recent(&dir);
    let root = project::find_project_root(Path::new(&dir));
    let manifest = root.as_deref().map(project::read_manifest);
    Ok(json!({"root": root.map(|p| s(&p)), "manifest": manifest}))
}

#[tauri::command]
async fn project_root(file: String) -> R<Value> {
    let root = project::find_project_root(Path::new(&file));
    let manifest = root.as_deref().map(project::read_manifest);
    Ok(json!({"root": root.map(|p| s(&p)), "manifest": manifest}))
}

#[tauri::command]
async fn project_new(st: State<'_, AppState>, parent: String, name: String, kind: String) -> R<String> {
    actions::new_project(&st.tc(), Path::new(&parent), &name, &kind)
}

#[tauri::command]
async fn project_delete(st: State<'_, AppState>, path: String) -> R<()> {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
    project::delete_project_folder(Path::new(&path), Path::new(&home))?;
    // forget it in the recent and pinned lists as well
    let mut g = st.settings.lock().map_err(|e| e.to_string())?;
    for k in ["recent", "pinned"] {
        if let Some(Value::Array(a)) = g.data.get(k).cloned() {
            g.set(k, Value::Array(a.into_iter().filter(|x| x.as_str() != Some(path.as_str())).collect()));
        }
    }
    Ok(())
}

#[tauri::command]
async fn solution_read(dir: String) -> R<Value> {
    Ok(project::read_solution(Path::new(&dir)).unwrap_or(Value::Null))
}

/// `cpm sln <args>` in `dir`: new, add, remove, startup.
#[tauri::command]
async fn solution_cmd(st: State<'_, AppState>, dir: String, args: Vec<String>) -> R<String> {
    let mut a = vec!["sln"];
    a.extend(args.iter().map(String::as_str));
    actions::cpm_capture(&st.tc(), Path::new(&dir), &a)
}

#[tauri::command]
async fn run_solution(app: AppHandle, st: State<'_, AppState>, file: String, workflow: String) -> R<()> {
    actions::run_solution(&st.tc(), &st.run, Path::new(&file), &workflow, emitter(&app))
}

#[tauri::command]
async fn template_list(st: State<'_, AppState>) -> R<Vec<Value>> {
    actions::template_list(&st.tc())
}

/// Saves the project in `root` as a template: into the user's template folder, or into `file` when given.
#[tauri::command]
async fn template_save(st: State<'_, AppState>, root: String, name: String, description: String, file: Option<String>) -> R<String> {
    let mut a = vec!["template", "export", "--name", &name, "--description", &description];
    if let Some(f) = file.as_deref() {
        a.extend(["-o", f]);
    }
    actions::cpm_capture(&st.tc(), Path::new(&root), &a)
}

#[tauri::command]
async fn template_import(st: State<'_, AppState>, file: String, force: bool) -> R<String> {
    let mut a = vec!["template", "import", file.as_str()];
    if force {
        a.push("--force");
    }
    actions::cpm_capture(&st.tc(), &std::env::temp_dir(), &a)
}

/// Writes the user template `name` to `file` (a copy of its .cytpl).
#[tauri::command]
async fn template_export(st: State<'_, AppState>, name: String, file: String) -> R<String> {
    // `show` checks that the template exists and is valid before the file is copied
    actions::cpm_capture(&st.tc(), &std::env::temp_dir(), &["template", "show", &name])?;
    let src = actions::user_templates_dir().join(format!("{name}.cytpl"));
    std::fs::copy(&src, &file).map_err(|e| e.to_string())?;
    Ok(format!("exported {name} to {file}"))
}

#[tauri::command]
async fn template_remove(st: State<'_, AppState>, name: String) -> R<String> {
    actions::cpm_capture(&st.tc(), &std::env::temp_dir(), &["template", "remove", &name])
}

#[tauri::command]
async fn dialog_template_file(save: bool, default: Option<String>) -> R<Option<String>> {
    let d = rfd::FileDialog::new().add_filter("Coyote template", &["cytpl"]);
    Ok(if save {
        d.set_file_name(default.unwrap_or_else(|| "template.cytpl".into())).save_file().map(|p| s(&p))
    } else {
        d.pick_file().map(|p| s(&p))
    })
}

#[tauri::command]
async fn dialog_open_solution() -> R<Option<String>> {
    Ok(rfd::FileDialog::new().add_filter("Coyote solution", &["cysln"]).pick_file().and_then(|p| p.parent().map(s)))
}

#[tauri::command]
async fn project_save(root: String, patch: Value) -> R<project::ManifestInfo> {
    project::save_project(Path::new(&root), &patch)
}

#[tauri::command]
async fn project_create_file(dir: String, name: String, entry: String) -> R<Value> {
    let f = project::create_project_file(Path::new(&dir), &name, &entry)?;
    Ok(json!({"file": s(&f), "manifest": project::read_manifest(Path::new(&dir))}))
}

#[tauri::command]
async fn project_clean(root: String) -> R<Vec<String>> {
    Ok(project::clean_project(Path::new(&root)))
}

#[tauri::command]
async fn lib_pack(st: State<'_, AppState>, root: String, install: bool) -> R<Value> {
    Ok(actions::pack_library(&st.tc(), Path::new(&root), install))
}

#[tauri::command]
async fn lang_libs(st: State<'_, AppState>, project_root: Option<String>) -> R<Value> {
    Ok(actions::read_libs(&st.tc(), project_root.as_deref().map(Path::new)))
}

// ---------------------------------------------------------------- tools
#[tauri::command]
async fn tool_check(st: State<'_, AppState>, file: String, cwd: Option<String>) -> R<Vec<diag::Diagnostic>> {
    actions::check(&st.tc(), &file, cwd.as_deref().map(Path::new))
}

#[tauri::command]
async fn tool_check_text(st: State<'_, AppState>, file: String, text: String, cwd: Option<String>) -> R<Vec<diag::Diagnostic>> {
    actions::check_text(&st.tc(), &file, &text, cwd.as_deref().map(Path::new))
}

#[tauri::command]
async fn tool_format_text(st: State<'_, AppState>, text: String) -> R<String> {
    actions::format_text(&st.tc(), &text)
}

#[tauri::command]
async fn tool_format(st: State<'_, AppState>, file: String, cwd: Option<String>) -> R<String> {
    actions::format_file(&st.tc(), &file, cwd.as_deref().map(Path::new))
}

#[tauri::command]
async fn tool_show_ml(st: State<'_, AppState>, file: String, cwd: Option<String>) -> R<String> {
    actions::show_ml(&st.tc(), &file, cwd.as_deref().map(Path::new))
}

// ---------------------------------------------------------------- run
#[tauri::command]
async fn run_file(app: AppHandle, st: State<'_, AppState>, file: String, cwd: Option<String>) -> R<()> {
    actions::run_file(&st.tc(), &st.run, &file, cwd.map(PathBuf::from), emitter(&app))
}

#[tauri::command]
async fn run_workflow(app: AppHandle, st: State<'_, AppState>, root: String, name: String) -> R<()> {
    actions::run_workflow(&st.tc(), &st.run, Path::new(&root), &name, emitter(&app))
}

#[tauri::command]
async fn run_cpm(app: AppHandle, st: State<'_, AppState>, root: String, args: Vec<String>) -> R<()> {
    actions::run_cpm(&st.tc(), &st.run, Path::new(&root), &args, emitter(&app))
}

#[tauri::command]
async fn run_stdin(st: State<'_, AppState>, text: String) -> R<()> {
    st.run.write(&text);
    if let Some(d) = st.debug.lock().map_err(|e| e.to_string())?.as_ref() {
        d.send_input(text.trim_end_matches(['\r', '\n']));
    }
    Ok(())
}

#[tauri::command]
async fn run_close_stdin(st: State<'_, AppState>) -> R<()> {
    st.run.close_stdin();
    if let Some(d) = st.debug.lock().map_err(|e| e.to_string())?.as_ref() {
        d.end_input();
    }
    Ok(())
}

#[tauri::command]
async fn run_stop(st: State<'_, AppState>) -> R<()> {
    st.run.stop();
    if let Some(d) = st.debug.lock().map_err(|e| e.to_string())?.as_ref() {
        d.stop();
    }
    Ok(())
}

// ---------------------------------------------------------------- debug
#[derive(serde::Deserialize)]
struct Bp {
    file: String,
    line: i64,
}

#[tauri::command]
async fn debug_start(app: AppHandle, st: State<'_, AppState>, file: String, cwd: Option<String>, breakpoints: Vec<Bp>) -> R<Value> {
    if st.run.busy() || st.debug.lock().map_err(|e| e.to_string())?.is_some() {
        return Ok(json!({"ok": false, "error": "something is already running"}));
    }
    let bps: Vec<(String, i64)> = breakpoints.into_iter().map(|b| (b.file, b.line)).collect();
    let a2 = app.clone();
    let on_end: Box<dyn FnOnce() + Send> = Box::new(move || {
        if let Some(stt) = a2.try_state::<AppState>() {
            if let Ok(mut d) = stt.debug.lock() {
                *d = None;
            }
        }
    });
    match debug::start(&st.tc(), &file, cwd.map(PathBuf::from), &bps, emitter(&app), on_end) {
        Ok(d) => {
            *st.debug.lock().map_err(|e| e.to_string())? = Some(Arc::new(d));
            Ok(json!({"ok": true}))
        }
        Err(debug::StartError::Compile(t)) => Ok(json!({"ok": false, "error": t, "compile": true})),
        Err(debug::StartError::Other(t)) => Ok(json!({"ok": false, "error": t})),
    }
}

fn with_debug<T>(st: &AppState, f: impl FnOnce(&debug::Debug) -> T) -> R<T> {
    let d = st.debug.lock().map_err(|e| e.to_string())?.clone();
    d.map(|d| f(&d)).ok_or_else(|| "no debug session".to_string())
}

#[tauri::command]
async fn debug_break(st: State<'_, AppState>, file: String, line: i64, on: bool) -> R<()> {
    with_debug(&st, |d| { if on { d.set_breakpoint(&file, line) } else { d.clear_breakpoint(&file, line) }; })
}

#[tauri::command]
async fn debug_step(st: State<'_, AppState>, kind: String) -> R<()> {
    with_debug(&st, |d| match kind.as_str() {
        "continue" => d.resume(),
        "over" => d.step_over(),
        "into" => d.step_into(),
        "out" => d.step_out(),
        _ => {}
    })
}

#[tauri::command]
async fn debug_stack(st: State<'_, AppState>) -> R<Value> {
    with_debug(&st, |d| d.stack())
}

#[tauri::command]
async fn debug_vars(st: State<'_, AppState>, frame: i64) -> R<Value> {
    with_debug(&st, |d| d.variables(frame))
}

#[tauri::command]
async fn debug_globals(st: State<'_, AppState>) -> R<Value> {
    with_debug(&st, |d| d.globals())
}

// ---------------------------------------------------------------- terminal
#[tauri::command]
async fn term_open(app: AppHandle, st: State<'_, AppState>, cwd: String, cols: u16, rows: u16, shell: Option<String>) -> R<u32> {
    let id = st.next_term.fetch_add(1, Ordering::SeqCst);
    let t = term::open(id, Path::new(&cwd), cols, rows, shell.as_deref(), emitter(&app))?;
    st.terms.lock().map_err(|e| e.to_string())?.insert(id, t);
    Ok(id)
}

#[tauri::command]
async fn term_write(st: State<'_, AppState>, id: u32, data: String) -> R<()> {
    if let Some(t) = st.terms.lock().map_err(|e| e.to_string())?.get_mut(&id) {
        t.write(&data);
    }
    Ok(())
}

#[tauri::command]
async fn term_resize(st: State<'_, AppState>, id: u32, cols: u16, rows: u16) -> R<()> {
    if let Some(t) = st.terms.lock().map_err(|e| e.to_string())?.get(&id) {
        t.resize(cols, rows);
    }
    Ok(())
}

#[tauri::command]
async fn term_close(st: State<'_, AppState>, id: u32) -> R<()> {
    if let Some(mut t) = st.terms.lock().map_err(|e| e.to_string())?.remove(&id) {
        t.kill();
    }
    Ok(())
}

// ---------------------------------------------------------------- git
#[tauri::command]
async fn git_status(root: String) -> R<git::Status> {
    Ok(git::status(Path::new(&root)))
}

#[tauri::command]
async fn git_diff(root: String, path: String, staged: bool) -> R<String> {
    git::diff(Path::new(&root), &path, staged)
}

#[tauri::command]
async fn git_show_head(root: String, path: String) -> R<String> {
    git::show_head(Path::new(&root), &path)
}

#[tauri::command]
async fn git_stage(root: String, paths: Vec<String>) -> R<()> {
    git::stage(Path::new(&root), &paths)
}

#[tauri::command]
async fn git_unstage(root: String, paths: Vec<String>) -> R<()> {
    git::unstage(Path::new(&root), &paths)
}

#[tauri::command]
async fn git_discard(root: String, path: String, untracked: bool) -> R<()> {
    git::discard(Path::new(&root), &path, untracked)
}

#[tauri::command]
async fn git_commit(root: String, message: String) -> R<String> {
    git::commit(Path::new(&root), &message)
}

#[tauri::command]
async fn git_init(root: String) -> R<String> {
    git::init(Path::new(&root))
}

#[tauri::command]
async fn git_log(root: String, limit: Option<usize>) -> R<Vec<git::LogEntry>> {
    git::log(Path::new(&root), limit.unwrap_or(50))
}

#[tauri::command]
async fn git_branches(root: String) -> R<Vec<String>> {
    git::branches(Path::new(&root))
}

#[tauri::command]
async fn git_checkout(root: String, branch: String, create: bool) -> R<()> {
    git::checkout(Path::new(&root), &branch, create)
}

#[tauri::command]
async fn open_external(url: String) -> R<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only http(s) links can be opened".into());
    }
    let (prog, args): (&str, Vec<String>) = if cfg!(windows) { ("cmd", vec!["/c".into(), "start".into(), "".into(), url]) } else if cfg!(target_os = "macos") { ("open", vec![url]) } else { ("xdg-open", vec![url]) };
    std::process::Command::new(prog).args(args).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn path_arg() -> Option<String> {
    std::env::args().skip(1).filter(|a| !a.starts_with('-')).map(PathBuf::from).find(|p| p.exists()).and_then(|p| p.canonicalize().ok()).map(|p| s(&p))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_config_dir().unwrap_or_else(|_| std::env::temp_dir().join("coyote-studio"));
            let settings = settings::Settings::load(dir.join("settings.json"));
            let tc = toolchain::discover(&settings.get_str("toolchainDir"));
            app.manage(AppState {
                settings: Mutex::new(settings),
                tc: Mutex::new(tc),
                run: RunSlot::default(),
                debug: Mutex::new(None),
                terms: Mutex::new(HashMap::new()),
                next_term: AtomicU32::new(1),
                open_path: Mutex::new(path_arg()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info, set_setting, take_open_path, tool_versions, tool_doctor,
            dialog_open_folder, dialog_open_file, dialog_open_project, dialog_save_as,
            fs_list, fs_read, fs_write, fs_create, fs_mkdir, fs_rename, fs_delete, fs_reveal, fs_files, fs_search,
            project_open, project_root, project_new, project_delete, dialog_open_lib, lib_add_file, vision_packs, vision_pack_add, vision_components, solution_read, solution_cmd, run_solution, template_list, template_save, template_import, template_export, template_remove, dialog_template_file, dialog_open_solution, project_save, project_create_file, project_clean, lib_pack, lang_libs,
            tool_check, tool_check_text, tool_format_text, tool_format, tool_show_ml,
            run_file, run_workflow, run_cpm, run_stdin, run_close_stdin, run_stop,
            debug_start, debug_break, debug_step, debug_stack, debug_vars, debug_globals,
            term_open, term_write, term_resize, term_close,
            git_status, git_diff, git_show_head, git_stage, git_unstage, git_discard, git_commit, git_init, git_log, git_branches, git_checkout,
            open_external
        ])
        .run(tauri::generate_context!())
        .expect("error while running Coyote Studio");
}
