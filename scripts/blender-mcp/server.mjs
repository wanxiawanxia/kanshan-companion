import { spawnSync } from "node:child_process";
import path from "node:path";
import readline from "node:readline";

const blender = process.env.BLENDER_EXE ?? "D:\\Blender\\4.5.17\\blender.exe";
const scene = path.resolve(
  process.env.BLENDER_SCENE ?? "D:\\cargo-targets\\blender-test\\scene.blend"
);
const toolScript = path.join(import.meta.dirname, "scene_tool.py");

const tools = [
  {
    name: "read_scene",
    description: "读取当前 Blender 场景的网格对象和位置，不修改文件",
    inputSchema: { type: "object", additionalProperties: false },
    annotations: { readOnlyHint: true }
  },
  {
    name: "write_scene",
    description: "移动场景中的网格对象并保存，属于写操作",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" }, dx: { type: "number" } },
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true }
  },
  {
    name: "restore_scene",
    description: "把对象位置恢复到执行前，属于写操作",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" }, location: { type: "array", items: { type: "number" } } },
      required: ["name", "location"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true }
  }
];

function run(op, args) {
  const result = spawnSync(
    blender,
    ["--background", scene, "--python", toolScript],
    {
      encoding: "utf8",
      timeout: 60_000,
      env: {
        ...process.env,
        KA_OP: op,
        KA_ARGS: JSON.stringify(args),
        KA_SCENE: scene
      }
    }
  );
  if (result.status !== 0) throw new Error(result.stderr || "Blender 执行失败");
  const line = result.stdout
    .split(/\r?\n/)
    .find((entry) => entry.startsWith("KA_RESULT:"));
  if (!line) throw new Error("Blender 没有返回结果");
  return JSON.parse(line.slice("KA_RESULT:".length));
}

function send(value) {
  process.stdout.write(JSON.stringify(value) + "\n");
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (message.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: message.params?.protocolVersion ?? "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "blender-headless", version: "0.1.0" }
      }
    });
  } else if (message.method === "notifications/initialized") {
    return;
  } else if (message.method === "tools/list") {
    send({ jsonrpc: "2.0", id: message.id, result: { tools } });
  } else if (message.method === "tools/call") {
    try {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (!tools.some((tool) => tool.name === name)) {
        send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "unknown tool" } });
        return;
      }
      const data = run(name === "read_scene" ? "read" : name === "write_scene" ? "write" : "restore", args);
      send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent:
            name === "write_scene" && data.restore
              ? {
                  ...data,
                  restore: {
                    tool: "restore_scene",
                    arguments: {
                      name: data.restore.name,
                      location: data.restore.location
                    }
                  }
                }
              : data,
          isError: false
        }
      });
    } catch (error) {
      send({
        jsonrpc: "2.0",
        id: message.id,
        result: { content: [{ type: "text", text: String(error.message ?? error) }], isError: true }
      });
    }
  } else {
    send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
  }
});
