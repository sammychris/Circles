# One open speech process with natural voices (Piper). In: JSON {voice,speed,text} per line. Out: JSON {seconds,wav}.
import sys, json, base64, struct, os
from piper import PiperVoice, SynthesisConfig
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../voices")
V = {}
def get(n):
    if n not in V: V[n] = PiperVoice.load(os.path.join(D, n + ".onnx"))
    return V[n]
for n in sys.argv[1:]: list(get(n).synthesize("ready"))
print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    r = json.loads(line); v = get(r["voice"]); hz = v.config.sample_rate; d = b""
    try: d = b"".join(c.audio_int16_bytes for c in v.synthesize(r["text"], SynthesisConfig(length_scale=1 / r["speed"], noise_scale=0.75, noise_w_scale=0.9)))
    except Exception as e: print(e, file=sys.stderr)
    h = b"RIFF" + struct.pack("<I", 36 + len(d)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, hz, hz * 2, 2, 16) + b"data" + struct.pack("<I", len(d))
    print(json.dumps({"seconds": round(len(d) / 2 / hz, 2), "wav": base64.b64encode(h + d).decode()}), flush=True)
