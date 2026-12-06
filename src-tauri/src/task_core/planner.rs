use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{repository::TaskRecord, TaskError, TaskResult};

pub const PLAN_SYSTEM_PROMPT: &str = "你是看山·共进的任务规划器。只输出一个 JSON 对象，格式为 {\"steps\":[{\"stepId\":\"step-1\",\"title\":\"...\",\"serverId\":\"服务ID\",\"tool\":\"工具名\",\"safety\":\"readOnly|write\",\"summary\":\"...\",\"arguments\":{}}]}。最多 8 步。只能使用用户提供的工具目录中的 serverId 和 tool；safety 必须与目录一致；只读步骤可以给 arguments 对象，写步骤 arguments 必须为 null。只规划，不执行工具，不声称已修改任何文件。不要输出 Markdown、解释或额外字段。";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlanStep {
    pub step_id: String,
    pub title: String,
    pub server_id: Option<String>,
    pub tool: Option<String>,
    pub safety: String,
    pub summary: String,
    pub arguments: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToolBinding {
    pub server_id: String,
    pub name: String,
    pub safety: String,
    pub input_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionPlan {
    pub task_id: String,
    pub source_client_message_id: String,
    pub steps: Vec<PlanStep>,
}

pub fn parse_model_plan(
    task: &TaskRecord,
    raw: &str,
    catalog: &[ToolBinding],
) -> TaskResult<ExecutionPlan> {
    let raw = raw.trim();
    let json_text = if let Some(inner) = raw
        .strip_prefix("```json")
        .and_then(|value| value.strip_suffix("```"))
    {
        inner.trim()
    } else if let Some(inner) = raw
        .strip_prefix("```")
        .and_then(|value| value.strip_suffix("```"))
    {
        inner.trim()
    } else {
        raw
    };
    let value: Value =
        serde_json::from_str(json_text).map_err(|_| TaskError::invalid_input())?;
    let steps = value
        .get("steps")
        .and_then(Value::as_array)
        .ok_or_else(TaskError::invalid_input)?;
    if steps.is_empty() || steps.len() > 8 {
        return Err(TaskError::invalid_input());
    }
    let mut parsed = Vec::with_capacity(steps.len());
    let mut ids = std::collections::HashSet::new();
    for step in steps {
        let step: PlanStep =
            serde_json::from_value(step.clone()).map_err(|_| TaskError::invalid_input())?;
        if step.step_id.trim().is_empty()
            || !ids.insert(step.step_id.clone())
            || step.title.trim().is_empty()
            || step.summary.trim().is_empty()
            || !matches!(step.safety.as_str(), "readOnly" | "write")
        {
            return Err(TaskError::invalid_input());
        }
        let server_id = step
            .server_id
            .as_deref()
            .ok_or_else(TaskError::invalid_input)?;
        let tool = step.tool.as_deref().ok_or_else(TaskError::invalid_input)?;
        let binding = catalog
            .iter()
            .find(|binding| binding.server_id == server_id && binding.name == tool)
            .ok_or_else(TaskError::invalid_input)?;
        if binding.safety != step.safety {
            return Err(TaskError::invalid_input());
        }
        if let Some(arguments) = &step.arguments {
            if step.safety == "write" || !arguments.is_object() {
                return Err(TaskError::invalid_input());
            }
            let size = serde_json::to_string(arguments)
                .map_err(|_| TaskError::invalid_input())?
                .len();
            if size > 4096 {
                return Err(TaskError::invalid_input());
            }
        }
        parsed.push(step);
    }
    Ok(ExecutionPlan {
        task_id: task.task_id.clone(),
        source_client_message_id: task.source_client_message_id.clone(),
        steps: parsed,
    })
}

#[cfg(test)]
pub fn mock_plan(task: &TaskRecord, source_text: &str) -> TaskResult<ExecutionPlan> {
    if source_text.trim().is_empty() {
        return Err(TaskError::invalid_input());
    }
    Ok(ExecutionPlan {
        task_id: task.task_id.clone(),
        source_client_message_id: task.source_client_message_id.clone(),
        steps: vec![
            PlanStep {
                step_id: "step-1".into(),
                title: "读取当前场景".into(),
                server_id: None,
                tool: Some("read_scene".into()),
                safety: "readOnly".into(),
                summary: "检查当前对象和场景状态，不修改文件".into(),
                arguments: None,
            },
            PlanStep {
                step_id: "step-2".into(),
                title: "按问题修改场景".into(),
                server_id: None,
                tool: Some("write_scene".into()),
                safety: "write".into(),
                summary: "生成修改步骤；执行前仍需逐次人工确认".into(),
                arguments: None,
            },
        ],
    })
}

#[cfg(test)]
mod tests {
    use super::{mock_plan, parse_model_plan, ToolBinding};
    use crate::task_core::repository::TaskRecord;
    use crate::task_core::status::TaskStatus;

    fn task() -> TaskRecord {
        TaskRecord {
            task_id: "task-1".into(),
            session_id: "main".into(),
            source_client_message_id: "message-1".into(),
            idempotency_key: "key".into(),
            attempt_id: "attempt-1".into(),
            module_id: None,
            module_version: Some("v1".into()),
            project_id: None,
            mode: "workbench".into(),
            status: TaskStatus::Queued,
            created_at: "1".into(),
            updated_at: "1".into(),
            row_version: 0,
        }
    }

    #[test]
    fn mock_plan_is_deterministic_and_marks_write_step() {
        let plan = mock_plan(&task(), "把立方体沿 X 轴复制 5 个").unwrap();
        assert_eq!(plan.steps.len(), 2);
        assert_eq!(plan.steps[0].safety, "readOnly");
        assert_eq!(plan.steps[1].safety, "write");
        assert_eq!(plan.steps[1].tool.as_deref(), Some("write_scene"));
    }

    #[test]
    fn mock_plan_rejects_empty_source() {
        assert!(mock_plan(&task(), "  ").is_err());
    }

    fn catalog() -> Vec<ToolBinding> {
        vec![
            ToolBinding {
                server_id: "mock".into(),
                name: "read_scene".into(),
                safety: "readOnly".into(),
                input_schema: serde_json::json!({"type": "object"}),
            },
            ToolBinding {
                server_id: "mock".into(),
                name: "write_scene".into(),
                safety: "write".into(),
                input_schema: serde_json::json!({"type": "object"}),
            },
        ]
    }

    #[test]
    fn parses_fenced_model_plan_and_overrides_identity() {
        let raw = r#"```json
        {"steps":[{"stepId":"s1","title":"读取场景","serverId":"mock","tool":"read_scene","safety":"readOnly","summary":"只读","arguments":{}},{"stepId":"s2","title":"写场景","serverId":"mock","tool":"write_scene","safety":"write","summary":"需确认","arguments":null}]}
        ```"#;
        let plan = parse_model_plan(&task(), raw, &catalog()).unwrap();
        assert_eq!(plan.task_id, "task-1");
        assert_eq!(plan.source_client_message_id, "message-1");
        assert_eq!(plan.steps.len(), 2);
        assert_eq!(plan.steps[1].safety, "write");
    }

    #[test]
    fn rejects_invalid_or_unbounded_model_plan() {
        assert!(parse_model_plan(&task(), "not json", &catalog()).is_err());
        let too_many = serde_json::json!({
            "steps": (0..9).map(|index| serde_json::json!({
                "stepId": format!("s{index}"),
                "title": "步骤",
                "serverId": "mock",
                "tool": "read_scene",
                "safety": "readOnly",
                "summary": "x",
                "arguments": {}
            })).collect::<Vec<_>>()
        });
        assert!(parse_model_plan(&task(), &too_many.to_string(), &catalog()).is_err());
        assert!(parse_model_plan(
            &task(),
            r#"{"steps":[{"stepId":"s1","title":"写","serverId":"mock","tool":"write_scene","safety":"write","summary":"x","arguments":{"value":"x"}}]}"#,
            &catalog()
        )
        .is_err());
    }
}
