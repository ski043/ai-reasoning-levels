#!/usr/bin/env python3
"""plan-row.py <NN> done "text" | running <thread start> <HH:MM>: updates one row of the New Year's Eve table in PLAN.md."""
import os, sys
p = os.path.dirname(os.path.abspath(__file__)) + "/../PLAN.md"; L = open(p).read().split("\n"); n, kind, *a = sys.argv[1:]
i = [k for k, l in enumerate(L) if l.startswith(f"| {n} | ") and "| mcp:" in l]; assert len(i) == 1, i
c = L[i[0]].split(" | ")
if kind == "done": c[5:] = ["**done.** " + a[0] + " |"]
else: c = [c[0], c[1], c[2].split(" |")[0], f"mcp:launch:{a[0]}…", a[1], "running |"]
L[i[0]] = " | ".join(c); open(p, "w").write("\n".join(L)); print(L[i[0]])
