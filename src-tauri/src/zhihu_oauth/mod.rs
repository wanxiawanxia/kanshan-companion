mod protocol;

#[cfg(test)]
mod tests;

use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::WebviewWindow;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::error::{AppError, AppResult};
use crate::window::WORKBENCH_LABEL;
use protocol::ZhihuOAuthUser;

const KEYRING_SERVICE: &str = "KanshanCompanion";
const APP_ID_ENTRY: &str = "zhihu-oauth-app-id";
const APP_KEY_ENTRY: &str = "zhihu-oauth-app-key";
const TOKEN_ENTRY: &str = "zhihu-oauth-token";
const TOKEN_URL: &str = "https://openapi.zhihu.com/access_token";
const USER_URL: &str = "https://openapi.zhihu.com/user";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_HEAD_BYTES: usize = 8192;
const REDIRECT_URI_ENV: &str = "KANSHAN_ZHIHU_OAUTH_REDIRECT_URI";

const COMPLETED_PAGE: &str = concat!(
    "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">",
    "<title>看山 · 知乎授权</title></head>",
    "<body style=\"font-family:system-ui;padding:48px;text-align:center\">",
    "<h1>授权完成</h1><p>可以回到看山继续了，这个窗口可以关闭。</p></body></html>"
);
const CONTINUE_PAGE: &str = concat!(
    "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">",
    "<title>看山 · 知乎授权</title></head>",
    "<body style=\"font-family:system-ui;padding:48px;text-align:center\">",
    "<h1>这个地址不是授权回调</h1><p>请回到看山重新发起授权。</p></body></html>"
);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhihuOAuthView {
    pub configured: bool,
    pub keyring_available: bool,
    pub logged_in: bool,
    pub redirect_uri: String,
    /// 应用标识可以公开，仅用于回填输入框；应用密钥永不返回。
    pub app_id: String,
    pub user: Option<ZhihuOAuthUser>,
}

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new("WINDOW_SCOPE", "知乎命令只允许工作台调用"));
    }
    Ok(())
}

fn redirect_uri() -> String {
    std::env::var(REDIRECT_URI_ENV)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| protocol::validate_loopback_redirect(value).is_ok())
        .unwrap_or_else(|| protocol::DEFAULT_REDIRECT_URI.to_string())
}

fn entry(user: &str) -> AppResult<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, user)
        .map_err(|_| AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用"))
}

fn read_entry(user: &str) -> AppResult<Option<String>> {
    match entry(user)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用")),
    }
}

fn write_entry(user: &str, value: &str) -> AppResult<()> {
    entry(user)?
        .set_password(value)
        .map_err(|_| AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用"))
}

fn delete_entry(user: &str) -> AppResult<()> {
    match entry(user)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用")),
    }
}

fn view(logged_in: bool, user: Option<ZhihuOAuthUser>) -> ZhihuOAuthView {
    let app_id = read_entry(APP_ID_ENTRY).unwrap_or(None).unwrap_or_default();
    let has_app_key = read_entry(APP_KEY_ENTRY).unwrap_or(None).is_some();
    ZhihuOAuthView {
        configured: !app_id.is_empty() && has_app_key,
        keyring_available: entry(APP_ID_ENTRY).is_ok(),
        logged_in,
        redirect_uri: redirect_uri(),
        app_id,
        user,
    }
}

fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("KanshanCompanion/0.3")
        .build()
        .map_err(|_| protocol::upstream_error("无法初始化知乎客户端"))
}

fn open_browser(url: &str) -> AppResult<()> {
    std::process::Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(url)
        .spawn()
        .map_err(|_| AppError::new("ZHIHU_OAUTH_OPEN_FAILED", "没能打开系统浏览器"))?;
    Ok(())
}

async fn read_head(stream: &mut TcpStream) -> Option<String> {
    let mut buffer = Vec::with_capacity(512);
    let mut chunk = [0u8; 512];
    loop {
        let read = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut chunk))
            .await
            .ok()?
            .ok()?;
        if read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..read]);
        if buffer.windows(4).any(|window| window == b"\r\n\r\n")
            || buffer.len() >= MAX_HEAD_BYTES
        {
            break;
        }
    }
    if buffer.is_empty() {
        return None;
    }
    String::from_utf8(buffer).ok()
}

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.as_bytes().len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

fn callback_timeout() -> AppError {
    AppError::new("ZHIHU_OAUTH_TIMEOUT", "等待知乎授权超时，请重新发起")
}

async fn wait_for_callback(
    listener: TcpListener,
    path: &str,
    timeout: Duration,
) -> AppResult<String> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err(callback_timeout());
        }
        let (mut stream, _peer) = match tokio::time::timeout(remaining, listener.accept()).await {
            Ok(Ok(pair)) => pair,
            Ok(Err(_)) => continue,
            Err(_) => return Err(callback_timeout()),
        };
        let Some(head) = read_head(&mut stream).await else {
            continue;
        };
        let Some(target) = protocol::request_target(&head) else {
            respond(&mut stream, "400 Bad Request", CONTINUE_PAGE).await;
            continue;
        };
        if protocol::request_path(&target) != path {
            respond(&mut stream, "404 Not Found", CONTINUE_PAGE).await;
            continue;
        }
        match protocol::callback_code(&target) {
            Some(code) => {
                respond(&mut stream, "200 OK", COMPLETED_PAGE).await;
                return Ok(code);
            }
            None => {
                respond(&mut stream, "200 OK", CONTINUE_PAGE).await;
                return Err(AppError::new(
                    "ZHIHU_OAUTH_DENIED",
                    "没有收到知乎授权码，授权未完成",
                ));
            }
        }
    }
}

