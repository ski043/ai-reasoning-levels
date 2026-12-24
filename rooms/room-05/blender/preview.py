import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from lights import use
bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, "room.blend"))
views = {
    "spawn": ((0, -4.3, 1.62), (0, 3, 1.75), 62), "bed": ((1.4, -1.6, 1.6), (-5, -0.6, 0.9), 60),
    "desk": ((1.6, -0.6, 1.6), (4.6, 0.2, 1.1), 60), "back": ((-1.2, 4.0, 1.6), (0.6, -5, 1.2), 70),
    "chair": ((0.6, -1.2, 1.6), (3, -3.6, 0.5), 60),
}
which = sys.argv[1].split(","); kind = sys.argv[2]
s = gpu(48); s.cycles.use_denoising = True
use(kind)
s.render.resolution_x, s.render.resolution_y = 960, 600
s.view_settings.view_transform = "AgX"; s.view_settings.exposure = float(sys.argv[3]) if len(sys.argv) > 3 else 0
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); s.collection.objects.link(cam); s.camera = cam
for w in which:
    a, b, fov = views[w]
    cam.location = a; cam.rotation_euler = (Vector(b) - Vector(a)).to_track_quat("-Z", "Y").to_euler(); cam.data.angle = math.radians(fov)
    s.render.filepath = os.path.join(WORK, f"pv_{w}_{kind}.png"); bpy.ops.render.render(write_still=True)
