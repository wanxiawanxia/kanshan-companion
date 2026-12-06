import fs from "node:fs";
import { chromium } from "@playwright/test";

/**
 * 安装版验收脚本：通过 CDP 连接已安装并启动的应用（需带
 * WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 启动），
 * 走完首启、记忆、反馈文本、模型对话与布局断言。
 *
 * 用法：node scripts/verify-install.mjs fresh|restart
 * 环境变量：CDP_URL、MOCK_OPENAI_BASE、MOCK_OPENAI_LOG（可选，用于断言请求体含记忆）
 */

const CDP = process.env.CDP_URL ?? "http://127.0.0.1:9222";
const MOCK_BASE = process.env.MOCK_OPENAI_BASE ?? "http://127.0.0.1:47821/v1";
const MODEL = "mock-model";
const MOCK_LOG = process.env.MOCK_OPENAI_LOG ?? "";
const phase = process.argv[2] ?? "fresh";

function log(message) {
  process.stdout.write(`${message}\n`);
}

function assert(condition, label) {
  if (!condition) {
    throw new Error(`verify-install failed: ${label}`);
  }
  log(`PASS ${label}`);
}

async function findPage(pages, marker) {
  for (const page of pages) {
    try {
      if ((await page.locator(marker).count()) > 0) return page;
    } catch {
      // 页面可能仍在加载，继续找。
    }
  }
  return null;
}

async function waitForPage(pages, marker, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await findPage(pages, marker);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

/** 左栏内任何元素都不得超出左栏右边界，也不得与右侧详情重叠。 */
async function layoutIssues(page) {
  return page.evaluate(() => {
    const left = document.querySelector(".tool-left");
    const detail = document.querySelector(".tool-detail");
    if (!left || !detail) return ["缺少左栏或详情面板"];
    const leftBox = left.getBoundingClientRect();
    const detailBox = detail.getBoundingClientRect();
    const issues = [];
    for (const node of left.querySelectorAll("*")) {
      const box = node.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      if (box.right > leftBox.right + 0.5) {
        issues.push(
          `${node.tagName}.${String(node.className).slice(0, 40)} right=${Math.round(box.right)} > 左栏 ${Math.round(leftBox.right)}`
        );
      }
    }
    if (left.scrollWidth > left.clientWidth + 0.5) {
      issues.push(`左栏横向溢出 scrollWidth=${left.scrollWidth} clientWidth=${left.clientWidth}`);
    }
    const ask = document.querySelector(".tool-ask");
    if (ask) {
      const askBox = ask.getBoundingClientRect();
      if (askBox.right > detailBox.left + 0.5) {
        issues.push(
          `提问区 right=${Math.round(askBox.right)} 越过详情 left=${Math.round(detailBox.left)}`
        );
      }
    }
    return issues;
  });
}

const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];

const companion = await waitForPage(context.pages(), ".companion");
assert(Boolean(companion), "找到角色窗");
await companion.locator(".companion").click();
const bubble = await waitForPage(context.pages(), ".bubble-card");
assert(Boolean(bubble), "单击角色后出现气泡窗");
await bubble.getByRole("button", { name: /到工作台继续/ }).click();
const workbench = await waitForPage(context.pages(), ".tool-shell");
assert(Boolean(workbench), "气泡入口打开工作台");

const pageErrors = [];
const consoleErrors = [];
const externalRequests = [];
for (const page of [companion, bubble, workbench]) {
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("request", (request) => {
    try {
      const host = new URL(request.url()).hostname;
      if (!["localhost", "127.0.0.1", "ipc.localhost", "tauri.localhost"].includes(host)) {
        externalRequests.push(request.url());
      }
    } catch {
      // 非 http(s) 请求（如 ipc:）不计入。
    }
  });
}

await workbench.waitForSelector(".tool-items li");
assert((await workbench.locator(".tool-items li").count()) === 3, "三条快照经验");

