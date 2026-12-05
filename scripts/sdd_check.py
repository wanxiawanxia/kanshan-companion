# -*- coding: utf-8 -*-
"""SDD 结构自检：需求—场景配对、规格禁技术词、任务可验证。"""
import re
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
SPECS = sorted((ROOT / "openspec" / "specs").glob("*/spec.md"))
BANNED = ["Tauri", "React", "SQLite", "Rust", "vitest", "ESLint", "pnpm", "JSON", "HTTP", "API", "数据库表"]

problems = []
total_req = total_sc = 0

for p in SPECS:
    s = p.read_text(encoding="utf-8")
    reqs = re.findall(r"^### Requirement: (.+)$", s, re.M)
    scs = re.findall(r"^#### Scenario: (.+)$", s, re.M)
    total_req += len(reqs)
    total_sc += len(scs)
    # 每个 Requirement 至少一个 Scenario
    blocks = re.split(r"^### Requirement: ", s, flags=re.M)[1:]
    for b in blocks:
        name = b.splitlines()[0].strip()
        if "#### Scenario:" not in b:
            problems.append(f"{p.parent.name}: 需求《{name}》缺少 Scenario")
        if "SHALL" not in b:
            problems.append(f"{p.parent.name}: 需求《{name}》缺少 SHALL 表述")
    for w in BANNED:
        if w in s:
            problems.append(f"{p.parent.name}: 规格中出现技术词 {w}")
    if "## Out of Scope" not in s:
        problems.append(f"{p.parent.name}: 缺少 Out of Scope")

# 任务清单自检
t = (ROOT / "openspec" / "changes" / "001-golden-path" / "tasks.md").read_text(encoding="utf-8")
tasks = re.findall(r"^## (T\d+ .+)$", t, re.M)
for blk in re.split(r"^## T\d+ ", t, flags=re.M)[1:]:
    title = blk.splitlines()[0].strip()
    for key in ["- 范围：", "- 验收：", "- 禁止：", "- Route："]:
        if key not in blk:
            problems.append(f"任务《{title}》缺少 {key}")
if "## 停止规则" not in t:
    problems.append("tasks.md 缺少停止规则")

# 提案自检
pr = (ROOT / "openspec" / "changes" / "001-golden-path" / "proposal.md").read_text(encoding="utf-8")
for key in ["## 边界", "## 验收", "## 回滚", "## 风险路由"]:
    if key not in pr:
        problems.append(f"proposal.md 缺少 {key}")

print(f"规格文件 {len(SPECS)} 份；需求 {total_req} 条；场景 {total_sc} 个；任务 {len(tasks)} 个")
if problems:
    print("问题：")
    for x in problems:
        print(" -", x)
    sys.exit(1)
else:
    print("PASS：结构合规，规格无技术词，任务均可验证")
