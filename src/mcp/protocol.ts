export type McpToolSafety = "ReadOnly" | "Write";

export interface McpWriteOutcome {
  readonly output: McpToolOutput;
  readonly before: unknown;
  readonly after: unknown;
  readonly restore_available: boolean;
}

export interface McpWritePreview {
  readonly operationId: string;
  readonly serverId: string;
  readonly tool: string;
  readonly summary: string;
  readonly impact: string;
  readonly arguments: readonly { readonly name: string; readonly value_type: string }[];
  readonly expiresAtMs: number;
}

export interface McpServerStatus {
  readonly id: string;
  readonly name: string;
  readonly server_name: string | null;
  readonly server_version: string | null;
  readonly protocol_version: string | null;
  readonly enabled: boolean;
  readonly tool_count: number;
}

export interface McpToolView {
  readonly name: string;
  readonly title: string | null;
  readonly description: string | null;
  readonly input_schema: unknown;
  readonly output_schema: unknown;
  readonly destructive_hint: boolean;
  readonly safety: McpToolSafety;
}

export interface McpToolOutput {
  readonly server_id: string;
  readonly tool: string;
  readonly fetched_at_ms: number;
  readonly content_text: string;
  readonly structured_content: unknown;
  readonly is_error: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === "string" ? value : undefined;
}

export function parseMcpServerStatus(value: unknown): McpServerStatus | null {
  if (!isRecord(value)) return null;
  const serverName = nullableString(value.server_name);
  const serverVersion = nullableString(value.server_version);
  const protocolVersion = nullableString(value.protocol_version);
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    serverName === undefined ||
    serverVersion === undefined ||
    protocolVersion === undefined ||
    typeof value.enabled !== "boolean" ||
    typeof value.tool_count !== "number"
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    server_name: serverName,
    server_version: serverVersion,
    protocol_version: protocolVersion,
    enabled: value.enabled,
    tool_count: value.tool_count
  };
}

export function parseMcpToolView(value: unknown): McpToolView | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.name !== "string" ||
    value.title !== null && typeof value.title !== "string" ||
    value.description !== null && typeof value.description !== "string" ||
    !("input_schema" in value) ||
    !("output_schema" in value) ||
    typeof value.destructive_hint !== "boolean" ||
    (value.safety !== "ReadOnly" && value.safety !== "Write")
  ) {
    return null;
  }
  return {
    name: value.name,
    title: value.title as string | null,
    description: value.description as string | null,
    input_schema: value.input_schema,
    output_schema: value.output_schema,
    destructive_hint: value.destructive_hint,
    safety: value.safety
  };
}

export function parseMcpWriteOutcome(value: unknown): McpWriteOutcome | null {
  if (!isRecord(value) || !("before" in value) || !("after" in value)) return null;
  const output = parseMcpToolOutput(value.output);
  if (!output || typeof value.restore_available !== "boolean") return null;
  return {
    output,
    before: value.before,
    after: value.after,
    restore_available: value.restore_available
  };
}

export function parseMcpWritePreview(value: unknown): McpWritePreview | null {
  if (
    !isRecord(value) ||
    typeof value.operationId !== "string" ||
    typeof value.serverId !== "string" ||
    typeof value.tool !== "string" ||
    typeof value.summary !== "string" ||
    typeof value.impact !== "string" ||
    !Array.isArray(value.arguments) ||
    typeof value.expiresAtMs !== "number"
  ) {
    return null;
  }
  const argumentsPreview = value.arguments.map((argument) => {
    if (!isRecord(argument) || typeof argument.name !== "string" || typeof argument.value_type !== "string") {
      return null;
    }
    return { name: argument.name, value_type: argument.value_type };
  });
  if (argumentsPreview.some((argument) => argument === null)) return null;
  return {
    operationId: value.operationId,
    serverId: value.serverId,
    tool: value.tool,
    summary: value.summary,
    impact: value.impact,
    arguments: argumentsPreview as McpWritePreview["arguments"],
    expiresAtMs: value.expiresAtMs
  };
}

export function parseMcpToolOutput(value: unknown): McpToolOutput | null {
  if (
    !isRecord(value) ||
    typeof value.server_id !== "string" ||
    typeof value.tool !== "string" ||
    typeof value.fetched_at_ms !== "number" ||
    typeof value.content_text !== "string" ||
    !("structured_content" in value) ||
    typeof value.is_error !== "boolean"
  ) {
    return null;
  }
  return {
    server_id: value.server_id,
    tool: value.tool,
    fetched_at_ms: value.fetched_at_ms,
    content_text: value.content_text,
    structured_content: value.structured_content,
    is_error: value.is_error
  };
}
