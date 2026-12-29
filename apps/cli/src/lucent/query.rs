//! Minimal jq-style selector and Go-like template renderer for `--jq` / `--template`.
//!
//! Supports `.`, `.key`, `.[]`, `.[N]`, `.["key"]`, chained selectors and `|` pipes;
//! templates support `{{ .path }}` and a single-level `{{range .items}}...{{end}}`.

use serde_json::Value;

fn split_top_level(text: &str, separator: char) -> Result<Vec<String>, String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut depth = 0usize;
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for ch in text.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }
        if ch == '\\' && quote.is_some() {
            current.push(ch);
            escaped = true;
            continue;
        }
        if let Some(active) = quote {
            current.push(ch);
            if ch == active {
                quote = None;
            }
            continue;
        }
        match ch {
            '"' | '\'' => {
                quote = Some(ch);
                current.push(ch);
            }
            '[' | '(' => {
                depth += 1;
                current.push(ch);
            }
            ']' | ')' => {
                depth = depth.saturating_sub(1);
                current.push(ch);
            }
            _ if ch == separator && depth == 0 => {
                parts.push(std::mem::take(&mut current));
            }
            _ => current.push(ch),
        }
    }
    if quote.is_some() {
        return Err("unterminated string in expression".into());
    }
    if depth != 0 {
        return Err("unbalanced brackets in expression".into());
    }
    parts.push(current);
    Ok(parts)
}

#[derive(Debug)]
enum Selector {
    Key(String),
    Index(usize),
    Iterate,
}

fn parse_stage(stage: &str) -> Result<Vec<Selector>, String> {
    let chars: Vec<char> = stage.chars().collect();
    let mut index = 0usize;
    let mut selectors = Vec::new();
    while index < chars.len() {
        match chars[index] {
            '.' => {
                index += 1;
                if index >= chars.len() {
                    break;
                }
                if chars[index] == '[' {
                    continue;
                }
                let start = index;
                while index < chars.len() && chars[index] != '.' && chars[index] != '[' {
                    index += 1;
                }
                let key: String = chars[start..index].iter().collect();
                if key.is_empty() {
                    return Err(format!("empty key in jq expression `{stage}`"));
                }
                selectors.push(Selector::Key(key));
            }
            '[' => {
                index += 1;
                if index < chars.len() && chars[index] == ']' {
                    selectors.push(Selector::Iterate);
                    index += 1;
                    continue;
                }
                let quote = match chars.get(index) {
                    Some('"') | Some('\'') => Some(chars[index]),
                    _ => None,
                };
                if let Some(quote) = quote {
                    index += 1;
                    let mut key = String::new();
                    let mut escaped = false;
                    let mut closed = false;
                    while index < chars.len() {
                        let ch = chars[index];
                        index += 1;
                        if escaped {
                            key.push(ch);
                            escaped = false;
                            continue;
                        }
                        if ch == '\\' {
                            escaped = true;
                            continue;
                        }
                        if ch == quote {
                            closed = true;
                            break;
                        }
                        key.push(ch);
                    }
                    if !closed || chars.get(index) != Some(&']') {
                        return Err(format!("unterminated key selector in `{stage}`"));
                    }
                    index += 1;
                    selectors.push(Selector::Key(key));
                } else {
                    let start = index;
                    while index < chars.len() && chars[index].is_ascii_digit() {
                        index += 1;
                    }
                    if start == index || chars.get(index) != Some(&']') {
                        return Err(format!(
                            "unsupported jq selector in `{stage}` (supported: .key, .items[], .[0], [\"key\"])"
                        ));
                    }
                    let number: String = chars[start..index].iter().collect();
                    let parsed = number
                        .parse::<usize>()
                        .map_err(|e| format!("invalid array index `{number}`: {e}"))?;
                    index += 1;
                    selectors.push(Selector::Index(parsed));
                }
            }
            other => {
                return Err(format!(
                    "unsupported jq expression `{stage}` starting at `{other}` (supported: ., .key, .items[], .[0], [\"key\"], |)"
                ));
            }
        }
    }
    Ok(selectors)
}

fn apply_selectors(values: Vec<Value>, selectors: &[Selector]) -> Result<Vec<Value>, String> {
    let mut current = values;
    for selector in selectors {
        let mut next = Vec::new();
        for value in current {
            match selector {
                Selector::Key(key) => match value {
                    Value::Object(map) => next.push(map.get(key).cloned().unwrap_or(Value::Null)),
                    _ => next.push(Value::Null),
                },
                Selector::Index(position) => match value {
                    Value::Array(items) => {
                        next.push(items.get(*position).cloned().unwrap_or(Value::Null))
                    }
                    _ => next.push(Value::Null),
                },
                Selector::Iterate => match value {
                    Value::Array(items) => next.extend(items),
                    Value::Object(map) => next.extend(map.into_values()),
                    Value::Null => {}
                    _ => return Err("cannot iterate over a non-array value".into()),
                },
            }
        }
        current = next;
    }
    Ok(current)
}

/// Apply a jq-like pipeline to `value`.
pub fn apply_jq(value: &Value, expression: &str) -> Result<Vec<Value>, String> {
    let stages = split_top_level(expression.trim(), '|')?;
    let mut current = vec![value.clone()];
    for stage in stages {
        let stage = stage.trim();
        if stage.is_empty() || stage == "." {
            continue;
        }
        let selectors = parse_stage(stage)?;
        current = apply_selectors(current, &selectors)?;
    }
    Ok(current)
}

fn format_scalar(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(value) => value.to_string(),
        Value::Number(value) => value.to_string(),
        Value::String(value) => value.clone(),
        other => serde_json::to_string(other).unwrap_or_else(|_| "null".into()),
    }
}

/// Render jq results one per line; strings are printed unquoted.
pub fn format_jq_values(values: &[Value]) -> String {
    let mut out = String::new();
    for value in values {
        out.push_str(&format_scalar(value));
        out.push('\n');
    }
    out
}

fn render_template(template: &str, context: &Value) -> Result<String, String> {
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else {
            return Err("unterminated `{{` in template".into());
        };
        let tag = after[..end].trim();
        rest = &after[end + 2..];
        if let Some(range_expr) = tag.strip_prefix("range ") {
            let Some(range_end) = rest.find("{{end}}") else {
                return Err("template `range` without matching `{{end}}`".into());
            };
            let body = &rest[..range_end];
            rest = &rest[range_end + "{{end}}".len()..];
            let items = apply_jq(context, range_expr.trim())?;
            let items = match items.first() {
                Some(Value::Array(items)) => items.clone(),
                _ => items,
            };
            for item in items {
                out.push_str(&render_template(body, &item)?);
            }
        } else if tag == "end" {
            return Err("unexpected `{{end}}` in template".into());
        } else {
            let values = apply_jq(context, tag)?;
            let first = values.first().cloned().unwrap_or(Value::Null);
            out.push_str(&format_scalar(&first));
        }
    }
    out.push_str(rest);
    Ok(out)
}

/// Render a simple Go-template-like string for `--template`.
pub fn apply_template(value: &Value, template: &str) -> Result<String, String> {
    render_template(template, value)
}
