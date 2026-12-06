import { describe, expect, it } from "vitest";

import {
  parseMcpServerStatus,
  parseMcpToolOutput,
  parseMcpToolView,
  parseMcpWriteOutcome,
  parseMcpWritePreview
} from "../src/mcp/protocol";

describe("MCP read-only protocol", () => {
  it("parses server status and rejects malformed fields", () => {
    const status = {
      id: "mock",
      name: "Mock",
      server_name: "t7-mock",
      server_version: "0.1.0",
      protocol_version: "2025-11-25",
      enabled: true,
      tool_count: 10
    };
    expect(parseMcpServerStatus(status)?.tool_count).toBe(10);
    expect(parseMcpServerStatus({ ...status, enabled: "yes" })).toBeNull();
  });

  it("parses read-only and write tool declarations without hiding write status", () => {
    const tool = {
      name: "read_scene",
      title: null,
      description: null,
      input_schema: { type: "object" },
      output_schema: null,
      destructive_hint: false,
      safety: "ReadOnly"
    };
    expect(parseMcpToolView(tool)?.safety).toBe("ReadOnly");
    expect(parseMcpToolView({ ...tool, safety: "Write" })?.safety).toBe("Write");
    expect(parseMcpToolView({ ...tool, safety: "Unknown" })).toBeNull();
  });

  it("parses write preview and keeps operation identity", () => {
    const preview = {
      operationId: "mcp-op-1",
      serverId: "mock",
      tool: "write_scene",
      summary: "write_scene · 1 个参数",
      impact: "可能破坏现有内容",
      arguments: [{ name: "value", value_type: "string" }],
      expiresAtMs: 1000
    };
    expect(parseMcpWritePreview(preview)?.operationId).toBe("mcp-op-1");
    expect(parseMcpWritePreview({ ...preview, arguments: [{}] })).toBeNull();
  });

  it("parses write outcome with before/after and restore availability", () => {
    const outcome = {
      output: {
        server_id: "mock",
        tool: "write_scene",
        fetched_at_ms: 1,
        content_text: "written",
        structured_content: null,
        is_error: false
      },
      before: { value: "" },
      after: { value: "x" },
      restore_available: true
    };
    expect(parseMcpWriteOutcome(outcome)?.restore_available).toBe(true);
    expect(parseMcpWriteOutcome({ ...outcome, restore_available: "yes" })).toBeNull();
  });

  it("parses tool output as untrusted data", () => {
    const output = {
      server_id: "mock",
      tool: "read_scene",
      fetched_at_ms: 1,
      content_text: "<script>alert(1)</script>",
      structured_content: null,
      is_error: false
    };
    expect(parseMcpToolOutput(output)?.content_text).toContain("<script>");
    expect(parseMcpToolOutput({ ...output, is_error: "no" })).toBeNull();
  });
});
