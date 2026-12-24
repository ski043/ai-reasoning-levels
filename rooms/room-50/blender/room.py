"""Puts the whole room together."""
import time

import architecture
import creatures
import furniture
import greenery
import kit
import lights
import materials
import props
import sea


def build(only=None):
    M = materials.make()
    for step in (architecture, furniture, props, greenery, sea, creatures):
        if only and step.__name__ not in only:
            continue
        t = time.time()
        step.build(M)
        print(f"  {step.__name__}: {time.time() - t:.1f}s", flush=True)
    lights.build()
    if not only or "sea" in only or "creatures" in only:
        lights.outside()
    return kit.OBJECTS
