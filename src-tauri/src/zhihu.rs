use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use tauri::WebviewWindow;

use crate::error::{AppError, AppResult};
use crate::window::WORKBENCH_LABEL;

const KEYRING_SERVICE: &str = "KanshanCompanion";
const KEYRING_USER: &str = "zhihu-access-secret";
const SEARCH_URL: &str = "https://developer.zhihu.com/api/v1/content/zhihu_search";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhihuConfigView {
    pub configured: bool,
    pub keyring_available: bool,
}

fn ensure_workbench(window: &WebviewWindow) -> AppResult<()> {
    if window.label() != WORKBENCH_LABEL {
        return Err(AppError::new("WINDOW_SCOPE", "知乎命令只允许工作台调用"));
    }
    Ok(())
}

fn entry() -> AppResult<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|_| AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用"))
}

fn read_secret() -> AppResult<Option<String>> {
    match entry()?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用")),
    }
}

#[tauri::command]
pub fn get_zhihu_config(window: WebviewWindow) -> AppResult<ZhihuConfigView> {
    ensure_workbench(&window)?;
    let keyring_available = entry().is_ok();
    let configured = read_secret().map(|secret| secret.is_some()).unwrap_or(false);
    Ok(ZhihuConfigView {
        configured,
        keyring_available,
    })
}

#[tauri::command]
pub fn save_zhihu_access_secret(
    window: WebviewWindow,
    secret: String,
) -> AppResult<ZhihuConfigView> {
    ensure_workbench(&window)?;
    let secret = secret.trim();
    if secret.is_empty() || secret.chars().count() > 4096 {
        return Err(AppError::new("INVALID_CONFIG", "知乎 Access Secret 格式无效"));
    }
    entry()?
        .set_password(secret)
        .map_err(|_| AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用"))?;
    get_zhihu_config(window)
}

#[tauri::command]
pub fn clear_zhihu_access_secret(window: WebviewWindow) -> AppResult<ZhihuConfigView> {
    ensure_workbench(&window)?;
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => get_zhihu_config(window),
        Err(_) => Err(AppError::new("KEYRING_UNAVAILABLE", "系统凭据存储不可用")),
    }
}

#[tauri::command]
pub async fn zhihu_search(
    window: WebviewWindow,
    query: String,
    limit: Option<u32>,
) -> AppResult<Vec<Value>> {
    ensure_workbench(&window)?;
    let query = query.trim();
    if query.is_empty() {
        return Err(AppError::new("INVALID_QUERY", "检索词不能为空"));
    }
    let secret = read_secret()?.ok_or_else(|| {
        AppError::new("ZHIHU_NOT_CONFIGURED", "还没有配置知乎 Access Secret")
    })?;
    let count = limit.unwrap_or(10).clamp(1, 10);
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("KanshanCompanion/0.3")
        .build()
        .map_err(|_| AppError::new("ZHIHU_UPSTREAM", "无法初始化知乎客户端"))?;
    let mut url = reqwest::Url::parse(SEARCH_URL)
        .map_err(|_| AppError::new("ZHIHU_UPSTREAM", "知乎地址无效"))?;
    url.query_pairs_mut()
        .append_pair("Query", query)
        .append_pair("Count", &count.to_string());
    let response = client
        .get(url)
        .bearer_auth(secret)
        .header("X-Request-Timestamp", timestamp)
        .header("Content-Type", "application/json")
        .send()
        .await
        .map_err(|_| AppError::new("ZHIHU_UPSTREAM", "知乎服务连接失败"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|_| AppError::new("ZHIHU_UPSTREAM", "知乎返回格式无效"))?;
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(AppError::new("ZHIHU_AUTH_REQUIRED", "知乎鉴权失败，请检查 Access Secret"));
    }
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(AppError::new("ZHIHU_RATE_LIMITED", "知乎请求过于频繁，请稍后再试"));
    }
    if !status.is_success() {
        return Err(AppError::new("ZHIHU_UPSTREAM", format!("知乎服务返回 {}", status.as_u16())));
    }
    extract_items(&body)
}

fn extract_items(body: &Value) -> AppResult<Vec<Value>> {
    if let Some(code) = body.get("Code").and_then(Value::as_i64) {
        if code != 0 {
            let message = body
                .get("Message")
                .and_then(Value::as_str)
                .unwrap_or("知乎接口返回错误");
            return Err(AppError::new("ZHIHU_UPSTREAM", message));
        }
    }
    let data = body.get("Data").unwrap_or(body);
    let items = data
        .get("Items")
        .or_else(|| body.get("Items"))
        .and_then(Value::as_array)
        .ok_or_else(|| AppError::new("ZHIHU_UPSTREAM", "知乎返回缺少 Items"))?;
    Ok(items.clone())
}

#[cfg(test)]
mod tests {
    use super::extract_items;
    use serde_json::json;

    #[test]
    fn extracts_wrapped_and_unwrapped_items() {
        let wrapped = json!({"Code": 0, "Data": {"Items": [{"Title": "x"}]}});
        assert_eq!(extract_items(&wrapped).unwrap().len(), 1);
        let unwrapped = json!({"Items": [{"Title": "a"}, {"Title": "b"}]});
        assert_eq!(extract_items(&unwrapped).unwrap().len(), 2);
    }

    #[test]
    fn rejects_error_code_and_missing_items() {
        assert_eq!(
            extract_items(&json!({"Code": 20001, "Message": "auth"}))
                .unwrap_err()
                .code,
            "ZHIHU_UPSTREAM"
        );
        assert_eq!(
            extract_items(&json!({"Data": {}})).unwrap_err().code,
            "ZHIHU_UPSTREAM"
        );
    }
}
