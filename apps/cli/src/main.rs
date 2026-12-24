#[allow(dead_code)]
mod api;
mod lucent;

fn main() -> std::process::ExitCode {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    let first = args.get(1).and_then(|arg| arg.to_str());
    if matches!(first, Some("--help" | "-h")) || (first == Some("help") && args.len() == 2) {
        lucent::help::print_root_help();
        return std::process::ExitCode::SUCCESS;
    }
    if matches!(first, Some("--version" | "-V" | "version")) {
        lucent::help::print_version();
        return std::process::ExitCode::SUCCESS;
    }
    if matches!(first, Some("init" | "--init")) {
        return lucent::init::run(&args[2..]);
    }
    if matches!(first, Some("completion" | "completions")) {
        return lucent::completion::run(&args[2..]);
    }
    if first == Some("update") {
        return lucent::update::run(&args[2..]);
    }
    if first == Some("doctor") {
        return lucent::doctor::run(&args[2..]);
    }
    if first == Some("login") {
        return lucent::auth::run_login(&args[2..]);
    }
    if first == Some("logout") {
        return lucent::auth::run_logout(&args[2..]);
    }
    if first == Some("whoami") {
        return lucent::auth::run_whoami(&args[2..]);
    }
    if first == Some("auth") {
        match args.get(2).and_then(|arg| arg.to_str()) {
            Some("login") => return lucent::auth::run_login(&args[3..]),
            Some("logout") => return lucent::auth::run_logout(&args[3..]),
            Some("whoami") => return lucent::auth::run_whoami(&args[3..]),
            Some("status") => return lucent::auth::run_auth_status(&args[3..]),
            Some("token") => return lucent::auth::run_auth_token(&args[3..]),
            Some("refresh") => return lucent::auth::run_auth_refresh(&args[3..]),
            _ => {}
        }
    }
    if first == Some("today") {
        return lucent::today::run(&args[2..]);
    }
    if first == Some("record") {
        return lucent::record::run(&args[2..]);
    }
    if first == Some("search") {
        return lucent::search::run(&args[2..]);
    }
    if first == Some("graph") {
        return lucent::graph::run(&args[2..]);
    }
    if first == Some("review") {
        return lucent::review::run(&args[2..]);
    }
    if first == Some("setting") {
        return lucent::setting::run(&args[2..]);
    }
    if first == Some("runner") {
        return lucent::runner::run(&args[2..]);
    }
    if first == Some("agent") {
        return lucent::agent::run(&args[2..]);
    }
    if first == Some("tui") {
        return lucent::tui::run(&args[2..]);
    }
    codewhale_cli::run_cli()
}
