# One open listening process. In: JSON {pcm: base64 16kHz 16-bit} per line. Out: JSON {text}. Nothing is saved.
import sys, json, base64, os
import numpy as np
from faster_whisper import WhisperModel
m = WhisperModel(os.environ.get("STT_MODEL", "base.en"), device="cpu", compute_type="int8", cpu_threads=4)
print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    text = ""
    try:
        a = np.frombuffer(base64.b64decode(json.loads(line)["pcm"]), np.int16).astype(np.float32) / 32768
        segs, _ = m.transcribe(a, language="en", beam_size=1, condition_on_previous_text=False, without_timestamps=True, initial_prompt="A friendly chat on Circles in Lagos with Sammy, Tobi, Zee and Kemi.")
        text = " ".join(s.text.strip() for s in segs if s.no_speech_prob < 0.7)
    except Exception as e: print(e, file=sys.stderr)
    print(json.dumps({"text": text}), flush=True)
