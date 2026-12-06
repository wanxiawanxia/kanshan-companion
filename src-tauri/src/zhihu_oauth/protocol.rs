use serde::Serialize;
use serde_json::Value;

use crate::error::{AppError, AppResult};

pub const AUTHORIZE_URL: &str = "https://openapi.zhihu.com/authorize";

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

fn config_error(message: &str) -> AppError {
    AppError::new("ZHIHU_OAUTH_CONFIG", message)
}

fn code_error(message: &str) -> AppError {
    AppError::new("ZHIHU_OAUTH_CODE_INVALID", message)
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

/// 赛事平台只接受公网回调，这里拒绝明文、本机与应用内嵌地址。
pub fn validate_public_redirect(raw: &str) -> AppResult<reqwest::Url> {
    let value = raw.trim();
    if value.is_empty() || value.len() > 2048 {
        return Err(config_error("知乎回调地址必须是公网 https 地址"));
    }
    let invalid = || config_error("知乎回调地址必须是公网 https 地址");
    let url = reqwest::Url::parse(value).map_err(|_| invalid())?;
    let host = url.host_str().ok_or_else(invalid)?;
    let local_host = host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host == "::1"
        || host.ends_with(".local");
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !host.contains('.')
        || local_host
    {
        return Err(invalid());
    }
    Ok(url)
}

fn looks_like_callback(raw: &str) -> bool {
    raw.starts_with("http://")
        || raw.starts_with("https://")
        || raw.starts_with("authorization_code=")
        || raw.starts_with("code=")
}

fn extract_query_code(value: &str) -> Option<String> {
    let query = if value.starts_with("http://") || value.starts_with("https://") {
        value.split_once('?').map(|(_, rest)| rest)?
    } else {
        value
    };
    let query = query.split('#').next().unwrap_or(query);
    let mut legacy = None;
    for pair in query.split('&') {
        let Some((key, raw)) = pair.split_once('=') else {
            continue;
        };
        if raw.is_empty() {
            continue;
        }
        let decoded = percent_decode(raw);
        if key == "authorization_code" {
            return Some(decoded);
        }
        if key == "code" {
            legacy = Some(decoded);
        }
    }
    legacy
}

/// 允许粘贴纯授权码，也允许直接粘贴带授权码的完整回调地址。
pub fn normalize_code(raw: &str) -> AppResult<String> {
    let value = raw.trim();
    if value.is_empty() {
        return Err(code_error("请粘贴知乎授权码"));
    }
    if value.len() > 4096 {
        return Err(code_error("授权码过长，请检查是否粘贴了错误内容"));
    }
    let candidate = if looks_like_callback(value) {
        extract_query_code(value)
            .ok_or_else(|| code_error("没有从回调地址中找到授权码"))?
    } else {
        value.to_string()
    };
    let code = candidate.trim();
    if code.is_empty() {
        return Err(code_error("授权码为空，请重新复制"));
    }
    if code.len() > 2048 || code.chars().any(|ch| ch.is_whitespace() || ch.is_control()) {
        return Err(code_error("授权码格式无效"));
    }
    Ok(code.to_string())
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
    let candidates = [Some(body), body.get("data"), body.get("Data")];
    for candidate in candidates.into_iter().flatten() {
        if let Some(token) = candidate.get("access_token").and_then(Value::as_str) {
            if !token.trim().is_empty() {
                return Ok(token.to_string());
            }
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
    let object = body
        .get("data")
        .filter(|value| value.is_object())
        .or_else(|| body.get("Data").filter(|value| value.is_object()))
        .unwrap_or(body);
    // 官方 Skill 明确 `/user` 没有正式响应结构，字段可能缺失或改名，这里做兼容读取。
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
        .unwrap_or_default();
    let fullname = first_text(object, &["fullname", "Fullname", "FullName", "name"]);
    let headline = first_text(object, &["headline", "Headline"]);
    let avatar_url = first_value(object, &["avatar_path", "avatar_url", "AvatarUrl", "avatar"])
        .and_then(safe_avatar)
        .unwrap_or_default();
    if uid.is_empty() && fullname.is_empty() && avatar_url.is_empty() && headline.is_empty() {
        return Err(upstream_error("知乎用户信息缺少必要字段"));
    }
    Ok(ZhihuOAuthUser {
        uid,
        fullname,
        headline,
        avatar_url,
    })
}

fn first_value<'a>(object: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    keys.iter().find_map(|key| object.get(*key))
}

fn first_text(object: &Value, keys: &[&str]) -> String {
    keys.iter()
        .find_map(|key| object.get(*key).and_then(Value::as_str))
        .filter(|text| !text.is_empty())
        .unwrap_or_default()
        .to_string()
}
