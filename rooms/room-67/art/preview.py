"""Tone-mapped PNG of one or more EXR layers: preview.py out.png a.exr:gain ..."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; from PIL import Image
s = 0
for a in sys.argv[2:]:
    p, _, g = a.partition(':'); s = s + pixels(bpy.data.images.load(os.path.abspath(p)))[..., :3] * float(g or 1)
x = s * .9; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)
Image.fromarray((np.clip(x, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(sys.argv[1])
