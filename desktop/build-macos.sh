#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname)" != Darwin ]]; then echo "Build on macOS."; exit 1; fi
mkdir -p PrinceAI.app/Contents/MacOS
cat > PrinceAI.app/Contents/Info.plist <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.princeai.desktop</string>
<key>CFBundleName</key><string>PrinceAI</string>
<key>CFBundleExecutable</key><string>PrinceAI</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.4.0</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSMicrophoneUsageDescription</key><string>Record voice prompts for local transcription.</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
swiftc main.swift -framework AppKit -framework WebKit -framework AVFoundation -o PrinceAI.app/Contents/MacOS/PrinceAI
codesign --force --sign - PrinceAI.app
echo "Built desktop/PrinceAI.app. Run npm start from project root, then open the app."
