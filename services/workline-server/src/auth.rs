use axum::{
    extract::{Request, State},
    http::HeaderMap,
    middleware::Next,
    response::Response,
};
use subtle::ConstantTimeEq;

use crate::{error::ApiError, router::AppState};

/// Constant-time comparison between an expected server token and a caller-supplied token.
///
/// Always iterates across `expected.as_bytes()` without short-circuiting on length or
/// mismatched byte positions, and rejects empty expected tokens unconditionally.
pub fn constant_time_token_eq(expected: &str, provided: &str) -> bool {
    let expected_bytes = expected.as_bytes();
    let provided_bytes = provided.as_bytes();
    if expected_bytes.is_empty() {
        return false;
    }

    let len_eq = expected_bytes.len().ct_eq(&provided_bytes.len());
    let mut diff = 0u8;
    for (idx, &exp_byte) in expected_bytes.iter().enumerate() {
        let prov_byte = provided_bytes.get(idx).copied().unwrap_or(0);
        diff |= exp_byte ^ prov_byte;
    }
    let bytes_eq = diff.ct_eq(&0u8);
    bool::from(len_eq & bytes_eq)
}

pub fn extract_bearer_token(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(http::header::AUTHORIZATION)?.to_str().ok()?.trim();
    let (scheme, rest) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("Bearer") {
        return None;
    }
    let token = rest.trim();
    if token.is_empty() {
        return None;
    }
    Some(token)
}

pub async fn require_bearer_auth(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let Some(provided) = extract_bearer_token(req.headers()) else {
        return Err(ApiError::Unauthorized);
    };
    if !constant_time_token_eq(&state.api_token, provided) {
        return Err(ApiError::Unauthorized);
    }
    Ok(next.run(req).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constant_time_token_eq_verifies_exact_match_and_rejects_mismatches() {
        assert!(constant_time_token_eq(
            "wl_secret_token_123456",
            "wl_secret_token_123456"
        ));
        assert!(!constant_time_token_eq("wl_secret_token_123456", ""));
        assert!(!constant_time_token_eq(
            "wl_secret_token_123456",
            "wl_secret_token_12345"
        ));
        assert!(!constant_time_token_eq(
            "wl_secret_token_123456",
            "wl_secret_token_1234567"
        ));
        assert!(!constant_time_token_eq(
            "wl_secret_token_123456",
            "wl_secret_token_123457"
        ));
        assert!(!constant_time_token_eq("", ""));
    }
}
