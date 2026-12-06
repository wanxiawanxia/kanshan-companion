import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";

process.noDeprecation = true;
let PORT = 0;
let BASE = "";
const PNPM = "pnpm";
const WINDOWS_SHELL = process.platform === "win32";

function log(message) {
  process.stdout.write(`${message}\n`);
}

function assert(condition, label) {
  if (!condition) {
    throw new Error(`E2E assertion failed: ${label}`);
  }
  log(`PASS ${label}`);
}

function chromiumCandidates() {
  const roots = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    path.join(os.homedir(), "AppData", "Local", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright")
  ].filter((value) => typeof value === "string" && value.length > 0);
  const candidates = [];
  for (const root of roots) {
    if (root.endsWith(".exe") && fs.existsSync(root)) {
      candidates.push(root);
      continue;
    }
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root).sort().reverse()) {
      if (!entry.startsWith("chromium-")) continue;
      for (const relative of [
        ["chrome-win64", "chrome.exe"],
        ["chrome-win", "chrome.exe"],
        ["chrome-linux", "chrome"],
        ["chrome-mac", "Chromium.app/Contents/MacOS/Chromium"]
      ]) {
        const candidate = path.join(root, entry, ...relative);
        if (fs.existsSync(candidate)) candidates.push(candidate);
      }
    }
  }
  return candidates;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch {
    const executablePath = chromiumCandidates()[0];
    if (!executablePath) {
      throw new Error("找不到 Playwright Chromium，请设置 PLAYWRIGHT_CHROMIUM_EXECUTABLE");
    }
    return chromium.launch({ headless: true, executablePath });
  }
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (!address || typeof address === "string") {
        probe.close(() => reject(new Error("无法分配 E2E 端口")));
        return;
      }
      const port = address.port;
      probe.close((error) => {
        if (error) reject(error);
        else resolve(port);
      });
    });
  });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://localhost:${PORT}`);
      if (response.ok) return;
    } catch {
      // 服务尚未就绪，继续轮询。
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("vite preview 在 15 秒内未就绪");
}

function stopServer(server) {
  if (!server.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    server.kill("SIGTERM");
  }
}

async function noOverflow(page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
}

/** 左栏内任何元素都不得超出左栏右边界，提问区也不得越过详情左边界。 */
async function leftColumnIssues(page) {
  return page.evaluate(() => {
    const left =
      document.querySelector(".experience-rail") ??
      document.querySelector(".tool-left");
    const detail = document.querySelector(".tool-detail");
    if (!left || !detail) return [];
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
      issues.push(`左栏横向溢出 ${left.scrollWidth}/${left.clientWidth}`);
    }
    const ask = document.querySelector(".tool-ask");
    if (ask && ask.getBoundingClientRect().right > detailBox.left + 0.5) {
      issues.push("提问区越过详情左边界");
    }
    return issues;
  });
}

async function activeLabel(page) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const label = await page.evaluate(
      () => document.activeElement?.getAttribute("aria-label") ?? null
    );
    if (label) return label;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
}

