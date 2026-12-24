pub fn print_root_help() {
    println!(
        "Lucent CLI {version}\n\
\n\
Usage: lucent <COMMAND> [OPTIONS]\n\
\n\
Lucent commands:\n\
  init        Generate a self-hosting .env (--preset, --web)\n\
  doctor      Check .env, secrets and server connectivity\n\
  config      Inspect or update profiles and server URLs\n\
  api         Make an authenticated REST API request (-X, -f, --input)\n\
  login       Sign in with email and password or --with-token\n\
  logout      Remove local credentials (--all for every profile)\n\
  whoami      Show the signed-in account\n\
  auth        Authentication subcommands (login/logout/whoami/status/token/refresh)\n\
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
Global options (before the command; --output, --jq, --template, --verbose also after):\n\
  --profile <NAME>   Config profile (default: LUCENT_PROFILE or config current_profile)\n\
  --server <URL>     Lucent server URL (overrides LUCENT_SERVER)\n\
  --config <PATH>    Path to config.toml (overrides LUCENT_CONFIG_DIR)\n\
  -o, --output <FMT> Output format: table (default), json, or yaml\n\
  --json             Shorthand for --output json\n\
  -q, --jq <EXPR>    Filter JSON output (paths, [], [N] and | pipes)\n\
  -t, --template <T> Render output with {{ .path }} / {{range .items}}...{{end}}\n\
  --verbose          Print resolved profile/server/auth source to stderr\n\
  --yes, -y          Assume yes for prompts (init)\n\
  --no-input         Never prompt (login requires explicit credentials)\n\
\n\
Run `lucent help <COMMAND>` or `lucent <COMMAND> --help` for details.\n\
Embedded harness commands such as model, sessions, web, mcp and plugins\n\
remain available; inspect them with `lucent <command> --help`.",
        version = env!("CARGO_PKG_VERSION")
    );
}

pub fn print_version() {
    println!("lucent {}", env!("CARGO_PKG_VERSION"));
}

/// Render clap help for a Lucent subcommand path; returns false when unknown.
pub fn print_subcommand_help(path: &[&str]) -> bool {
    let mut command = root_command();
    let Some((first, rest)) = path.split_first() else {
        print_root_help();
        return true;
    };
    let Some(sub) = command.find_subcommand_mut(first) else {
        return false;
    };
    let mut target = sub;
    for part in rest {
        let Some(next) = target.find_subcommand_mut(part) else {
            return false;
        };
        target = next;
    }
    let help = target.render_help();
    print!("{help}");
    true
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
        .subcommand(crate::lucent::config::command())
        .subcommand(crate::lucent::api_cmd::command())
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
