import json
import os

import bpy


def snapshot():
    objects = []
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        objects.append(
            {
                "name": obj.name,
                "location": [round(value, 4) for value in obj.location],
                "scale": [round(value, 4) for value in obj.scale],
            }
        )
    return {"objects": objects, "count": len(objects)}


def emit(value):
    print("KA_RESULT:" + json.dumps(value, ensure_ascii=False))


op = os.environ.get("KA_OP", "read")
args = json.loads(os.environ.get("KA_ARGS", "{}"))
scene_path = os.environ["KA_SCENE"]

if op == "read":
    emit(snapshot())
elif op == "write":
    before = snapshot()
    name = args.get("name")
    dx = float(args.get("dx", 0))
    target = None
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and (name is None or obj.name == name):
            target = obj
            break
    if target is None:
        raise RuntimeError("目标对象不存在")
    target.location.x += dx
    bpy.ops.wm.save_as_mainfile(filepath=scene_path)
    after = snapshot()
    emit({"before": before, "after": after, "restore": {"name": target.name, "location": list(before["objects"][0]["location"]) if before["objects"] else [0, 0, 0]}})
elif op == "restore":
    before = snapshot()
    name = args.get("name")
    location = args.get("location", [0, 0, 0])
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and obj.name == name:
            obj.location = location
            bpy.ops.wm.save_as_mainfile(filepath=scene_path)
            break
    emit({"before": before, "after": snapshot()})
else:
    raise RuntimeError("未知操作")
