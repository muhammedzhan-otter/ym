"""Записывает казахский голос Айгерим заранее: в браузерах обычно нет казахского синтеза речи.

Запуск: python scripts/prerender-voice.py ПАПКА_С_ГОЛОСАМИ
Нужны kk_KZ-issai-high.onnx(.json), pip install piper-tts, ffmpeg и node (фразы берутся
из src/meeting/lines.ts через scripts/voice-lines.mjs). Пишет public/voice/kk и manifest.json.
"""
import hashlib, json, os, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor
from piper import PiperVoice, SynthesisConfig

voices_dir = sys.argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'public', 'voice', 'kk')
tmp = os.path.join(out, '_wav')
os.makedirs(tmp, exist_ok=True)
lines = json.loads(subprocess.run(['node', os.path.join(root, 'scripts', 'voice-lines.mjs')], check=True, capture_output=True, text=True).stdout)
voice = PiperVoice.load(os.path.join(voices_dir, 'kk_KZ-issai-high.onnx'))
# Айгерим: женский голос ISSAI F1 (Raya). Слова за человека: мужской голос M1 (Iseke).
SPEAKER = {'partner': 3, 'user': 1}
manifest = {'partner': {}, 'user': {}}
keep = set()
jobs = []
for who, texts in lines.items():
    cfg = SynthesisConfig(speaker_id=SPEAKER[who], length_scale=1.05)
    for text in texts:
        h = hashlib.sha1(f'{who}:{text}'.encode()).hexdigest()[:12]
        name = f'{h}.mp3'
        manifest[who][text] = name
        keep.add(name)
        mp3 = os.path.join(out, name)
        if os.path.exists(mp3):
            continue
        wav = os.path.join(tmp, f'{h}.wav')
        with wave.open(wav, 'wb') as w:
            voice.synthesize_wav(text, w, syn_config=cfg)
        jobs.append((wav, mp3))

def enc(j):
    wav, mp3 = j
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-ac', '1', '-ar', '22050', '-b:a', '48k', mp3], check=True)
    os.remove(wav)

with ThreadPoolExecutor(8) as ex:
    list(ex.map(enc, jobs))
os.rmdir(tmp)
# Фразы, которых больше нет в приложении, удаляем.
for f in os.listdir(out):
    if f.endswith('.mp3') and f not in keep:
        os.remove(os.path.join(out, f))
json.dump(manifest, open(os.path.join(out, 'manifest.json'), 'w'), ensure_ascii=False, indent=0)
print('partner', len(manifest['partner']), 'user', len(manifest['user']), 'new', len(jobs))