async fn exchange_code(
    client: &reqwest::Client,
    app_id: &str,
    app_key: &str,
    redirect_uri: &str,
    code: &str,
) -> AppResult<String> {
    let form = protocol::token_form(app_id, app_key, redirect_uri, code);
    let response = client
        .post(TOKEN_URL)
        .header(
            reqwest::header::CONTENT_TYPE,
            "application/x-www-form-urlencoded",
        )
        .body(form)
        .send()
        .await
        .map_err(|_| protocol::upstream_error("知乎授权服务连接失败"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|_| protocol::upstream_error("知乎授权返回格式无效"))?;
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(protocol::auth_required());
    }
    if !status.is_success() {
        return Err(protocol::upstream_error(format!(
            "知乎授权服务返回 {}",
            status.as_u16()
        )));
    }
    protocol::parse_token(&body)
}

async fn fetch_user(client: &reqwest::Client, token: &str) -> AppResult<ZhihuOAuthUser> {
    let response = client
        .get(USER_URL)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|_| protocol::upstream_error("知乎用户信息连接失败"))?;
    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(protocol::auth_required());
    }
    let body: Value = response
        .json()
        .await
        .map_err(|_| protocol::upstream_error("知乎用户信息格式无效"))?;
    if !status.is_success() {
        return Err(protocol::upstream_error(format!(
            "知乎用户信息服务返回 {}",
            status.as_u16()
        )));
    }
    protocol::parse_user(&body)
}

#[tauri::command]
pub async fn zhihu_oauth_status(window: WebviewWindow) -> AppResult<ZhihuOAuthView> {
    ensure_workbench(&window)?;
    let configured = read_entry(APP_ID_ENTRY).unwrap_or(None).is_some()
        && read_entry(APP_KEY_ENTRY).unwrap_or(None).is_some();
    if !configured {
        return Ok(view(false, None));
    }
    let Some(token) = read_entry(TOKEN_ENTRY).unwrap_or(None) else {
        return Ok(view(false, None));
    };
    match fetch_user(&client()?, &token).await {
        Ok(user) => Ok(view(true, Some(user))),
        Err(error) if error.code == "ZHIHU_OAUTH_AUTH_REQUIRED" => {
            let _ = delete_entry(TOKEN_ENTRY);
            Ok(view(false, None))
        }
        Err(_) => Ok(view(true, None)),
    }
}

#[tauri::command]
pub fn save_zhihu_oauth_app(
    window: WebviewWindow,
    app_id: String,
    app_key: String,
) -> AppResult<ZhihuOAuthView> {
    ensure_workbench(&window)?;
    let app_id = app_id.trim();
    let app_key = app_key.trim();
    if app_id.is_empty()
        || app_id.chars().count() > 128
        || app_id.chars().any(|ch| ch.is_whitespace() || ch.is_control())
    {
        return Err(AppError::new("ZHIHU_OAUTH_CONFIG", "知乎应用标识格式无效"));
    }
    if app_key.is_empty() || app_key.chars().count() > 512 {
        return Err(AppError::new("ZHIHU_OAUTH_CONFIG", "知乎应用密钥格式无效"));
    }
    write_entry(APP_ID_ENTRY, app_id)?;
    write_entry(APP_KEY_ENTRY, app_key)?;
    // 应用凭证变化后旧令牌不再可信，直接清除，要求重新授权。
    let _ = delete_entry(TOKEN_ENTRY);
    Ok(view(false, None))
}

#[tauri::command]
pub fn clear_zhihu_oauth_app(window: WebviewWindow) -> AppResult<ZhihuOAuthView> {
    ensure_workbench(&window)?;
    delete_entry(APP_KEY_ENTRY)?;
    delete_entry(APP_ID_ENTRY)?;
    delete_entry(TOKEN_ENTRY)?;
    Ok(view(false, None))
}

#[tauri::command]
pub async fn zhihu_oauth_login(window: WebviewWindow) -> AppResult<ZhihuOAuthUser> {
    ensure_workbench(&window)?;
    let app_id = read_entry(APP_ID_ENTRY)?.ok_or_else(|| {
        AppError::new("ZHIHU_OAUTH_NOT_CONFIGURED", "还没有配置知乎应用凭证")
    })?;
    let app_key = read_entry(APP_KEY_ENTRY)?.ok_or_else(|| {
        AppError::new("ZHIHU_OAUTH_NOT_CONFIGURED", "还没有配置知乎应用凭证")
    })?;
    let redirect = redirect_uri();
    let url = protocol::validate_loopback_redirect(&redirect)?;
    let port = url
        .port()
        .ok_or_else(|| AppError::new("ZHIHU_OAUTH_CONFIG", "知乎回调地址缺少端口"))?;
    // 先占用回调端口再打开浏览器，避免用户授权完成时端口还没准备好。
    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|_| {
            AppError::new(
                "ZHIHU_OAUTH_PORT_BUSY",
                format!("本机回调端口 {port} 被占用，请关闭占用该端口的程序后重试"),
            )
        })?;
    open_browser(&protocol::build_authorize_url(&app_id, &redirect))?;
    let code = wait_for_callback(listener, url.path(), CALLBACK_TIMEOUT).await?;
    let client = client()?;
    let token = exchange_code(&client, &app_id, &app_key, &redirect, &code).await?;
    let user = fetch_user(&client, &token).await?;
    write_entry(TOKEN_ENTRY, &token)?;
    tracing::info!("zhihu oauth login succeeded");
    Ok(user)
}

#[tauri::command]
pub fn zhihu_oauth_logout(window: WebviewWindow) -> AppResult<ZhihuOAuthView> {
    ensure_workbench(&window)?;
    delete_entry(TOKEN_ENTRY)?;
    Ok(view(false, None))
}
