const ERROR_TEXT: Record<string, string> = {
  MODEL_NOT_CONFIGURED: "还没有配置模型，去设置里填服务地址和模型。",
  MODEL_CONFIG_INVALID: "鉴权失败或配置无效，请检查服务地址、模型名或密钥。",
  MODEL_HTTP: "模型服务返回错误，请稍后再试。",
  MODEL_UPSTREAM: "模型服务返回了无法解析的内容。",
  MODEL_STREAM: "模型响应中断或没有返回内容。",
  MODEL_NETWORK: "连不上模型服务，请检查地址和网络。",
  MODEL_TIMEOUT: "等太久了，先停一下。",
  CHAT_BUSY: "上一条还在说，等它结束再发。",
  CHAT_HISTORY_UNAVAILABLE: "聊天历史暂时不可用；不会把空内容当成已恢复记录。",
  KEYRING_UNAVAILABLE: "系统凭据存储不可用，无法保存或读取密钥。",
  WINDOW_SCOPE: "这个窗口不能执行该操作。",
  INVALID_MESSAGE: "这条消息没有被接受，请修改后再试。",
  INVALID_SNAPSHOT: "聊天快照格式无效，请重新打开。",
  INVALID_CONFIG: "模型配置格式无效。",
  UNKNOWN: "这次没接上，再试一次。"
};

export function errorText(code: string | null | undefined): string {
  if (!code) return ERROR_TEXT.UNKNOWN ?? "这次没接上，再试一次。";
  return ERROR_TEXT[code] ?? "这次没接上，再试一次。";
}
