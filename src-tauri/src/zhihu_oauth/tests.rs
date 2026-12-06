use std::time::Duration;

use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::protocol::{
    build_authorize_url, callback_code, parse_token, parse_user, percent_decode, percent_encode,
    request_path, request_target, token_form, validate_loopback_redirect, DEFAULT_REDIRECT_URI,
};
use super::wait_for_callback;

#[test]
fn percent_encoding_roundtrips_reserved_characters() {
    let raw = DEFAULT_REDIRECT_URI;
    let encoded = percent_encode(raw);
    assert_eq!(encoded, "http%3A%2F%2F127.0.0.1%3A53682%2Fcallback");
    assert_eq!(percent_decode(&encoded), raw);
}

#[test]
fn percent_decoding_keeps_invalid_sequences_and_plus() {
    assert_eq!(percent_decode("a+b"), "a b");
    assert_eq!(percent_decode("100%"), "100%");
    assert_eq!(percent_decode("%E4%B8%AD"), "中");
    assert_eq!(percent_decode("%zz"), "%zz");
}

#[test]
fn authorize_url_encodes_redirect_uri_and_app_id() {
    let url = build_authorize_url("app-1", DEFAULT_REDIRECT_URI);
    assert_eq!(
        url,
        "https://openapi.zhihu.com/authorize?redirect_uri=http%3A%2F%2F127.0.0.1%3A53682%2Fcallback&app_id=app-1&response_type=code"
    );
    assert!(build_authorize_url("a b&c", "http://127.0.0.1:1/cb").contains("app_id=a%20b%26c"));
}

#[test]
fn token_form_encodes_every_field() {
    let form = token_form("app 1", "key&value", "http://127.0.0.1:1/cb", "code=1+2");
    assert_eq!(
        form,
        "app_id=app%201&app_key=key%26value&grant_type=authorization_code&redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Fcb&code=code%3D1%2B2"
    );
}

