#[allow(dead_code)]
mod api;
mod lucent;

fn main() -> std::process::ExitCode {
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    let first = args.get(1).and_then(|arg| arg.to_str());
    if matches!(first, Some("init" | "--init")) {
        return lucent::init::run(&args[2..]);
    }
    if first == Some("doctor") {
        return lucent::doctor::run(&args[2..]);
    }
    codewhale_cli::run_cli()
}
