use clap::Parser;
use cli_core::capabilities::Capabilities;
use cli_core::init::{prepare_init, write_env};
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(name = "lucent init", about = "生成 Lucent 自托管 .env 配置")]
struct InitArgs {
    /// 预设：lite / standard / full
    #[arg(long, value_name = "ID")]
    preset: Option<String>,

    /// 非交互：未指定 --preset 时使用 lite，且跳过确认
    #[arg(long)]
    yes: bool,

    /// 输出文件路径
    #[arg(long, value_name = "PATH", default_value = ".env")]
    output: PathBuf,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = InitArgs::parse_from(
        std::iter::once(OsString::from("lucent init")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent init: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: InitArgs) -> Result<(), String> {
    let caps = Capabilities::load().map_err(|e| format!("读取 capabilities.json 失败: {e}"))?;

    let preset_id = match args.preset {
        Some(id) => id,
        None if args.yes => "lite".to_string(),
        None => prompt_preset(&caps)?,
    };

    let existing = std::fs::read_to_string(&args.output).ok();
    let output = prepare_init(&caps, &preset_id, existing.as_deref()).map_err(|e| e.to_string())?;

    if !args.yes {
        let confirmed = inquire::Confirm::new(&format!(
            "将 {} 写入 {}（COMPOSE_PROFILES={}）？",
            output.preset_id,
            args.output.display(),
            if output.compose_profiles.is_empty() {
                "<empty>".to_string()
            } else {
                output.compose_profiles.join(",")
            }
        ))
        .with_default(true)
        .prompt()
        .map_err(|e| format!("交互确认失败: {e}"))?;
        if !confirmed {
            println!("已取消。");
            return Ok(());
        }
    }

    write_env(&args.output, &output).map_err(|e| e.to_string())?;
    if output.changed {
        println!(
            "已写入 {}（preset={}, COMPOSE_PROFILES={}）",
            args.output.display(),
            output.preset_id,
            if output.compose_profiles.is_empty() {
                "<empty>".to_string()
            } else {
                output.compose_profiles.join(",")
            }
        );
    } else {
        println!("{} 已是最新，无需改动。", args.output.display());
    }
    Ok(())
}

fn prompt_preset(caps: &Capabilities) -> Result<String, String> {
    let labels: Vec<String> = caps
        .presets
        .iter()
        .map(|p| format!("{} — {}", p.id, p.label))
        .collect();
    let choice = inquire::Select::new("选择自托管预设", labels)
        .prompt()
        .map_err(|e| format!("选择预设失败: {e}"))?;
    Ok(choice
        .split_once(" — ")
        .map(|(id, _)| id.to_string())
        .unwrap_or(choice))
}