#[test]
fn request_line_is_parsed_strictly() {
    assert_eq!(
        request_target("GET /callback?authorization_code=abc HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .as_deref(),
        Some("/callback?authorization_code=abc")
    );
    assert!(request_target("POST /callback HTTP/1.1").is_none());
    assert!(request_target("GET http://evil.example/ HTTP/1.1").is_none());
    assert!(request_target("GET").is_none());
}

#[test]
fn request_path_splits_query_and_fragment() {
    assert_eq!(request_path("/callback?code=1"), "/callback");
    assert_eq!(request_path("/callback"), "/callback");
    assert_eq!(request_path("/"), "/");
}

#[test]
fn callback_code_prefers_authorization_code_and_decodes() {
    assert_eq!(
        callback_code("/callback?authorization_code=abc%2B1&code=legacy").as_deref(),
        Some("abc+1")
    );
    assert_eq!(
        callback_code("/callback?code=legacy").as_deref(),
        Some("legacy")
    );
    assert_eq!(
        callback_code("/callback?authorization_code=first&code=second").as_deref(),
        Some("first")
    );
    assert_eq!(callback_code("/callback"), None);
    assert_eq!(callback_code("/callback?error=denied"), None);
    assert_eq!(callback_code("/callback?authorization_code="), None);
}

#[test]
fn loopback_redirect_validation_accepts_only_fixed_local_address() {
    let url = validate_loopback_redirect(DEFAULT_REDIRECT_URI).expect("默认回环地址应有效");
    assert_eq!(url.port(), Some(53682));
    assert_eq!(url.path(), "/callback");

    for bad in [
        "https://127.0.0.1:53682/callback",
        "http://example.com:53682/callback",
        "http://localhost:53682/callback",
        "http://127.0.0.1/callback",
        "http://127.0.0.1:53682/callback?state=1",
        "http://127.0.0.1:53682/callback#frag",
        "http://user:pass@127.0.0.1:53682/callback",
        "",
    ] {
        assert!(
            validate_loopback_redirect(bad).is_err(),
            "应当拒绝回调地址：{bad}"
        );
    }
}

#[test]
fn token_parsing_handles_success_and_error_shapes() {
    assert_eq!(
        parse_token(&json!({
            "access_token": "token-value",
            "token_type": "Bearer",
            "expires_in": 3600
        }))
        .unwrap(),
        "token-value"
    );
    assert_eq!(
        parse_token(&json!({"code": 20000, "access_token": "wrapped"})).unwrap(),
        "wrapped"
    );
    assert_eq!(
        parse_token(&json!({"code": 20001})).unwrap_err().code,
        "ZHIHU_OAUTH_AUTH_REQUIRED"
    );
    assert_eq!(
        parse_token(&json!({"code": 30001})).unwrap_err().code,
        "ZHIHU_OAUTH_RATE_LIMITED"
    );
    let error = parse_token(&json!({"code": 500, "data": "invalid code"})).unwrap_err();
    assert_eq!(error.code, "ZHIHU_OAUTH_UPSTREAM");
    assert_eq!(error.message, "invalid code");
    assert_eq!(
        parse_token(&json!({})).unwrap_err().message,
        "知乎返回未知错误"
    );
}

#[test]
fn user_parsing_keeps_large_uid_as_string() {
    let user = parse_user(&json!({
        "uid": 969570047710216200i64,
        "hash_id": "0e4f7a",
        "fullname": "用户昵称",
        "headline": "一句话介绍",
        "avatar_path": "https://picx.zhimg.com/example.jpg",
        "email": "secret@example.com",
        "phone_no": "13800000000"
    }))
    .unwrap();
    assert_eq!(user.uid, "969570047710216200");
    assert_eq!(user.fullname, "用户昵称");
    assert_eq!(user.headline, "一句话介绍");
    assert_eq!(user.avatar_url, "https://picx.zhimg.com/example.jpg");
    let serialized = serde_json::to_value(&user).unwrap();
    assert_eq!(serialized["uid"], "969570047710216200");
    assert!(serialized.get("email").is_none());
    assert!(serialized.get("phone_no").is_none());
}

#[test]
fn user_parsing_accepts_string_uid_and_hash_fallback() {
    let string_uid = parse_user(&json!({"uid": "abc-1", "fullname": "甲"})).unwrap();
    assert_eq!(string_uid.uid, "abc-1");
    let hash_only = parse_user(&json!({"hash_id": "hash-2", "fullname": "乙"})).unwrap();
    assert_eq!(hash_only.uid, "hash-2");
    let wrapped = parse_user(&json!({"code": 0, "data": {"uid": 7, "fullname": "丙"}})).unwrap();
    assert_eq!(wrapped.uid, "7");
    assert_eq!(
        parse_user(&json!({"fullname": "无标识"})).unwrap_err().code,
        "ZHIHU_OAUTH_UPSTREAM"
    );
}

#[tokio::test]
async fn callback_server_ignores_other_paths_and_returns_first_code() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.expect("回环监听");
    let address = listener.local_addr().expect("本地地址");
    let client = tokio::spawn(async move {
        let mut wrong = TcpStream::connect(address).await.expect("连接");
        wrong
            .write_all(b"GET /favicon.ico HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .await
            .expect("写入");
        let mut buffer = [0u8; 64];
        let _ = wrong.read(&mut buffer).await;
        let mut right = TcpStream::connect(address).await.expect("连接");
        right
            .write_all(b"GET /callback?authorization_code=abc123 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .await
            .expect("写入");
        let _ = right.read(&mut buffer).await;
    });

    let code = wait_for_callback(listener, "/callback", Duration::from_secs(5))
        .await
        .expect("应收到授权码");
    assert_eq!(code, "abc123");
    client.await.expect("客户端完成");
}

#[tokio::test]
async fn callback_server_reports_missing_code() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.expect("回环监听");
    let address = listener.local_addr().expect("本地地址");
    let client = tokio::spawn(async move {
        let mut stream = TcpStream::connect(address).await.expect("连接");
        stream
            .write_all(b"GET /callback?error=denied HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .await
            .expect("写入");
        let mut buffer = [0u8; 64];
        let _ = stream.read(&mut buffer).await;
    });

    let error = wait_for_callback(listener, "/callback", Duration::from_secs(5))
        .await
        .expect_err("缺少授权码应失败");
    assert_eq!(error.code, "ZHIHU_OAUTH_DENIED");
    client.await.expect("客户端完成");
}

#[tokio::test]
async fn callback_server_times_out_without_request() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.expect("回环监听");
    let error = wait_for_callback(listener, "/callback", Duration::from_millis(80))
        .await
        .expect_err("无请求应超时");
    assert_eq!(error.code, "ZHIHU_OAUTH_TIMEOUT");
}

#[test]
fn user_parsing_rejects_untrusted_avatars_and_maps_errors() {
    let no_avatar = parse_user(&json!({"uid": 1, "avatar_path": "http://picx.zhimg.com/a.jpg"})).unwrap();
    assert_eq!(no_avatar.avatar_url, "");
    let foreign = parse_user(&json!({"uid": 1, "avatar_path": "https://evil.example/a.jpg"})).unwrap();
    assert_eq!(foreign.avatar_url, "");
    let allowed = parse_user(&json!({"uid": 1, "avatar_path": "https://www.zhihu.com/a.jpg"})).unwrap();
    assert_eq!(allowed.avatar_url, "https://www.zhihu.com/a.jpg");
    assert_eq!(
        parse_user(&json!({"code": 404, "data": "User don't exist"})).unwrap_err().code,
        "ZHIHU_OAUTH_UPSTREAM"
    );
    assert_eq!(
        parse_user(&json!({"code": 20001, "data": "auth"})).unwrap_err().code,
        "ZHIHU_OAUTH_AUTH_REQUIRED"
    );
    assert_eq!(
        parse_user(&json!({"code": 20000, "uid": 2})).unwrap().uid,
        "2"
    );
}
