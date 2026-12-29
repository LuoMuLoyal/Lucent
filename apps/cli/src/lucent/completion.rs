use clap::Parser;
use std::ffi::OsString;
use std::io::Write;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(
    name = "lucent completion",
    visible_alias = "completions",
    about = "Generate shell completions for lucent"
)]
struct CompletionArgs {
    /// Target shell
    #[arg(value_enum)]
    shell: clap_complete::Shell,
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <CompletionArgs as CommandFactory>::command().name("completion")
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = CompletionArgs::parse_from(
        std::iter::once(OsString::from("lucent completion")).chain(args.iter().cloned()),
    );
    let mut command = crate::lucent::help::root_command();
    let mut out = std::io::stdout();
    clap_complete::generate(parsed.shell, &mut command, "lucent", &mut out);
    let _ = out.flush();
    ExitCode::SUCCESS
}
