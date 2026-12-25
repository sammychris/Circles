#!/usr/bin/env bash
# Prepares a cloud computer for the AI test users. Run from the Circles folder: bash tools/ai-testers/setup.sh
# Needs EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY and EXPO_PUBLIC_LIVEKIT_URL set first (never save them here).
set -euo pipefail
: "${EXPO_PUBLIC_SUPABASE_URL:?missing}" "${EXPO_PUBLIC_SUPABASE_ANON_KEY:?missing}" "${EXPO_PUBLIC_LIVEKIT_URL:?missing}"
OUT="${1:-/tmp/ai-testers}"
mkdir -p "$OUT/helper" "$OUT/voices"
cp tools/ai-testers/{helper.js,tts.py,stt.py,do,people.json,PEOPLE.md} "$OUT/helper/"
# Hearing and speaking
[ -d "$OUT/stt" ] || { python3 -m venv "$OUT/stt"; "$OUT/stt/bin/pip" install -q faster-whisper; }
[ -d "$OUT/tts2" ] || { python3 -m venv "$OUT/tts2"; "$OUT/tts2/bin/pip" install -q piper-tts; }
V=https://huggingface.co/rhasspy/piper-voices/resolve/main/en
for v in en_US/hfc_male/medium/en_US-hfc_male-medium en_US/hfc_female/medium/en_US-hfc_female-medium en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium; do
  for e in onnx onnx.json; do f="$OUT/voices/$(basename "$v").$e"; [ -s "$f" ] || curl -fsSL -o "$f" "$V/$v.$e"; done
done
# The app
[ -d node_modules ] || npm ci
npx expo export --clear --platform web --output-dir "$OUT/web"
echo "Ready. Start with: cd $OUT/helper && node helper.js ../web"
