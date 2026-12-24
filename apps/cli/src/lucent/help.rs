pub fn print_root_help() {
    println!(
        "Lucent CLI {version}\n\
\n\
Usage: lucent <COMMAND> [OPTIONS]\n\
\n\
Lucent commands:\n\
  init        Generate a self-hosting .env (--preset, --web)\n\
  doctor      Check .env, secrets and server connectivity\n\
  login       Sign in with email and password\n\
  logout      Remove local credentials\n\
  whoami      Show the signed-in account\n\
  auth status Show local authentication status\n\
  setting     Show or update user settings (--tui)\n\
  tui         Open the settings TUI\n\
  agent       Chat with the assistant (-p for one-shot)\n\
  today       Show today's briefing and suggestions\n\
  record      Manage daily health records\n\
  search      Search medicines and knowledge\n\
  graph       Query a medicine knowledge graph (--tui)\n\
  review      Show health event reviews\n\
  runner      Manage runner devices\n\
  version     Print version information\n\
\n\
Lucent options:\n\
  --profile <NAME>  Config profile (default: default)\n\
  --server <URL>    Lucent server URL\n\
  --json            Machine-readable output where supported\n\
\n\
Run `lucent <COMMAND> --help` for command details.\n\
Embedded harness commands such as completion, config, model, sessions, web, mcp and plugins\n\
remain available; inspect them with `lucent <command> --help`.",
        version = env!("CARGO_PKG_VERSION")
    );
}

pub fn print_version() {
    println!("lucent {}", env!("CARGO_PKG_VERSION"));
}
