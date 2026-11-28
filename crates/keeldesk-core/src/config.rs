use std::{
    net::{Ipv4Addr, SocketAddr},
    time::Duration,
};

pub const DEFAULT_KEEL_MCP_PORT: u16 = 19527;
pub const DEFAULT_KEEL_MCP_PATH: &str = "/mcp";
pub const DEFAULT_APPROVAL_TIMEOUT_SECS: u64 = 60;
pub const KEEL_MCP_PORT_ENV: &str = "KEELDESK_MCP_PORT";
pub const DEFAULT_KEEL_MCP_INSTRUCTIONS: &str =
    "KeelDesk Windows 11 local desktop MCP spine. Use `keel_ping` to verify connectivity.";

#[derive(Debug, Clone)]
pub struct KeelConfig {
    pub bind_ip: Ipv4Addr,
    pub port: u16,
    pub mcp_path: String,
    pub server_name: String,
    pub server_version: String,
    pub instructions: String,
    pub include_builtin_ping: bool,
    pub allowed_hosts: Vec<String>,
    pub allowed_origins: Vec<String>,
    pub approval_timeout: Duration,
}

impl Default for KeelConfig {
    fn default() -> Self {
        let port = std::env::var(KEEL_MCP_PORT_ENV)
            .ok()
            .and_then(|val| val.trim().parse::<u16>().ok())
            .filter(|&p| p > 0)
            .unwrap_or(DEFAULT_KEEL_MCP_PORT);

        Self {
            bind_ip: Ipv4Addr::LOCALHOST,
            port,
            mcp_path: DEFAULT_KEEL_MCP_PATH.to_string(),
            server_name: "keeldesk".to_string(),
            server_version: env!("CARGO_PKG_VERSION").to_string(),
            instructions: DEFAULT_KEEL_MCP_INSTRUCTIONS.to_string(),
            include_builtin_ping: true,
            allowed_hosts: vec![
                "localhost".to_string(),
                "127.0.0.1".to_string(),
                "::1".to_string(),
            ],
            allowed_origins: vec![
                "http://localhost:*".to_string(),
                "http://127.0.0.1:*".to_string(),
                "http://[::1]:*".to_string(),
                "https://localhost:*".to_string(),
                "https://127.0.0.1:*".to_string(),
                "tauri://localhost".to_string(),
                "http://tauri.localhost".to_string(),
                "https://tauri.localhost".to_string(),
            ],
            approval_timeout: Duration::from_secs(DEFAULT_APPROVAL_TIMEOUT_SECS),
        }
    }
}

impl KeelConfig {
    pub fn ephemeral_for_test() -> Self {
        Self {
            port: 0,
            ..Self::default()
        }
    }

    pub fn with_port(mut self, port: u16) -> Self {
        self.port = port;
        self
    }

    pub fn with_mcp_path(mut self, path: impl Into<String>) -> Self {
        let raw = path.into();
        let trimmed = raw.trim();
        self.mcp_path = if trimmed.is_empty() {
            DEFAULT_KEEL_MCP_PATH.to_string()
        } else if trimmed.starts_with('/') {
            trimmed.to_string()
        } else {
            format!("/{trimmed}")
        };
        self
    }

    pub fn with_server_name(mut self, name: impl Into<String>) -> Self {
        let raw = name.into();
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            self.server_name = trimmed.to_string();
        }
        self
    }

    pub fn with_instructions(mut self, instructions: impl Into<String>) -> Self {
        self.instructions = instructions.into();
        self
    }

    pub fn with_builtin_ping(mut self, enabled: bool) -> Self {
        self.include_builtin_ping = enabled;
        self
    }

    pub fn with_approval_timeout(mut self, timeout: Duration) -> Self {
        self.approval_timeout = timeout;
        self
    }

    pub fn socket_addr(&self) -> SocketAddr {
        SocketAddr::from((self.bind_ip, self.port))
    }

    pub fn format_endpoint(&self, bound_port: u16) -> String {
        let normalized_path = if self.mcp_path.starts_with('/') {
            self.mcp_path.as_str()
        } else {
            DEFAULT_KEEL_MCP_PATH
        };
        format!("http://{}:{}{}", self.bind_ip, bound_port, normalized_path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builder_methods_configure_port_path_server_name_and_instructions() {
        let default_cfg = KeelConfig::default();
        assert_eq!(default_cfg.instructions, DEFAULT_KEEL_MCP_INSTRUCTIONS);
        assert_eq!(default_cfg.mcp_path, DEFAULT_KEEL_MCP_PATH);
        assert_eq!(default_cfg.server_name, "keeldesk");

        let custom = KeelConfig::default()
            .with_port(24567)
            .with_mcp_path("custom/mcp")
            .with_server_name("workline-mcp")
            .with_instructions("Custom Workline MCP instructions.")
            .with_approval_timeout(Duration::from_secs(15));

        assert_eq!(custom.port, 24567);
        assert_eq!(custom.mcp_path, "/custom/mcp");
        assert_eq!(custom.server_name, "workline-mcp");
        assert_eq!(custom.instructions, "Custom Workline MCP instructions.");
        assert_eq!(custom.approval_timeout, Duration::from_secs(15));
        assert_eq!(
            custom.format_endpoint(24567),
            "http://127.0.0.1:24567/custom/mcp"
        );
    }

    #[test]
    fn builder_normalizes_empty_mcp_path_and_preserves_non_empty_server_name() {
        let cfg = KeelConfig::default()
            .with_mcp_path("   ")
            .with_server_name("   ");

        assert_eq!(cfg.mcp_path, DEFAULT_KEEL_MCP_PATH);
        assert_eq!(cfg.server_name, "keeldesk");
    }
}
