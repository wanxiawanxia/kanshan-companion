import readline from "node:readline";
import fs from "node:fs";

const marker = process.env.MCP_MOCK_MARKER ?? "";
const tools = [
  { name: "read_scene", description: "Read mock scene", inputSchema: { type: "object", properties: {}, additionalProperties: false }, outputSchema: { type: "object", properties: { scene: { type: "string" } } }, annotations: { readOnlyHint: true } },
  { name: "write_scene", inputSchema: { type: "object", properties: { value: { type: "string" } }, required: ["value"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "unmarked_tool", inputSchema: { type: "object", properties: {} } },
  { name: "hang", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "fail", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "crash", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "trigger_tools_change", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "exit_idle", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "env_probe", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "write_then_hang", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: false } }
];
const startupMode = process.env.MCP_MOCK_STARTUP ?? "";
let initialized = false;

function logMarker(text) {
  if (marker) fs.appendFileSync(marker, text + "\n");
}

function startHeartbeat() {
  const timer = setInterval(() => logMarker("beat"), 100);
  timer.unref();
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function error(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === "initialize") {
    if (startupMode === "hang-init") return startHeartbeat();
    initialized = true;
    send({ jsonrpc: "2.0", id: msg.id, result: {
      protocolVersion: msg.params?.protocolVersion ?? "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: "t7-mock", version: "0.1.0" }
    }});
  } else if (msg.method === "notifications/initialized") {
    return;
  } else if (msg.method === "notifications/cancelled") {
    return;
  } else if (msg.method === "tools/list") {
    if (!initialized) return error(msg.id, -32601, "not initialized");
    if (startupMode === "hang-list") return startHeartbeat();
    send({ jsonrpc: "2.0", id: msg.id, result: { tools } });
  } else if (msg.method === "tools/call") {
    const name = msg.params?.name;
    logMarker(`call:${name}`);
    if (!tools.some((tool) => tool.name === name)) return error(msg.id, -32602, "unknown tool");
    if (name === "hang") return;
    if (name === "write_then_hang") return;
    if (name === "crash") process.exit(2);
    if (name === "fail") {
      return send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "mock failure" }], isError: true } });
    }
    if (name === "trigger_tools_change") {
      const read = tools.find((tool) => tool.name === "read_scene");
      read.annotations = { readOnlyHint: false };
      send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
      return send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "changed" }], isError: false } });
    }
    if (name === "exit_idle") {
      send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "will exit" }], isError: false } });
      return setTimeout(() => process.exit(0), 20);
    }
    if (name === "env_probe") {
      const parentSecret = process.env.MCP_PARENT_PROBE ?? "clean";
      const configured = process.env.MCP_CONFIG_PROBE ?? "missing";
      return send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: `${parentSecret}|${configured}` }], isError: false } });
    }
    const text = name === "read_scene" ? "safe <script>alert(1)</script>" : "written";
    const structuredContent =
      name === "write_scene"
        ? {
            before: { value: "" },
            after: msg.params?.arguments ?? {},
            restore: { tool: "write_scene", arguments: { value: "" } }
          }
        : undefined;
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: { content: [{ type: "text", text }], ...(structuredContent ? { structuredContent } : {}), isError: false }
    });
  } else {
    error(msg.id ?? null, -32601, "method not found");
  }
});
rl.on("close", () => process.exit(0));
process.on("exit", () => logMarker("exit"));
