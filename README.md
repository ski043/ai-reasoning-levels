# Claude vs GPT vs Gemini: every reasoning level compared

Material for a YouTube video. Every model gets the same prompt at every reasoning level, with one try and no help.

| Folder | What it holds |
|---|---|
| `PLAN.md` | The current plan at the top, notes and history below |
| `VIDEO.md` | Intro script and outline of the video |
| `prompts/`, `starter/`, `starter-editor/` | The exact prompts and starting files |
| `tests/` | The tests every result has to pass, plus cost and rule checks |
| `results/` | Test scores as JSON |
| `photos/` | Pictures of every room and editor |
| `rooms/` | Source code of the ocean and New Year's Eve hotel rooms |
| `editors/` | Source code of the finished video editors |
| `homepage/` | Local page to walk through all rooms |

`rooms/` and `editors/` are copies. The originals are in `../ai-hotel-rooms` and `../ai-video-editors`. Copy finished runs with `tests/sync-sources.sh`.

The homepage also needs built copies of the rooms in `homepage/rooms/` and the original PNG photos, which are not in this repository.

Costs are API prices reported by the coding tools.
