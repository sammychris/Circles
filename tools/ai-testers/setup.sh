#!/usr/bin/env bash
# Prepares a cloud computer for the AI test users. Run from the Circles folder: bash tools/ai-testers/setup.sh
# Needs EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY and EXPO_PUBLIC_LIVEKIT_URL set first (never save them here).
set -euo pipefail
: "${EXPO_PUBLIC_SUPABASE_URL:?missing}" "${EXPO_PUBLIC_SUPABASE_ANON_KEY:?missing}" "${EXPO_PUBLIC_LIVEKIT_URL:?missing}"
OUT="${1:-/tmp/ai-testers}"
mkdir -p "$OUT"
command -v espeak-ng >/dev/null || { apt-get update -qq; apt-get install -y -qq espeak-ng; }
[ -d node_modules ] || npm ci
npx expo export --platform web --output-dir "$OUT/web"
cp tools/ai-testers/{helper.js,tts.py,do,PEOPLE.md} "$OUT/"
echo "Ready. Start with: cd $OUT && node helper.js web"
