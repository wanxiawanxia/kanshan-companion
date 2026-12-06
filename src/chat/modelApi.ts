import { invoke } from "@tauri-apps/api/core";

import {
  parseChatMessage,
  parseChatSnapshot,
  parseModelConfig,
  type ChatMessage,
  type ChatSnapshot,
  type ModelConfigView
} from "./protocol";

export class ChatApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ChatApiError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toChatApiError(error: unknown): ChatApiError {
  if (error instanceof ChatApiError) return error;
  if (isRecord(error) && typeof error.code === "string") {
    return new ChatApiError(
      error.code,
      typeof error.message === "string" ? error.message : "请求失败"
    );
  }
  return new ChatApiError("UNKNOWN", "请求失败");
}

async function guard<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw toChatApiError(error);
  }
}

export interface ChatSessionRecord {
  readonly sessionId: string;
  readonly updatedAt: string;
  readonly messageCount: number;
}

export async function listChatSessions(): Promise<readonly ChatSessionRecord[]> {
  return guard(async () => {
    const value = await invoke<unknown>("list_chat_sessions");
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (typeof item !== "object" || item === null) return [];
      const record = item as Record<string, unknown>;
      return typeof record.sessionId === "string"
        ? [{
            sessionId: record.sessionId,
            updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
            messageCount: typeof record.messageCount === "number" ? record.messageCount : 0
          }]
        : [];
    });
  });
}

export async function createChatSession(sessionId: string): Promise<void> {
  await guard(() => invoke("create_chat_session", { sessionId }));
}

export async function switchChatSession(sessionId: string): Promise<void> {
  await guard(() => invoke("switch_chat_session", { sessionId }));
}

export async function deleteChatSession(sessionId: string): Promise<void> {
  await guard(() => invoke("delete_chat_session", { sessionId }));
}

export async function getChatSnapshot(sessionId?: string): Promise<ChatSnapshot> {
  return guard(async () => {
    const snapshot = parseChatSnapshot(
      await invoke<unknown>("get_chat_snapshot", { sessionId })
    );
    if (!snapshot) {
      throw new ChatApiError("INVALID_SNAPSHOT", "聊天快照格式无效");
    }
    return snapshot;
  });
}

export async function sendMessage(input: {
  readonly sessionId: string;
  readonly clientMessageId: string;
  readonly text: string;
  readonly context?: string;
}): Promise<ChatMessage> {
  return guard(async () => {
    const message = parseChatMessage(await invoke<unknown>("send_message", input));
    if (!message) {
      throw new ChatApiError("INVALID_MESSAGE", "消息格式无效");
    }
    return message;
  });
}

export async function cancelChat(input: {
  readonly sessionId: string;
  readonly messageId: string;
}): Promise<void> {
  await guard(() => invoke<unknown>("cancel_chat", input));
}

export async function clearChatHistory(sessionId: string): Promise<void> {
  await guard(() => invoke<unknown>("clear_chat_history", { sessionId }));
}

export async function getModelConfig(): Promise<ModelConfigView> {
  return guard(async () => {
    const config = parseModelConfig(await invoke<unknown>("get_model_config"));
    if (!config) {
      throw new ChatApiError("INVALID_CONFIG", "模型配置格式无效");
    }
    return config;
  });
}

export async function saveModelConfig(input: {
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey?: string;
}): Promise<ModelConfigView> {
  return guard(async () => {
    const config = parseModelConfig(
      await invoke<unknown>("save_model_config", input)
    );
    if (!config) {
      throw new ChatApiError("INVALID_CONFIG", "模型配置格式无效");
    }
    return config;
  });
}

export async function clearModelApiKey(): Promise<ModelConfigView> {
  return guard(async () => {
    const config = parseModelConfig(
      await invoke<unknown>("clear_model_api_key")
    );
    if (!config) {
      throw new ChatApiError("INVALID_CONFIG", "模型配置格式无效");
    }
    return config;
  });
}

export async function testModelConnection(): Promise<void> {
  await guard(() => invoke<unknown>("test_model_connection"));
}
