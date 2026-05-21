use regex::Regex;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio::io::{AsyncBufReadExt, BufReader};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LogEntry {
    pub timestamp: String,
    pub method: String,
    pub status: u16,
    pub path: String,
    pub message: String,
    pub log_type: String, // NGINX, APACHE, JSON, UNKNOWN
}

#[derive(Debug, Deserialize)]
pub enum LogFormat {
    NginxCombined,
    ApacheCommon,
    Json,
    AutoDetect,
}

pub async fn process_log_file(
    app: AppHandle,
    file_path: String,
    format: LogFormat,
) -> Result<(), String> {
    let file = File::open(&file_path)
        .await
        .map_err(|e| e.to_string())?;

    let reader = BufReader::new(file);
    let mut lines = reader.lines();

    // Setup Regex profiles
    // Nginx Combined: 127.0.0.1 - - [10/Oct/2000:13:55:36 -0700] "GET /apache_pb.gif HTTP/1.0" 200 2326 "http://www.example.com/start.html" "Mozilla/4.08 [en] (Win98; I ;Nav)"
    let nginx_regex = Regex::new(
        r#"^(?P<ip>\S+) \S+ \S+ \[(?P<timestamp>[^\]]+)\] "(?P<method>\S+) (?P<path>\S+) \S+" (?P<status>\d{3}) (?P<bytes>\d+) "[^"]*" "(?P<agent>[^"]*)""#
    ).unwrap();

    // Apache Common: 127.0.0.1 - frank [10/Oct/2000:13:55:36 -0700] "GET /apache_pb.gif HTTP/1.0" 200 2326
    let apache_regex = Regex::new(
        r#"^(?P<ip>\S+) \S+ \S+ \[(?P<timestamp>[^\]]+)\] "(?P<method>\S+) (?P<path>\S+) \S+" (?P<status>\d{3})"#
    ).unwrap();

    let mut batch = Vec::with_capacity(1000);
    let mut count = 0;

    while let Some(line) = lines.next_line().await.map_err(|e| e.to_string())? {
        let entry = match format {
            LogFormat::NginxCombined => parse_nginx(&line, &nginx_regex),
            LogFormat::ApacheCommon => parse_apache(&line, &apache_regex),
            LogFormat::Json => parse_json(&line),
            LogFormat::AutoDetect => {
                // Try JSON first, then Nginx, then Apache
                if let Some(e) = parse_json_opt(&line) {
                    e
                } else if let Some(e) = parse_nginx_opt(&line, &nginx_regex) {
                    e
                } else if let Some(e) = parse_apache_opt(&line, &apache_regex) {
                    e
                } else {
                    create_unknown_entry(&line)
                }
            }
        };

        batch.push(entry);
        count += 1;

        if batch.len() >= 1000 {
            // Emit batch
            app.emit("log-batch", &batch).map_err(|e| e.to_string())?;
            batch.clear();

            // Backpressure / Throttling to prevent memory buildup on UI
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    // Emit remaining
    if !batch.is_empty() {
        app.emit("log-batch", &batch).map_err(|e| e.to_string())?;
    }

    app.emit("log-finished", count).map_err(|e| e.to_string())?;

    Ok(())
}

fn parse_nginx(line: &str, regex: &Regex) -> LogEntry {
    parse_nginx_opt(line, regex).unwrap_or_else(|| create_unknown_entry(line))
}

fn parse_nginx_opt(line: &str, regex: &Regex) -> Option<LogEntry> {
    regex.captures(line).map(|caps| LogEntry {
        timestamp: caps.name("timestamp").map(|m| m.as_str().to_string()).unwrap_or_default(),
        method: caps.name("method").map(|m| m.as_str().to_string()).unwrap_or_default(),
        status: caps.name("status").and_then(|m| m.as_str().parse().ok()).unwrap_or(0),
        path: caps.name("path").map(|m| m.as_str().to_string()).unwrap_or_default(),
        message: line.to_string(),
        log_type: "NGINX".to_string(),
    })
}

fn parse_apache(line: &str, regex: &Regex) -> LogEntry {
    parse_apache_opt(line, regex).unwrap_or_else(|| create_unknown_entry(line))
}

fn parse_apache_opt(line: &str, regex: &Regex) -> Option<LogEntry> {
    regex.captures(line).map(|caps| LogEntry {
        timestamp: caps.name("timestamp").map(|m| m.as_str().to_string()).unwrap_or_default(),
        method: caps.name("method").map(|m| m.as_str().to_string()).unwrap_or_default(),
        status: caps.name("status").and_then(|m| m.as_str().parse().ok()).unwrap_or(0),
        path: caps.name("path").map(|m| m.as_str().to_string()).unwrap_or_default(),
        message: line.to_string(),
        log_type: "APACHE".to_string(),
    })
}

fn parse_json(line: &str) -> LogEntry {
    parse_json_opt(line).unwrap_or_else(|| create_unknown_entry(line))
}

fn parse_json_opt(line: &str) -> Option<LogEntry> {
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(line) {
        Some(LogEntry {
            timestamp: val.get("timestamp").or_else(|| val.get("time")).and_then(|v| v.as_str()).unwrap_or("").to_string(),
            method: val.get("method").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            status: val.get("status").and_then(|v| v.as_u64()).map(|v| v as u16).unwrap_or(0),
            path: val.get("path").or_else(|| val.get("url")).and_then(|v| v.as_str()).unwrap_or("").to_string(),
            message: line.to_string(),
            log_type: "JSON".to_string(),
        })
    } else {
        None
    }
}

fn create_unknown_entry(line: &str) -> LogEntry {
    LogEntry {
        timestamp: "".to_string(),
        method: "".to_string(),
        status: 0,
        path: "".to_string(),
        message: line.to_string(),
        log_type: "UNKNOWN".to_string(),
    }
}
