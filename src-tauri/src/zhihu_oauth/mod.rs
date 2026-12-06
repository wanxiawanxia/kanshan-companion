mod protocol;

#[cfg(test)]
mod tests;

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use tauri::WebviewWindow;

use crate::error::{AppError, AppResult};
use crate::window::WORKBENCH_LABEL;
use protocol::ZhihuOAuthUser;

const KEYRING_SERVICE: &str = "KanshanCompanion";
const APP_ID_ENTRY: &str = "zhihu-oauth-app-id";
const APP_KEY_ENTRY: &str = "zhihu-oauth-app-key";
const REDIRECT_ENTRY: &str = "zhihu-oauth-redirect-uri";
const TOKEN_ENTRY: &str = "zhihu-oauth-token";
const ACCESS_SECRET_ENTRY: &str = "zhihu-access-secret";
const TOKEN_URL: &str = "https://openapi.zhihu.com/access_token";
const USER_URL: &str = "https://openapi.zhihu.com/user";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhihuOAuthView {
    pub configured: bool,
    pub keyring_available: bool,
    pub logged_in: bool,
    pub redirect_uri: String,
    /// 应用标识与回调地址可以公开，仅用于回填输入框；应用密钥永不返回。
    pub app_id: String,
    pub user: Option<ZhihuOAuthUser>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhihuAuthorizeView {
    pub authorize_url: String,
}

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new("WINDOW_SCOPE", "知乎命令只允许工作台调用"));
    }
    Ok(())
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

fn config_required() -> AppError {
    AppError::new("ZHIHU_OAUTH_NOT_CONFIGURED", "还没有配置知乎应用凭证和回调地址")
}

fn read_config() -> AppResult<(String, String, String)> {
    let app_id = read_entry(APP_ID_ENTRY)?.ok_or_else(config_required)?;
    let app_key = read_entry(APP_KEY_ENTRY)?.ok_or_else(config_required)?;
    let redirect_uri = read_entry(REDIRECT_ENTRY)?.ok_or_else(config_required)?;
    protocol::validate_public_redirect(&redirect_uri)?;
    Ok((app_id, app_key, redirect_uri))
}

fn view(logged_in: bool, user: Option<ZhihuOAuthUser>) -> ZhihuOAuthView {
    let app_id = read_entry(APP_ID_ENTRY).unwrap_or(None).unwrap_or_default();
    let has_app_key = read_entry(APP_KEY_ENTRY).unwrap_or(None).is_some();
    let redirect_uri = read_entry(REDIRECT_ENTRY).unwrap_or(None).unwrap_or_default();
    ZhihuOAuthView {
        configured: !app_id.is_empty()
            && has_app_key
            && protocol::validate_public_redirect(&redirect_uri).is_ok(),
        keyring_available: entry(APP_ID_ENTRY).is_ok(),
        logged_in,
        redirect_uri,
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

fn timestamp() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

async fn fetch_user_with_oauth(
    client: &reqwest::Client,
    token: &str,
) -> AppResult<ZhihuOAuthUser> {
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

/// 新版权威资料把用户接口标注为“Access Secret 鉴权 + X-OAuth-Token 指明用户”，
/// 旧版实测则只要求 OAuth Bearer。两种都试，优先不需要额外配置的前者。
async fn fetch_user_with_access_secret(
    client: &reqwest::Client,
    token: &str,
    access_secret: &str,
) -> AppResult<ZhihuOAuthUser> {
    let response = client
        .get(USER_URL)
        .bearer_auth(access_secret)
        .header("X-OAuth-Token", token)
        .header("X-Request-Timestamp", timestamp())
        .header("Content-Type", "application/json")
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

async fn fetch_user(client: &reqwest::Client, token: &str) -> AppResult<ZhihuOAuthUser> {
    match fetch_user_with_oauth(client, token).await {
        Ok(user) => Ok(user),
        Err(error) if error.code == "ZHIHU_OAUTH_AUTH_REQUIRED" => {
            let access_secret = read_entry(ACCESS_SECRET_ENTRY).unwrap_or(None);
            match access_secret.map(|secret| secret.trim().to_string()) {
                Some(secret) if !secret.is_empty() => {
                    fetch_user_with_access_secret(client, token, &secret).await
                }
                _ => Err(AppError::new(
                    "ZHIHU_OAUTH_PROFILE_NEEDS_SECRET",
                    "读取知乎账号资料需要先在设置中配置知乎 Access Secret",
                )),
            }
        }
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub async fn zhihu_oauth_status(window: WebviewWindow) -> AppResult<ZhihuOAuthView> {
    ensure_workbench(&window)?;
    let configured = read_entry(APP_ID_ENTRY).unwrap_or(None).is_some()
        && read_entry(APP_KEY_ENTRY).unwrap_or(None).is_some()
        && protocol::validate_public_redirect(
            &read_entry(REDIRECT_ENTRY).unwrap_or(None).unwrap_or_default(),
        )
        .is_ok();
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
    redirect_uri: String,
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
    let redirect = protocol::validate_public_redirect(redirect_uri.trim())?;
    write_entry(APP_ID_ENTRY, app_id)?;
    write_entry(APP_KEY_ENTRY, app_key)?;
    write_entry(REDIRECT_ENTRY, redirect.as_str())?;
    // 应用凭证或回调地址变化后旧令牌不再可信，直接清除，要求重新授权。
    let _ = delete_entry(TOKEN_ENTRY);
    Ok(view(false, None))
}

#[tauri::command]
pub fn clear_zhihu_oauth_app(window: WebviewWindow) -> AppResult<ZhihuOAuthView> {
    ensure_workbench(&window)?;
    delete_entry(APP_KEY_ENTRY)?;
    delete_entry(APP_ID_ENTRY)?;
    delete_entry(REDIRECT_ENTRY)?;
    delete_entry(TOKEN_ENTRY)?;
    Ok(view(false, None))
}

#[tauri::command]
pub fn zhihu_oauth_begin(window: WebviewWindow) -> AppResult<ZhihuAuthorizeView> {
    ensure_workbench(&window)?;
    let (app_id, _app_key, redirect_uri) = read_config()?;
    let authorize_url = protocol::build_authorize_url(&app_id, &redirect_uri);
    open_browser(&authorize_url)?;
    Ok(ZhihuAuthorizeView { authorize_url })
}

#[tauri::command]
pub async fn zhihu_oauth_complete(
    window: WebviewWindow,
    code: String,
) -> AppResult<ZhihuOAuthUser> {
    ensure_workbench(&window)?;
    let (app_id, app_key, redirect_uri) = read_config()?;
    let code = protocol::normalize_code(&code)?;
    let client = client()?;
    let token = exchange_code(&client, &app_id, &app_key, &redirect_uri, &code).await?;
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
