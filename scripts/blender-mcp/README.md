# 本地 Blender MCP 联调服务

用 headless Blender 读写一个真实 `.blend` 场景，供应用 MCP 运行时验收。

## 生成测试场景

```powershell
New-Item -ItemType Directory -Force -Path D:\cargo-targets\blender-test
& 'D:\Blender\4.5.17\blender.exe' --background --python-expr "import bpy; bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.mesh.primitive_cube_add(); bpy.context.object.name='TestCube'; bpy.ops.wm.save_as_mainfile(filepath=r'D:\cargo-targets\blender-test\scene.blend')"
```

## 手动测试

```powershell
$env:BLENDER_EXE='D:\Blender\4.5.17\blender.exe'
$env:BLENDER_SCENE='D:\cargo-targets\blender-test\scene.blend'
node scripts/blender-mcp/server.mjs
```

服务通过 stdin/stdout 使用 MCP JSON-RPC，日志不得写 stdout。

## 工具

- `read_scene`：只读，返回网格对象名称/位置/缩放
- `write_scene`：写，移动对象并保存
- `restore_scene`：写，恢复对象位置

## 应用配置

写入 `%APPDATA%\KanshanCompanion\mcp-servers.json`，文件不要带 UTF-8 BOM：

```json
{
  "servers": [
    {
      "id": "blender-test",
      "name": "Blender Test",
      "command": "node",
      "args": ["<仓库绝对路径>\\scripts\\blender-mcp\\server.mjs"],
      "env": {
        "BLENDER_EXE": "D:\\Blender\\4.5.17\\blender.exe",
        "BLENDER_SCENE": "D:\\cargo-targets\\blender-test\\scene.blend"
      },
      "enabled": false,
      "allowed_tools": ["read_scene", "write_scene", "restore_scene"]
    }
  ]
}
```

重启应用后在设置 → MCP 中启用。当前只完成真实只读调用与写工具定义；真实任务写审批待接。
