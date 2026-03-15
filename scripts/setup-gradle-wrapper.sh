#!/bin/sh
# Setup Gradle wrapper in auth-service and task-service (no Homebrew or Gradle install needed).
# Run from project root: sh scripts/setup-gradle-wrapper.sh

set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
GRADLE_VERSION="8.5"
ZIP="gradle-${GRADLE_VERSION}-bin.zip"
URL="https://services.gradle.org/distributions/${ZIP}"
TMP="$ROOT/.gradle-bootstrap"

echo "Downloading Gradle ${GRADLE_VERSION}..."
mkdir -p "$TMP"
cd "$TMP"
if [ ! -f "$ZIP" ]; then
  curl -sL -o "$ZIP" "$URL"
fi
if [ ! -d "gradle-${GRADLE_VERSION}" ]; then
  unzip -q "$ZIP"
fi

GRADLE_CMD="$TMP/gradle-${GRADLE_VERSION}/bin/gradle"
chmod +x "$GRADLE_CMD"

for service in auth-service task-service notification-service; do
  if [ ! -d "$ROOT/$service" ]; then continue; fi
  echo "Setting up wrapper in $service..."
  cd "$ROOT/$service"
  "$GRADLE_CMD" wrapper --no-daemon
done

echo "Done. You can now run: cd auth-service && ./gradlew bootRun"
echo "Cleanup: rm -rf $TMP"
