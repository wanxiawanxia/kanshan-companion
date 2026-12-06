use serde_json::json;

use super::protocol::{
    build_authorize_url, normalize_code, parse_token, parse_user, percent_decode, percent_encode,
    token_form, validate_public_redirect,
};

const PUBLIC_REDIRECT: &str = "https://example.github.io/kanshan/oauth/callback.html";

#[test]
fn percent_encoding_roundtrips_reserved_characters() {
    let encoded = percent_encode(PUBLIC_REDIRECT);
    assert_eq!(
        encoded,
        "https%3A%2F%2Fexample.github.io%2Fkanshan%2Foauth%2Fcallback.html"
    );
    assert_eq!(percent_decode(&encoded), PUBLIC_REDIRECT);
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
    let url = build_authorize_url("app-1", PUBLIC_REDIRECT);
    assert_eq!(
        url,
        "https://openapi.zhihu.com/authorize?redirect_uri=https%3A%2F%2Fexample.github.io%2Fkanshan%2Foauth%2Fcallback.html&app_id=app-1&response_type=code"
    );
    assert!(build_authorize_url("a b&c", "https://example.com/cb").contains("app_id=a%20b%26c"));
}

#[test]
fn token_form_encodes_every_field() {
    let form = token_form("app 1", "key&value", PUBLIC_REDIRECT, "code=1+2");
    assert_eq!(
        form,
        "app_id=app%201&app_key=key%26value&grant_type=authorization_code&redirect_uri=https%3A%2F%2Fexample.github.io%2Fkanshan%2Foauth%2Fcallback.html&code=code%3D1%2B2"
    );
}

#[test]
fn public_redirect_validation_accepts_https_and_rejects_local_addresses() {
    let url = validate_public_redirect(PUBLIC_REDIRECT).expect("公网回调地址应有效");
    assert_eq!(url.path(), "/kanshan/oauth/callback.html");

    for bad in [
        "http://example.com/callback",
        "https://localhost/callback",
        "https://127.0.0.1/callback",
        "https://example.com/callback?state=1",
        "https://example.com/callback#frag",
        "https://user:pass@example.com/callback",
        "https://example/callback",
        "",
    ] {
        assert!(
            validate_public_redirect(bad).is_err(),
            "应当拒绝回调地址：{bad}"
        );
    }
}

#[test]
fn normalize_code_accepts_raw_code_and_full_callback_url() {
    assert_eq!(normalize_code("  abc123  ").unwrap(), "abc123");
    assert_eq!(
        normalize_code("https://example.github.io/kanshan/oauth/callback.html?authorization_code=abc123")
            .unwrap(),
        "abc123"
    );
    assert_eq!(
        normalize_code("https://example.github.io/cb?code=legacy1").unwrap(),
        "legacy1"
    );
    assert_eq!(
        normalize_code("authorization_code=query-only").unwrap(),
        "query-only"
    );
    assert_eq!(
        normalize_code("https://example.github.io/cb?authorization_code=a%2Bb").unwrap(),
        "a+b"
    );
}

#[test]
fn normalize_code_rejects_empty_missing_or_dirty_input() {
    assert_eq!(
        normalize_code("   ").unwrap_err().code,
        "ZHIHU_OAUTH_CODE_INVALID"
    );
    assert_eq!(
        normalize_code("https://example.github.io/cb?error=denied")
            .unwrap_err()
            .code,
        "ZHIHU_OAUTH_CODE_INVALID"
    );
    assert!(normalize_code("abc def").is_err());
    assert!(normalize_code(&"a".repeat(5000)).is_err());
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
        parse_token(&json!({"data": {"access_token": "nested"}})).unwrap(),
        "nested"
    );
    assert_eq!(
        parse_token(&json!({"Data": {"access_token": "pascal"}})).unwrap(),
        "pascal"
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
    // 官方新资料没有 `/user` 正式结构，缺用户标识时按无标识用户接收，不阻断登录。
    let no_id = parse_user(&json!({"fullname": "只有昵称"})).unwrap();
    assert_eq!(no_id.uid, "");
    assert_eq!(no_id.fullname, "只有昵称");
    assert_eq!(
        parse_user(&json!({"foo": "bar"})).unwrap_err().code,
        "ZHIHU_OAUTH_UPSTREAM"
    );
}

#[test]
fn user_parsing_tolerates_pascal_case_and_nested_shapes() {
    let nested = parse_user(&json!({
        "Data": {
            "Fullname": "大写昵称",
            "Headline": "大写简介",
            "AvatarUrl": "https://pic1.zhimg.com/a.jpg"
        }
    }))
    .unwrap();
    assert_eq!(nested.fullname, "大写昵称");
    assert_eq!(nested.headline, "大写简介");
    assert_eq!(nested.avatar_url, "https://pic1.zhimg.com/a.jpg");
    let alt = parse_user(&json!({"data": {"name": "小名", "avatar_url": "https://www.zhihu.com/b.jpg"}})).unwrap();
    assert_eq!(alt.fullname, "小名");
    assert_eq!(alt.avatar_url, "https://www.zhihu.com/b.jpg");
}

#[test]
fn user_parsing_rejects_untrusted_avatars_and_maps_errors() {
    let no_avatar =
        parse_user(&json!({"uid": 1, "avatar_path": "http://picx.zhimg.com/a.jpg"})).unwrap();
    assert_eq!(no_avatar.avatar_url, "");
    let foreign =
        parse_user(&json!({"uid": 1, "avatar_path": "https://evil.example/a.jpg"})).unwrap();
    assert_eq!(foreign.avatar_url, "");
    let allowed =
        parse_user(&json!({"uid": 1, "avatar_path": "https://www.zhihu.com/a.jpg"})).unwrap();
    assert_eq!(allowed.avatar_url, "https://www.zhihu.com/a.jpg");
    assert_eq!(
        parse_user(&json!({"code": 404, "data": "User don't exist"}))
            .unwrap_err()
            .code,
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
