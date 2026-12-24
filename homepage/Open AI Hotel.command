#!/bin/bash
# Double-click to start the AI Hotel homepage and open it in the browser.
cd "$(dirname "$0")"; export PATH="/opt/homebrew/bin:$PATH"
if curl -s -o /dev/null http://127.0.0.1:5170/; then open http://localhost:5170; exit; fi
(sleep 2; open http://localhost:5170) &
exec node server.mjs
