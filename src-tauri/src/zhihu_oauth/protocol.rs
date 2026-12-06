use serde::Serialize;
use serde_json::Value;

use crate::error::{AppError, AppResult};

pub const AUTHORIZE_URL: &str = "https://openapi.zhihu.com/authorize";
pub const DEFAULT_REDIRECT_URI: &str = "http://127.0.0.1:53682/callback";

/// 授权用户基础信息；只有界面需要的公开字段，不含邮箱、手机号与令牌。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhihuOAuthUser {
    pub uid: String,
    pub fullname: String,
    pub headline: String,
    pub avatar_url: String,
}

pub fn auth_required() -> AppError {
    AppError::new("ZHIHU_OAUTH_AUTH_REQUIRED", "知乎授权已失效，请重新授权")
}

pub fn upstream_error(message: impl Into<String>) -> AppError {
    AppError::new("ZHIHU_OAUTH_UPSTREAM", message)
}

const HEX: [u8; 16] = *b"0123456789ABCDEF";

/// 只保留 RFC 3986 非保留字符，其余按字节百分号编码。
pub fn percent_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for byte in raw.as_bytes() {
        let value = *byte;
        if value.is_ascii_alphanumeric() || matches!(value, b'-' | b'_' | b'.' | b'~') {
            out.push(value as char);
        } else {
            out.push('%');
            out.push(HEX[(value >> 4) as usize] as char);
            out.push(HEX[(value & 0x0f) as usize] as char);
        }
    }
    out
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                out.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                match (hex_value(bytes[index + 1]), hex_value(bytes[index + 2])) {
                    (Some(high), Some(low)) => {
                        out.push(high * 16 + low);
                        index += 3;
                    }
                    _ => {
                        out.push(b'%');
                        index += 1;
                    }
                }
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// 换取令牌的表单体；逐字段百分号编码，避免 `&`、`=`、空格破坏表单结构。
pub fn token_form(app_id: &str, app_key: &str, redirect_uri: &str, code: &str) -> String {
    format!(
        "app_id={}&app_key={}&grant_type=authorization_code&redirect_uri={}&code={}",
        percent_encode(app_id),
        percent_encode(app_key),
        percent_encode(redirect_uri),
        percent_encode(code)
    )
}

pub fn build_authorize_url(app_id: &str, redirect_uri: &str) -> String {
    format!(
        "{AUTHORIZE_URL}?redirect_uri={}&app_id={}&response_type=code",
        percent_encode(redirect_uri),
        percent_encode(app_id)
    )
}

/// 从 HTTP 请求头解析出 GET 目标；非 GET 或缺少目标时返回 None。
pub fn request_target(head: &str) -> Option<String> {
    let line = head.lines().next()?.trim_end();
    let mut parts = line.split_whitespace();
    let method = parts.next()?;
    let target = parts.next()?;
    if !method.eq_ignore_ascii_case("GET") || !target.starts_with('/') {
        return None;
    }
    Some(target.to_string())
}

pub fn request_path(target: &str) -> &str {
    target.split('?').next().unwrap_or("/")
}

/// 优先取当前实测的 `authorization_code`，兼容旧协议的 `code`。
pub fn callback_code(target: &str) -> Option<String> {
    let (_, query) = target.split_once('?')?;
    let mut legacy = None;
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        if value.is_empty() {
            continue;
        }
        let decoded = percent_decode(value);
        if key == "authorization_code" {
            return Some(decoded);
        }
        if key == "code" {
            legacy = Some(decoded);
        }
    }
    legacy
}

/// 回调地址只允许固定本机回环地址，且不带查询串或片段，便于逐字比对登记值。
pub fn validate_loopback_redirect(raw: &str) -> AppResult<reqwest::Url> {
    let invalid = || AppError::new("ZHIHU_OAUTH_CONFIG", "知乎回调地址无效");
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| invalid())?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(invalid());
    }
    Ok(url)
}

fn error_code(body: &Value) -> Option<i64> {
    body.get("code")
        .and_then(Value::as_i64)
        .or_else(|| body.get("Code").and_then(Value::as_i64))
}

fn message_of(body: &Value) -> String {
    ["message", "msg", "error_description", "data", "Message"]
        .iter()
        .find_map(|key| body.get(*key).and_then(Value::as_str))
        .filter(|text| !text.is_empty())
        .unwrap_or("知乎返回未知错误")
        .to_string()
}

pub fn parse_token(body: &Value) -> AppResult<String> {
    if let Some(token) = body.get("access_token").and_then(Value::as_str) {
        if !token.trim().is_empty() {
            return Ok(token.to_string());
        }
    }
    Err(match error_code(body) {
        Some(20001) => auth_required(),
        Some(30001) => AppError::new("ZHIHU_OAUTH_RATE_LIMITED", "知乎请求过于频繁，请稍后再试"),
        _ => upstream_error(message_of(body)),
    })
}

fn value_id(value: &Value) -> Option<String> {
    match value {
        Value::Number(number) => Some(number.to_string()),
        Value::String(text) if !text.is_empty() => Some(text.clone()),
        _ => None,
    }
}

fn safe_avatar(value: &Value) -> Option<String> {
    let raw = value.as_str()?.trim();
    if raw.is_empty() || raw.len() > 2048 {
        return None;
    }
    let url = reqwest::Url::parse(raw).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?;
    let allowed = host == "zhimg.com"
        || host.ends_with(".zhimg.com")
        || host == "zhihu.com"
        || host.ends_with(".zhihu.com");
    allowed.then(|| url.to_string())
}

pub fn parse_user(body: &Value) -> AppResult<ZhihuOAuthUser> {
    if let Some(code) = error_code(body) {
        if code != 0 && code != 20000 {
            return Err(match code {
                20001 => auth_required(),
                404 => upstream_error("知乎用户不存在"),
                _ => upstream_error(message_of(body)),
            });
        }
    }
    let object = body.get("data").filter(|value| value.is_object()).unwrap_or(body);
    let uid = object
        .get("uid")
        .and_then(value_id)
        .or_else(|| {
            object
                .get("hash_id")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
        })
        .ok_or_else(|| upstream_error("知乎用户信息缺少用户标识"))?;
    let fullname = object
        .get("fullname")
        .or_else(|| object.get("name"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let headline = object
        .get("headline")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let avatar_url = object
        .get("avatar_path")
        .or_else(|| object.get("avatar_url"))
        .and_then(safe_avatar)
        .unwrap_or_default();
    Ok(ZhihuOAuthUser {
        uid,
        fullname,
        headline,
        avatar_url,
    })
}
