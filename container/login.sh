#!/bin/bash
# Signs in to all three tools once. Run this in your own terminal.
# Sign-ins are stored in the Docker volume "ai-hotel-auth", not in this project.
set -e
docker run --rm -it --init --user root -v ai-hotel-auth:/auth --entrypoint bash ai-hotel-agent -c '
chown agent:agent /auth && chmod 700 /auth && exec su agent -c "PATH=$PATH bash /opt/hotel/login-inside.sh"'
