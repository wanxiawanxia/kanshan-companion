use serde::{Deserialize, Serialize};

use super::{repository::TaskRecord, TaskError, TaskResult};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlanStep {
    pub step_id: String,
    pub title: String,
    pub tool: Option<String>,
    pub safety: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionPlan {
    pub task_id: String,
    pub source_client_message_id: String,
    pub steps: Vec<PlanStep>,
}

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
                tool: Some("read_scene".into()),
                safety: "readOnly".into(),
                summary: "检查当前对象和场景状态，不修改文件".into(),
            },
            PlanStep {
                step_id: "step-2".into(),
                title: "按问题修改场景".into(),
                tool: Some("write_scene".into()),
                safety: "write".into(),
                summary: "生成修改步骤；执行前仍需逐次人工确认".into(),
            },
        ],
    })
}

#[cfg(test)]
mod tests {
    use super::mock_plan;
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
}