if (phase === "restart") {
  await workbench.waitForFunction(
    () =>
      document.querySelector(".tool-thread")?.textContent?.includes("Blender 里沿 X 轴复制"),
    null,
    { timeout: 20000 }
  );
  const restoredThread = await workbench.locator(".tool-thread").innerText();
  assert(restoredThread.includes("Blender 里沿 X 轴复制"), "重启后恢复用户消息");
  assert(restoredThread.includes("回答"), "重启后恢复助手终态消息");
  assert(
    (await workbench.locator(".tool-onboarding").count()) === 0,
    "重启后不再显示首启"
  );
  await workbench.getByRole("tab", { name: "已实践" }).click();
  assert(
    (await workbench.locator(".tool-items li").count()) === 1,
    "重启后恢复实践记录"
  );
  assert(
    (await workbench.locator(".tool-detail").innerText()).includes("1 条本地实践"),
    "重启后实践详情可读取"
  );
  await workbench.getByRole("tab", { name: "全部" }).click();
  assert(
    (await workbench.getByLabel("反馈文本").count()) === 0,
    "重启后不恢复反馈文本"
  );
  await workbench.getByRole("button", { name: "设置", exact: true }).click();
  await workbench.waitForSelector(".tool-drawer");
  const memoryText = await workbench.locator(".tool-drawer").innerText();
  assert(memoryText.includes("已确认 2 条"), "重启后恢复两条已确认记忆");
  assert(memoryText.includes("待确认 0 条"), "重启后不恢复待确认候选");
  assert(memoryText.includes("平时折腾：Blender"), "重启后记忆内容仍在");
  await workbench.keyboard.press("Escape");
  const issues = await layoutIssues(workbench);
  assert(issues.length === 0, `重启后左栏无溢出（${issues.join(" / ") || "无"}）`);
  assert(pageErrors.length === 0, `无页面运行错误（${pageErrors.length}）`);
  assert(externalRequests.length === 0, `无外部网络请求（${externalRequests.length}）`);
  log("verify-install restart PASS");
  process.exit(0);
}

await workbench.waitForSelector(".tool-onboarding");
const onboardingText = await workbench.locator(".tool-onboarding").innerText();
assert(onboardingText.length > 0, "安装版首启面板出现");
assert(!/模型|密钥|Key|Agent|MCP/.test(onboardingText), "首启文案不含技术术语");
await workbench.getByRole("button", { name: "下一步", exact: true }).click();
assert(
  (await workbench.locator(".tool-onboarding-options button").count()) === 4,
  "首启兴趣四个选项"
);
await workbench.getByRole("button", { name: "Blender", exact: true }).click();
assert(
  (await workbench.locator(".tool-onboarding-recommend").count()) === 0,
  "只有草稿桌时不推荐圆桌"
);
const ask = workbench.getByLabel("提问或搜索经验");
await workbench.locator(".tool-onboarding button", { hasText: "先做哪一步" }).click();
assert((await ask.inputValue()).includes("先做哪一步"), "示例问题只填入提问框");
assert((await workbench.locator(".tool-msg").count()) === 0, "示例问题不自动发送");
await ask.fill("");
await workbench.getByRole("button", { name: "完成", exact: true }).click();
assert(
  (await workbench.locator(".tool-onboarding").count()) === 0,
  "首启完成后面板消失"
);
assert(
  (await workbench.locator(".tool-memory-strip").innerText()).includes("1 条记忆待确认"),
  "首启兴趣生成一条待确认候选"
);

await workbench.getByRole("button", { name: "我试过", exact: true }).click();
await workbench.getByLabel("环境").fill("Blender 4.3");
await workbench.getByLabel("成本").fill("约 2 分钟");
await workbench.getByRole("checkbox").check();
await workbench.getByRole("button", { name: "保存实践", exact: true }).click();
assert(
  (await workbench.locator(".tool-detail").innerText()).includes("1 条本地实践"),
  "实践记录已保存"
);
assert(
  (await workbench.locator(".tool-memory-strip").innerText()).includes("2 条记忆待确认"),
  "实践记录生成第二条待确认候选"
);

await workbench.getByRole("button", { name: "生成反馈文本", exact: true }).click();
const feedback = await workbench.getByLabel("反馈文本").inputValue();
for (const field of ["做法：", "结果：", "条件：", "环境：", "成本：", "作者：", "原文："]) {
  assert(feedback.includes(field), `反馈文本包含 ${field}`);
}
assert(feedback.includes("看山整理，请核对后发布"), "反馈文本含整理声明");
assert(
  (await workbench.locator(".tool-feedback").innerText()).includes("不自动发布"),
  "反馈文本区写明不自动发布"
);
await workbench.getByRole("button", { name: "复制反馈文本", exact: true }).click();
let clipboardOk = false;
try {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const clipboard = await workbench.evaluate(() => navigator.clipboard.readText());
  clipboardOk = clipboard.includes("看山整理，请核对后发布");
} catch {
  clipboardOk = false;
}
if (clipboardOk) {
  log("PASS 复制反馈文本写入剪贴板");
} else {
  const notice = await workbench.locator(".tool-detail").innerText();
  assert(
    notice.includes("已复制反馈文本"),
    "复制反馈文本给出成功提示（剪贴板读取受限时以提示为准）"
  );
}

