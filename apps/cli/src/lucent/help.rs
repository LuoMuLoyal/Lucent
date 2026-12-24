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
  completion  Generate shell completions (bash|zsh|fish|powershell|elvish)\n\
  update      Update lucent from GitHub Releases\n\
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

/// clap command tree matching the Lucent-owned subcommands; used for shell completions.
pub fn root_command() -> clap::Command {
    let auth = clap::Command::new("auth")
        .about("Authenticate with Lucent")
        .subcommand(crate::lucent::auth::command_login())
        .subcommand(crate::lucent::auth::command_logout())
        .subcommand(crate::lucent::auth::command_whoami())
        .subcommand(crate::lucent::auth::command_status())
        .subcommand(crate::lucent::auth::command_token())
        .subcommand(crate::lucent::auth::command_refresh());
    clap::Command::new("lucent")
        .about("Lucent terminal CLI — self-hosting installer and terminal client")
        .version(env!("CARGO_PKG_VERSION"))
        .subcommand(crate::lucent::init::command())
        .subcommand(crate::lucent::doctor::command())
        .subcommand(crate::lucent::auth::command_login())
        .subcommand(crate::lucent::auth::command_logout())
        .subcommand(crate::lucent::auth::command_whoami())
        .subcommand(auth)
        .subcommand(crate::lucent::today::command())
        .subcommand(crate::lucent::record::command())
        .subcommand(crate::lucent::search::command())
        .subcommand(crate::lucent::graph::command())
        .subcommand(crate::lucent::review::command())
        .subcommand(crate::lucent::setting::command())
        .subcommand(crate::lucent::runner::command())
        .subcommand(crate::lucent::agent::command())
        .subcommand(crate::lucent::tui::command())
        .subcommand(crate::lucent::completion::command())
        .subcommand(crate::lucent::update::command())
}
