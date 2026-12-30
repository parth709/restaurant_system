#!/bin/sh
# ./start-mac-linux.sh        only this computer
# ./start-mac-linux.sh --wifi also phones on the same Wi-Fi
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js is missing. Install it from nodejs.org."; exit 1; }
exec node server.js "$@"
