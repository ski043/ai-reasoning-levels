# Offcut

A video editor for the browser, with its own server. See SPEC.md for the API.

    ./setup.sh            install and build
    ./start.sh            run on http://localhost:3000 (PORT and DATA_DIR can be set)
    npm test              all tests; the browser tests need Chrome (or CHROME=/path)

| Folder | What is in it |
|---|---|
| `shared/` | The timeline, picture and sound rules. The preview and the export both run this code, so they match. |
| `server/` | API, SQLite database, media preparation, export workers |
| `web/` | The editor (React) |
| `test/` | `api.ts rules`, `api.ts crash`, and `ui.ts edit`, `tools`, `save`, `parity`, `all` can run side by side |
