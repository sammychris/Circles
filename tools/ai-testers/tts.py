# One open speech process. In: JSON {voice,rate,pitch,text} per line. Out: JSON {wav: base64} per line.
import ctypes, sys, json, base64, struct
L = ctypes.CDLL("libespeak-ng.so.1")
RATE = L.espeak_Initialize(2, 0, None, 0)  # 2 = return the sound, don't play it
buf = bytearray()
@ctypes.CFUNCTYPE(ctypes.c_int, ctypes.POINTER(ctypes.c_short), ctypes.c_int, ctypes.c_void_p)
def got(wav, n, ev):
    if wav and n > 0: buf.extend(ctypes.string_at(wav, n * 2))
    return 0
L.espeak_SetSynthCallback(got)
for line in sys.stdin:
    r = json.loads(line); buf.clear()
    bad = L.espeak_SetVoiceByName(r["voice"].encode())
    L.espeak_SetParameter(1, r["rate"], 0); L.espeak_SetParameter(3, r["pitch"], 0)
    t = r["text"].encode() + b"\0"
    L.espeak_Synth(t, ctypes.c_size_t(len(t)), 0, 0, 0, 1, None, None); L.espeak_Synchronize()
    d = bytes(buf)
    h = b"RIFF" + struct.pack("<I", 36 + len(d)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, RATE, RATE * 2, 2, 16) + b"data" + struct.pack("<I", len(d))
    print(json.dumps({"bad_voice": bool(bad), "seconds": round(len(d) / 2 / RATE, 2), "wav": base64.b64encode(h + d).decode()}), flush=True)
