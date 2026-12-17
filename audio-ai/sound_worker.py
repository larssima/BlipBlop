"""BlipBlop real-sound worker: turns a text prompt into real audio with Stable Audio Open Small.

BlipBlop's server (server.mjs) starts this program when it is first needed and keeps it running,
so the model only loads once. It reads one JSON request per line on stdin and writes one JSON
reply per line on stdout. Progress and errors for people go to stderr.

Request: {"id": 1, "prompt": "a dog barking", "seconds": 3, "count": 3, "steps": 8}
Reply:   {"id": 1, "sounds": ["<base64 WAV>", ...], "sampleRate": 44100, "time": 12.3}
     or  {"id": 1, "error": "message for the user"}
"""
import base64
import io
import json
import math
import os
import random
import sys
import time
import wave

MODEL_ID = "stabilityai/stable-audio-open-small"
MAX_SECONDS = 11  # the model makes at most ~11.9 s
_model = None
_config = None


class UserError(Exception):
    pass


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def load():
    global _model, _config
    if _model is not None:
        return
    import torch
    from stable_audio_tools import get_pretrained_model

    torch.set_num_threads(os.cpu_count() or 4)
    t = time.time()
    log(f"Loading {MODEL_ID} (the first time this downloads about 1 GB)...")
    _model, _config = get_pretrained_model(MODEL_ID)
    # The config runs the audio decoder in float16, which is meant for GPUs. On a CPU float16
    # convolutions use a very slow fallback (about 15 minutes for 2 s of audio instead of seconds).
    if _model.pretransform is not None:
        _model.pretransform.model_half = False
    # The checkpoint stores many weights as float16. On a CPU that makes every convolution take a
    # slow fallback path (100x slower), so convert everything to float32.
    _model = _model.to("cpu", torch.float32).eval()
    log(f"Model ready in {time.time() - t:.1f}s")


def friendly(err):
    text = f"{type(err).__name__}: {err}"
    if any(s in text for s in ("GatedRepo", "401", "403", "gated", "Unauthorized", "restricted")):
        return ("The audio model needs a free Hugging Face login first. Accept the license at "
                "huggingface.co/stabilityai/stable-audio-open-small, then run 'Set up real sounds.bat' "
                "in the BlipBlop folder and log in.")
    if "Connection" in text or "resolve" in text.lower():
        return "Could not download the audio model. Check the internet connection and try again."
    return "The audio model failed: " + text[:300]


def to_wav(samples, sr):
    """samples: float tensor (channels, n) in -1..1 -> base64 16-bit WAV."""
    import torch

    pcm = (samples.clamp(-1, 1) * 32767).to(torch.int16).T.contiguous().numpy()  # (n, channels)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(pcm.shape[1])
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())
    return base64.b64encode(buf.getvalue()).decode("ascii")


def generate(req):
    import torch
    from stable_audio_tools.inference.generation import generate_diffusion_cond

    load()
    prompt = str(req.get("prompt", "")).strip()[:500]
    if not prompt:
        raise UserError("Describe the sound you want.")
    seconds = min(MAX_SECONDS, max(0.5, float(req.get("seconds", 3))))
    count = min(4, max(1, int(req.get("count", 1))))
    steps = min(16, max(4, int(req.get("steps", 8))))
    sr = _config["sample_rate"]

    # Only generate as much audio as asked for (plus a little room): much faster for short sounds.
    # The length must be a multiple of the autoencoder's downsampling ratio.
    ratio = _model.pretransform.downsampling_ratio if _model.pretransform is not None else 2048
    wanted = int((seconds + 0.5) * sr)
    sample_size = min(_config["sample_size"], math.ceil(wanted / ratio) * ratio)

    t = time.time()
    with torch.inference_mode():
        out = generate_diffusion_cond(
            _model,
            steps=steps,
            cfg_scale=1.0,
            conditioning=[{"prompt": prompt, "seconds_total": seconds}] * count,
            batch_size=count,
            sample_size=sample_size,
            sampler_type="pingpong",
            seed=random.randint(0, 2**31 - 1),  # the library's own random seed overflows on Windows
            device="cpu",
        )
    took = time.time() - t
    log(f'"{prompt}" x{count}, {seconds:g}s audio, {steps} steps: {took:.1f}s')

    n = min(out.shape[-1], int(seconds * sr))
    fade = min(n, int(0.01 * sr))
    env = torch.ones(n)
    env[n - fade:] = torch.linspace(1, 0, fade)
    sounds = []
    for take in out.to(torch.float32):
        take = take[:, :n] * env
        peak = take.abs().max()
        if peak > 0:
            take = take / peak * 0.89
        sounds.append(to_wav(take, sr))
    return {"sounds": sounds, "sampleRate": sr, "time": round(took, 1)}


def main():
    # Replies go to the real stdout; anything libraries print goes to stderr (the log) instead.
    replies = sys.stdout
    sys.stdout = sys.stderr
    log("BlipBlop sound worker ready")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = {}
        try:
            req = json.loads(line)
            reply = generate(req)
        except UserError as e:
            reply = {"error": str(e)}
        except Exception as e:  # noqa: BLE001 - every failure becomes a message for the user
            log(f"Error: {type(e).__name__}: {e}")
            reply = {"error": friendly(e)}
        reply["id"] = req.get("id")
        print(json.dumps(reply), file=replies, flush=True)


if __name__ == "__main__":
    main()
