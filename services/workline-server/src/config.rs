use std::{net::SocketAddr, path::PathBuf};

pub const DEFAULT_BIND_ADDR: &str = "127.0.0.1:8310";
pub const DEFAULT_STATIC_DIR: &str = "./static";
pub const DEFAULT_PG_MAX_CONNECTIONS: u32 = 10;
pub const MIN_API_TOKEN_LEN: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerEnvConfig {
    pub database_url: String,
    pub api_token: String,
    pub bind_addr: SocketAddr,
    pub static_dir: PathBuf,
    pub pg_max_connections: u32,
}

impl ServerEnvConfig {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    pub fn from_lookup<F>(mut get_var: F) -> Result<Self, String>
    where
        F: FnMut(&str) -> Option<String>,
    {
        let database_url = get_var("DATABASE_URL")
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .ok_or_else(|| "DATABASE_URL is required and must not be empty".to_string())?;

        let api_token = get_var("WORKLINE_API_TOKEN")
            .map(|v| v.trim().to_string())
            .unwrap_or_default();
        if api_token.chars().count() < MIN_API_TOKEN_LEN {
            return Err(format!(
                "WORKLINE_API_TOKEN is required and must be at least {MIN_API_TOKEN_LEN} characters long"
            ));
        }

        let bind_raw = get_var("WORKLINE_BIND_ADDR")
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| DEFAULT_BIND_ADDR.to_string());
        let bind_addr: SocketAddr = bind_raw.parse().map_err(|err| {
            format!("Invalid WORKLINE_BIND_ADDR '{bind_raw}': {err}")
        })?;

        let static_dir_raw = get_var("WORKLINE_STATIC_DIR")
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| DEFAULT_STATIC_DIR.to_string());
        let static_dir = PathBuf::from(static_dir_raw);

        let pg_max_connections = match get_var("PG_MAX_CONNECTIONS")
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
        {
            Some(raw) => {
                let parsed: u32 = raw.parse().map_err(|err| {
                    format!("Invalid PG_MAX_CONNECTIONS '{raw}': {err}")
                })?;
                if parsed == 0 {
                    return Err("PG_MAX_CONNECTIONS must be >= 1".to_string());
                }
                parsed
            }
            None => DEFAULT_PG_MAX_CONNECTIONS,
        };

        Ok(Self {
            database_url,
            api_token,
            bind_addr,
            static_dir,
            pg_max_connections,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    #[test]
    fn env_config_validates_token_length_and_applies_defaults() {
        let mut vars = HashMap::from([
            (
                "DATABASE_URL",
                "postgres://workline:pw@127.0.0.1:5432/workline",
            ),
            ("WORKLINE_API_TOKEN", "short_token"),
        ]);
        let err = ServerEnvConfig::from_lookup(|k| vars.get(k).map(|v| (*v).to_string()))
            .expect_err("short token must be rejected");
        assert!(err.contains("WORKLINE_API_TOKEN"));

        vars.insert("WORKLINE_API_TOKEN", "valid_token_with_16_plus_chars");
        let cfg = ServerEnvConfig::from_lookup(|k| vars.get(k).map(|v| (*v).to_string()))
            .expect("valid config should parse");
        assert_eq!(cfg.bind_addr, "127.0.0.1:8310".parse().unwrap());
        assert_eq!(cfg.static_dir, PathBuf::from("./static"));
        assert_eq!(cfg.pg_max_connections, 10);
    }
}
