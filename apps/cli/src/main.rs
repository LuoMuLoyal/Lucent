use clap::{CommandFactory, Parser, Subcommand};

/// Lucent 终端入口：自托管安装器与终端客户端。
#[derive(Debug, Parser)]
#[command(name = "lucent", version, about = "Lucent CLI")]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// 打印版本信息。
    Version,
}

fn main() {
    let cli = Cli::parse();
    match cli.command {
        Some(Command::Version) => println!("lucent {}", env!("CARGO_PKG_VERSION")),
        None => {
            let mut cmd = Cli::command();
            let _ = cmd.print_help();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_definition_is_valid() {
        Cli::command().debug_assert();
    }
}
