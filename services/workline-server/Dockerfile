# syntax=docker/dockerfile:1

FROM rust:1-slim-bookworm AS builder

ARG CRATES_MIRROR=""
ENV CARGO_BUILD_JOBS=2 \
    CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse \
    CARGO_PROFILE_RELEASE_STRIP=symbols

RUN if [ -n "$CRATES_MIRROR" ]; then \
      mkdir -p /usr/local/cargo && \
      printf '[source.crates-io]\nreplace-with = "mirror"\n[source.mirror]\nregistry = "%s"\n' "$CRATES_MIRROR" > /usr/local/cargo/config.toml; \
    fi

WORKDIR /build

# Write an isolated Linux workspace manifest containing ONLY workline-types and
# workline-server so Cargo never resolves Windows/Tauri/GTK workspace members.
RUN cat <<'EOF' > /build/Cargo.toml
[workspace]
resolver = "2"
members = [
  "crates/workline-types",
  "services/workline-server",
]

[workspace.package]
version = "0.1.0"
authors = ["Leon Zeng"]
license = "MIT"
repository = "https://github.com/ZengLiangYi/KeelDesk"
edition = "2021"

[workspace.dependencies]
serde = { version = "1", features = ["derive"] }
serde_json = "1"
specta = { version = "=2.0.0-rc.25", features = ["derive"] }
schemars = "1.0"
axum = "0.8"
http = "1"
tokio = { version = "1", features = ["rt-multi-thread", "macros", "net", "process", "sync", "time", "io-util", "signal"] }
chrono = { version = "0.4", features = ["serde"] }
uuid = { version = "1", features = ["v4", "serde"] }
EOF

COPY Cargo.lock /build/Cargo.lock
COPY crates/workline-types /build/crates/workline-types
COPY services/workline-server /build/services/workline-server

RUN cargo build --release -p workline-server --bin workline-server

FROM debian:bookworm-slim AS runtime

ARG DEBIAN_MIRROR=""
RUN if [ -n "$DEBIAN_MIRROR" ] && [ -f /etc/apt/sources.list.d/debian.sources ]; then \
      sed -i "s|http://deb.debian.org|$DEBIAN_MIRROR|g" /etc/apt/sources.list.d/debian.sources; \
    fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /build/target/release/workline-server /usr/local/bin/workline-server

# Default static bundle comes from `apps/workline-workbench/dist` (override with
# `--build-arg STATIC_DIST_DIR=services/workline-server/static` for API-only builds).
ARG STATIC_DIST_DIR=apps/workline-workbench/dist
COPY ${STATIC_DIST_DIR} /app/static

ENV WORKLINE_BIND_ADDR=0.0.0.0:8310 \
    WORKLINE_STATIC_DIR=/app/static \
    PG_MAX_CONNECTIONS=10

EXPOSE 8310

CMD ["workline-server"]