let server;
let browser;
try {
  PORT = await findFreePort();
  BASE = `http://localhost:${PORT}/?view=workbench`;
  log(`E2E 使用空闲端口 ${PORT}`);
  execFileSync(PNPM, ["build"], { stdio: "inherit", shell: WINDOWS_SHELL });
  server = spawn(
    PNPM,
    ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", detached: false, shell: WINDOWS_SHELL }
  );
  await waitForServer();
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 } });
  const pageErrors = [];
  const externalRequests = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (!["localhost", "127.0.0.1"].includes(host)) externalRequests.push(request.url());
  });
  page.on("dialog", (dialog) => {
    void dialog.accept();
  });

  await page.goto(BASE);
  await page.waitForSelector(".tool-shell");
  await page.waitForSelector(".tool-ask");

  const initial = await page.locator("body").innerText();
  assert((await page.locator(".tool-stages li").count()) === 4, "闭环阶段条四项");
  assert(!initial.includes("本地、可删"), "无旧版说明文案");
  assert(!initial.includes("只呈现与你确认过的项目"), "无门户文案");
  assert((await page.locator(".page-desc").count()) === 0, "无说明块");
  assert(initial.includes("未配置模型"), "模型状态可见");
  await page.waitForFunction(() =>
    document.querySelector(".tool-task")?.textContent?.includes("任务持久化暂不可用")
  );
  assert(
    (await page.locator(".tool-task").innerText()).includes("深度任务"),
    "任务面板如实说明任务持久化不可用"
  );

  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.waitForSelector(".tool-items li");
  assert((await page.locator(".tool-items li").count()) === 3, "三条快照经验");
  const titles = await page.locator(".tool-item-title").allInnerTexts();
  assert(
    titles.includes("Blender快捷键") && !titles.includes("常用键："),
    "列表标题取来源标题"
  );
  assert(
    (await page.locator(".tool-detail").innerText()).includes("这桌暂无分歧"),
    "无分歧时明写暂无分歧"
  );
  await page.getByRole("button", { name: "提问", exact: true }).click();

  await page.waitForSelector(".tool-onboarding");
  const onboardingText = await page.locator(".tool-onboarding").innerText();
  assert(onboardingText.length > 0, "首启面板出现");
  assert(
    !/模型|密钥|Key|Agent|MCP/.test(onboardingText),
    "首启文案不含技术术语"
  );
  await page.setViewportSize({ width: 960, height: 700 });
  assert(!(await noOverflow(page)), "首启面板打开时 960 宽无横向溢出");
  const onboardingIssues = await leftColumnIssues(page);
  assert(
    onboardingIssues.length === 0,
    `首启面板打开时左栏无溢出（${onboardingIssues.join(" / ") || "无"}）`
  );
  await page.setViewportSize({ width: 1180, height: 760 });

  await page.getByRole("button", { name: "下一步", exact: true }).click();
  assert(
    (await page.locator(".tool-onboarding-options button").count()) === 4,
    "首启兴趣四个选项"
  );
  await page.getByRole("button", { name: "Blender", exact: true }).click();
  assert(
    (await page.locator(".tool-onboarding-recommend").count()) === 0,
    "只有草稿桌时不推荐圆桌"
  );
  await page
    .locator(".tool-onboarding button", { hasText: "先做哪一步" })
    .click();
  const ask = page.getByLabel("提问内容", { exact: true });
  assert(
    (await ask.inputValue()).includes("先做哪一步"),
    "示例问题只填入提问框"
  );
  assert((await page.locator(".tool-msg").count()) === 0, "示例问题不自动发送");
  await ask.fill("");

  await page.getByRole("button", { name: "完成", exact: true }).click();
  assert(
    (await page.locator(".tool-onboarding").count()) === 0,
    "首启完成后面板消失"
  );
  assert(
    (await page.locator(".ask-secondary").innerText()).includes("记忆待确认"),
    "首启兴趣生成待确认记忆提示"
  );

  assert(
    (await page.locator(".ask-index-row").count()) > 0,
    "提问页显示最近经验"
  );
  await page.locator(".ask-index-row").first().click();
  await page.waitForSelector(".tool-detail");
  assert(
    (await page.locator(".tool-items li").count()) > 0,
    "点最近经验后经验页列表非空"
  );
  assert(
    (await page.locator(".tool-detail").innerText()).length > 20,
    "点最近经验后详情正常渲染"
  );
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.waitForSelector(".tool-items li");
  const listCountBefore = await page.locator(".tool-items li").count();
  await page.locator(".tool-items li").nth(0).click();
  const detailBefore = await page.locator(".tool-detail").innerText();
  await page.getByRole("button", { name: "提问", exact: true }).click();
  await ask.fill("64球");
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.waitForSelector(".tool-items li");
  assert(
    (await page.locator(".tool-items li").count()) === listCountBefore,
    "提问框内容不再过滤经验列表"
  );
  assert(
    (await page.locator(".tool-detail").innerText()) === detailBefore,
    "提问输入不改变经验页选中项"
  );
  await page.getByRole("button", { name: "提问", exact: true }).click();
  await ask.fill("");
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.waitForSelector(".tool-items li");
  assert(
    (await page.locator(".tool-detail").innerText()) === detailBefore,
    "清空提问后经验页选中项保持"
  );
  await page.locator(".tool-items li").nth(0).click();

  await page.getByRole("button", { name: "确认圆桌", exact: true }).click();
  assert(
    (await page.locator(".tool-detail").innerText()).includes("已确认圆桌"),
    "确认圆桌后状态更新"
  );
  await page.getByRole("button", { name: "收藏", exact: true }).click();
  assert(
    (await page.locator(".tool-detail").innerText()).includes("取消收藏"),
    "收藏后按钮可取消"
  );

  await page.getByRole("button", { name: "采纳", exact: true }).click();
  assert(
    (await page.locator(".tool-detail").innerText()).includes("取消采纳"),
    "采纳后按钮可取消"
  );
  await page.getByRole("tab", { name: "已采纳" }).click();
  assert((await page.locator(".tool-items li").count()) === 1, "已采纳筛选一条");
  await page.getByRole("tab", { name: "全部" }).click();

  await page.getByRole("button", { name: "我试过", exact: true }).click();
  await page.getByLabel("环境").fill("Blender 4.3");
  await page.getByLabel("成本").fill("约 2 分钟");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "保存实践", exact: true }).click();
  const practiceText = await page.locator(".practice-page").innerText();
  assert(practiceText.includes("用户自报"), "实践记录明确标注用户自报");
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.getByRole("tab", { name: "已实践" }).click();
  assert((await page.locator(".tool-items li").count()) === 1, "已实践筛选一条");
  await page.getByRole("tab", { name: "全部" }).click();

  await page.getByRole("button", { name: "回流", exact: true }).click();
  await page.getByRole("tab", { name: "回答草稿" }).click();
  await page.getByRole("button", { name: "生成回答草稿", exact: true }).click();
  const draft = await page.getByLabel("回答草稿").inputValue();
  for (const heading of ["问题", "背景", "已尝试", "做法", "结果", "引用来源"]) {
    assert(draft.includes(`## ${heading}`), `草稿包含 ${heading}`);
  }
  assert(draft.includes("看山整理，请核对后发布"), "草稿含免责声明");
  assert(
    (await page.locator(".tool-stages li.on button").innerText()) === "回流",
    "阶段推进到回流"
  );

  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.locator(".tool-items li").nth(1).locator("button").click();
  await page.getByRole("button", { name: "回流", exact: true }).click();
  await page.getByRole("tab", { name: "回答草稿" }).click();
  assert((await page.getByLabel("回答草稿").count()) === 0, "切换经验后不显示另一张经验的草稿");
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.locator(".tool-items li").nth(0).locator("button").click();
  await page.getByRole("button", { name: "回流", exact: true }).click();
  await page.getByRole("tab", { name: "回答草稿" }).click();
  assert((await page.getByLabel("回答草稿").inputValue()) === draft, "返回原经验恢复其独立草稿");

  await page.getByRole("tab", { name: "反馈文本" }).click();
  await page.getByRole("button", { name: "生成反馈文本", exact: true }).click();
  const feedback = await page.getByLabel("反馈文本").inputValue();
  for (const field of ["做法：", "结果：", "条件：", "环境：", "成本：", "作者：", "原文："]) {
    assert(feedback.includes(field), `反馈文本包含 ${field}`);
  }
  assert(
    feedback.includes("看山整理，请核对后发布"),
    "反馈文本含整理声明"
  );
  assert(
    (await page.locator(".return-note").innerText()).includes("不自动发布"),
    "反馈文本区写明不自动发布"
  );
  await page.getByLabel("反馈文本").fill(`${feedback}\n我补充一句`);
  assert(
    (await page.getByLabel("反馈文本").inputValue()).includes("我补充一句"),
    "反馈文本可编辑"
  );
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "复制文本", exact: true }).click();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  assert(clipboard.includes("我补充一句"), "复制反馈文本写入剪贴板");

  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.waitForSelector(".tool-drawer");
  assert((await page.locator(".tool-drawer-nav button").count()) === 6, "设置六个分组");
  assert((await activeLabel(page)) === "关闭设置", "抽屉打开时焦点落在关闭按钮");

  const modelText = await page.locator(".tool-drawer").innerText();
  assert(modelText.includes("模型") && modelText.includes("服务地址"), "模型分组可见");
  assert(
    (await page.locator('.tool-drawer input[type="password"]').count()) === 1,
    "模型 Key 为只写密码框"
  );
  assert(!modelText.includes("鉴权连通"), "未验证时不显示鉴权连通");

  const occlusion = await page.evaluate(() => {
    const targets = ["保存", "清除 Key", "测试"];
    const covered = [];
    for (const label of targets) {
      const button = [...document.querySelectorAll(".tool-drawer button")].find(
        (node) => node.textContent?.trim() === label
      );
      if (!button) {
        covered.push(`${label}:缺失`);
        continue;
      }
      button.scrollIntoView({ block: "center" });
      const box = button.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2
      );
      if (!top || !(top === button || button.contains(top))) {
        covered.push(`${label}:${top?.tagName ?? "null"}.${top?.className ?? ""}`);
      }
    }
    return covered;
  });
  assert(occlusion.length === 0, `模型区控件不被遮挡（${occlusion.join(" / ") || "无"}）`);

  const disabledPrimary = await page
    .locator(".tool-drawer .tool-btn.primary:disabled")
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return { background: style.backgroundColor, opacity: style.opacity };
    });
  assert(
    disabledPrimary.opacity === "1" && disabledPrimary.background !== "rgb(31, 111, 235)",
    "禁用主按钮不再呈强调色"
  );

  await page.getByRole("tab", { name: "知乎", exact: true }).click();
  await page.waitForSelector(".zhihu-section");
  assert(
    (await page.locator(".zhihu-section").innerText()).includes("知乎数据"),
    "知乎分组可见"
  );
  assert(
    (await page.locator('.tool-drawer input[type="password"]').count()) === 1,
    "知乎密钥为只写密码框"
  );

  await page.getByRole("tab", { name: "MCP", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector(".mcp-section")?.textContent?.includes("MCP 暂不可用")
  );
  assert(
    (await page.locator(".mcp-section").count()) === 1,
    "MCP 设置区在预览环境如实降级"
  );

  await page.getByRole("tab", { name: "记忆", exact: true }).click();
  const memoryText = await page.locator(".tool-drawer").innerText();
  assert(memoryText.includes("记忆"), "设置抽屉含记忆区");
  assert(
    memoryText.includes("待确认 2 条") && memoryText.includes("已确认 0 条"),
    "记忆区显示待确认与已确认数量"
  );
  await page.getByRole("button", { name: "确认", exact: true }).first().click();
  assert(
    (await page.locator(".tool-drawer").innerText()).includes("已确认 1 条"),
    "确认候选后进入已确认记忆"
  );
  await page.getByRole("button", { name: "修改", exact: true }).first().click();
  await page.getByLabel("修改记忆内容").fill("平时折腾：Blender 与写作");
  await page.getByRole("button", { name: "保存修改", exact: true }).click();
  assert(
    (await page.locator(".tool-drawer").innerText()).includes(
      "平时折腾：Blender 与写作"
    ),
    "修改记忆后内容更新"
  );
  await page.getByRole("button", { name: "确认", exact: true }).first().click();
  assert(
    (await page.locator(".tool-drawer").innerText()).includes("已确认 2 条"),
    "第二条候选确认后共两条"
  );
  await page
    .locator(".tool-drawer")
    .getByRole("button", { name: "删除", exact: true })
    .first()
    .click();
  assert(
    (await page.locator(".tool-drawer").innerText()).includes("已确认 1 条"),
    "删除一条后剩余一条"
  );
  await page.getByRole("button", { name: "清空记忆", exact: true }).click();
  const memoryConfirm = await page.locator(".tool-confirm").innerText();
  assert(
    memoryConfirm.includes("无法恢复") &&
      memoryConfirm.includes("确认清空记忆"),
    "清空记忆先出现确认面板"
  );
  await page.getByRole("button", { name: "返回", exact: true }).click();
  assert(
    (await page.locator(".tool-confirm").count()) === 0,
    "取消清空后回到普通入口"
  );
  assert(
    (await page.locator(".tool-drawer").innerText()).includes("已确认 1 条"),
    "取消清空后记忆仍在"
  );
  assert(
    (await page.locator(".tool-memory-basis").count()) === 0,
    "未配置模型时不显示依据条"
  );

  await page.getByRole("tab", { name: "数据", exact: true }).click();
  await page.waitForSelector(".tool-drawer .tool-drawer-section");
  await page.getByRole("button", { name: "清空本机状态", exact: true }).click();
  const confirmText = await page.locator(".tool-confirm").innerText();
  assert(
    confirmText.includes("无法恢复") && confirmText.includes("确认清空"),
    "危险操作先出现确认面板"
  );
  assert(
    confirmText.includes("记忆") && confirmText.includes("首启"),
    "清空本机状态写明含记忆与首启"
  );
  assert(
    (await page.getByRole("button", { name: "清空本机状态", exact: true }).count()) === 0,
    "确认面板出现后不再并列危险入口"
  );
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert((await page.locator(".tool-confirm").count()) === 0, "取消后回到普通入口");

  await page.getByRole("tab", { name: "关于", exact: true }).click();
  assert(
    (await page.locator(".tool-drawer").innerText()).includes("v0.3.4"),
    "关于分组显示当前版本"
  );

  await page.keyboard.press("Escape");
  assert((await page.locator(".tool-drawer").count()) === 0, "Esc 关闭抽屉");
  assert((await activeLabel(page)) === "设置", "关闭抽屉后焦点回到设置按钮");

  await page.reload();
  await page.waitForSelector(".tool-ask");
  assert(
    (await page.locator(".tool-onboarding").count()) === 0,
    "重启后不再显示首启"
  );
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.waitForSelector(".tool-items li");
  assert(
    (await page.locator(".tool-detail").innerText()).includes("取消采纳"),
    "重启后恢复采纳"
  );
  assert(
    (await page.locator(".tool-detail").innerText()).includes("已确认圆桌"),
    "重启后恢复圆桌确认"
  );
  assert(
    (await page.locator(".tool-detail").innerText()).includes("取消收藏"),
    "重启后恢复圆桌收藏"
  );
  await page.getByRole("button", { name: "实践", exact: true }).click();
  assert(
    (await page.locator(".practice-page").innerText()).includes("用户自报"),
    "重启后恢复实践"
  );
  await page.getByRole("button", { name: "回流", exact: true }).click();
  await page.getByRole("tab", { name: "回答草稿" }).click();
  assert(
    (await page.getByLabel("回答草稿").inputValue()) === draft,
    "重启后恢复草稿"
  );
  await page.getByRole("tab", { name: "反馈文本" }).click();
  assert(
    (await page.getByLabel("反馈文本").count()) === 1,
    "重启后恢复自动保存的反馈文本"
  );
  const restoredFeedback = await page.getByLabel("反馈文本").inputValue();
  assert(restoredFeedback.includes("做法："), "重启后反馈文本内容完整");
  assert(
    (await page.locator(".return-records").innerText()).includes("反馈文本"),
    "重启后回流记录可查询"
  );
  await page
    .locator(".return-records-list li")
    .filter({ hasText: "反馈文本" })
    .getByRole("button", { name: "删除", exact: true })
    .click();
  assert(
    (await page.getByLabel("反馈文本").count()) === 0,
    "删除反馈记录后编辑区清空"
  );
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.waitForSelector(".tool-drawer");
  await page.getByRole("tab", { name: "记忆", exact: true }).click();
  const restoredMemory = await page.locator(".tool-drawer").innerText();
  assert(restoredMemory.includes("已确认 1 条"), "重启后恢复已确认记忆");
  assert(restoredMemory.includes("待确认 0 条"), "重启后不恢复待确认候选");
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    const key = "kanshan.workspace.v1";
    const raw = window.localStorage.getItem(key);
    if (!raw) throw new Error("workspace state missing");
    const state = JSON.parse(raw);
    state.legacyDraft = "# 未关联旧草稿\n请自行归档";
    window.localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.waitForSelector(".tool-ask");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.waitForSelector(".tool-drawer");
  await page.getByRole("tab", { name: "数据", exact: true }).click();
  const legacyDraft = page.getByLabel("未关联经验的旧草稿");
  assert((await legacyDraft.count()) === 1, "设置区显示未关联旧草稿");
  assert((await legacyDraft.inputValue()).includes("请自行归档"), "旧草稿内容完整保留");
  await page.getByRole("button", { name: "删除旧草稿", exact: true }).click();
  await page.getByRole("button", { name: "确认删除", exact: true }).click();
  assert((await page.getByLabel("未关联经验的旧草稿").count()) === 0, "旧草稿经确认后可删除");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "经验", exact: true }).click();
  await page.waitForSelector(".tool-items li");

  for (const width of [960, 1180, 1600]) {
    await page.setViewportSize({ width, height: 700 });
    assert(!(await noOverflow(page)), `${width} 宽无横向溢出`);
    const issues = await leftColumnIssues(page);
    assert(issues.length === 0, `${width} 宽左栏无溢出（${issues.join(" / ") || "无"}）`);
  }
  const quoteWidth = await page
    .locator(".tool-quote")
    .evaluate((node) => node.getBoundingClientRect().width);
  assert(quoteWidth <= 861, "长文块限宽 860");

  await page.setViewportSize({ width: 360, height: 480 });
  await page.goto(BASE.replace("view=workbench", "view=bubble"));
  await page.waitForSelector(".bubble-card");
  const bubbleText = await page.locator("body").innerText();
  assert(bubbleText.includes("桌面壳未连接"), "气泡无桌面壳时如实提示");
  assert(!bubbleText.includes("已连接"), "气泡不声称已连接");
  assert(!(await noOverflow(page)), "气泡 360 宽无横向溢出");

  await page.setViewportSize({ width: 144, height: 144 });
  await page.goto(BASE.replace("?view=workbench", ""));
  await page.waitForSelector(".companion");
  const statusBox = await page.locator(".status").evaluate((node) => {
    const box = node.getBoundingClientRect();
    return {
      text: node.textContent ?? "",
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      height: box.height
    };
  });
  assert(statusBox.text === "安静待机", "角色窗口待机显示短状态文字");
  assert(
    statusBox.top >= 0 && statusBox.right <= 144 && statusBox.bottom <= 24,
    "状态文字完整落在窗口左上角"
  );
  assert(statusBox.height <= 24, "状态文字保持单行");
  assert(!(await noOverflow(page)), "角色窗口 144 宽无横向溢出");

  assert(externalRequests.length === 0, "无外部网络请求");
  assert(pageErrors.length === 0, "无页面运行错误");

  log("E2E golden path PASS");
} catch (error) {
  log(`E2E golden path FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) stopServer(server);
}