await workbench.getByRole("button", { name: "设置", exact: true }).click();
await workbench.waitForSelector(".tool-drawer");
const drawerText = await workbench.locator(".tool-drawer").innerText();
assert(drawerText.includes("v0.1."), "设置里的版本文案可见");
assert(
  drawerText.includes("待确认 2 条") && drawerText.includes("已确认 0 条"),
  "记忆区显示待确认与已确认数量"
);
await workbench.getByRole("button", { name: "确认", exact: true }).first().click();
assert(
  (await workbench.locator(".tool-drawer").innerText()).includes("已确认 1 条"),
  "确认第一条候选"
);
await workbench.getByRole("button", { name: "确认", exact: true }).first().click();
assert(
  (await workbench.locator(".tool-drawer").innerText()).includes("已确认 2 条"),
  "确认第二条候选"
);

await workbench.locator('.tool-drawer input[type="url"]').fill(MOCK_BASE);
await workbench.locator('.tool-drawer input[type="text"]').fill(MODEL);
await workbench.locator('.tool-drawer input[type="password"]').fill("test-key");
await workbench.getByRole("button", { name: "保存", exact: true }).click();
await workbench.waitForFunction(
  () => document.querySelector(".tool-drawer")?.innerText.includes("已保存"),
  null,
  { timeout: 15000 }
);
await workbench.getByRole("button", { name: "测试", exact: true }).click();
await workbench.waitForFunction(
  () => document.querySelector(".tool-drawer")?.innerText.includes("鉴权连通"),
  null,
  { timeout: 20000 }
);
log("PASS 安装版保存模型并测试连接");
await workbench.keyboard.press("Escape");

assert(
  (await workbench.locator(".tool-memory-basis").count()) === 0,
  "未提问时不显示依据条"
);

await ask.fill("Blender 里沿 X 轴复制 5 个，间距 2，怎么做");
await workbench.getByRole("button", { name: "让看山处理", exact: true }).click();
await workbench.waitForFunction(
  () => document.querySelector(".tool-thread")?.innerText.includes("回答"),
  null,
  { timeout: 20000 }
);
const basisItems = await workbench.locator(".tool-memory-basis .tool-memory-item").count();
assert(basisItems >= 1, `提问后显示记忆依据条（${basisItems} 条）`);
const basisText = await workbench.locator(".tool-memory-basis").innerText();
assert(basisText.includes("平时折腾：Blender"), "依据条含首启兴趣记忆");
if (MOCK_LOG.length > 0) {
  const mockLog = fs.existsSync(MOCK_LOG) ? fs.readFileSync(MOCK_LOG, "utf8") : "";
  assert(mockLog.includes("平时折腾：Blender"), "模型请求体包含已确认记忆");
}

const afterAsk = await layoutIssues(workbench);
assert(
  afterAsk.length === 0,
  `依据条与对话消息不溢出左栏、不覆盖详情（${afterAsk.join(" / ") || "无"}）`
);

const before = await workbench.locator(".tool-memory-basis .tool-memory-item").count();
await workbench
  .locator(".tool-memory-basis .tool-memory-item", { hasText: "平时折腾：Blender" })
  .getByRole("button", { name: "仅本次忽略", exact: true })
  .click();
await workbench.waitForFunction(
  (count) => document.querySelectorAll(".tool-memory-basis .tool-memory-item").length < count,
  before,
  { timeout: 10000 }
);
log("PASS 仅本次忽略后依据条减少");

await workbench.getByRole("button", { name: "设置", exact: true }).click();
await workbench.waitForSelector(".tool-drawer");
await workbench.getByRole("button", { name: "清除 Key", exact: true }).click();
await workbench.waitForFunction(
  () => document.querySelector(".tool-drawer")?.innerText.includes("密钥已清除"),
  null,
  { timeout: 15000 }
);
log("PASS 清除测试密钥");
await workbench.keyboard.press("Escape");

assert(pageErrors.length === 0, `无页面运行错误（${pageErrors.length}）`);
assert(consoleErrors.length === 0, `无控制台错误（${consoleErrors.length}）`);
assert(externalRequests.length === 0, `无外部网络请求（${externalRequests.length}）`);

log("verify-install fresh PASS");
process.exit(0);
