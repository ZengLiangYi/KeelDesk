use std::process::ExitCode;

use tokio::net::TcpListener;
use workline_server::{build_app_router, PgWorklineStore, ServerEnvConfig};

#[tokio::main]
async fn main() -> ExitCode {
    let cfg = match ServerEnvConfig::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("[workline-server] configuration error: {err}");
            return ExitCode::from(1);
        }
    };

    let store = match PgWorklineStore::connect(&cfg.database_url, cfg.pg_max_connections).await {
        Ok(store) => store,
        Err(err) => {
            eprintln!("[workline-server] failed to connect or migrate PostgreSQL: {err}");
            return ExitCode::from(1);
        }
    };

    let static_enabled = cfg.static_dir.is_dir() && cfg.static_dir.join("index.html").is_file();
    let app = build_app_router(store, cfg.api_token, Some(cfg.static_dir.clone()));

    let listener = match TcpListener::bind(cfg.bind_addr).await {
        Ok(listener) => listener,
        Err(err) => {
            eprintln!(
                "[workline-server] failed to bind TCP listener on {}: {err}",
                cfg.bind_addr
            );
            return ExitCode::from(1);
        }
    };

    let bound_addr = listener.local_addr().unwrap_or(cfg.bind_addr);
    eprintln!(
        "[workline-server] listening on http://{bound_addr} (static_dir={} active={static_enabled})",
        cfg.static_dir.display()
    );

    if let Err(err) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        eprintln!("[workline-server] server error: {err}");
        return ExitCode::from(1);
    }

    ExitCode::SUCCESS
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    eprintln!("[workline-server] received shutdown signal, draining connections...");
}
