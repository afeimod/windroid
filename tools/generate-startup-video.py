#!/usr/bin/env python3
"""Build the offline XP startup remake using the archived XP SP2 boot bitmap.

The flag and wordmark are source pixels, never local polygon/vector drawings.
This is a locally timed video, not a recording of a booting Windows installation.
Requires ffmpeg with libx264 and AAC; uses only Python's standard library.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "app/src/main/assets"
OUTPUT = ASSETS / "boot"
BOOT_BITMAP = OUTPUT / "originals/windows-xp-sp2-boot.png"
BITMAP_SHA256 = "e1cf6cf8cd13af593bd2e292bb40d1ca0a6656e8cbbaaf2699417e32bbe2af9c"
BITMAP_GIT_BLOB = "fdd3ff2471f909e93f15a9b4524a9c23be0e4c03"
SOURCE_REVISION = "77000c977afd603356f85e13adde2c2bd326d6e9"
SOURCE_PATH = "Resources/Windows-XP-SP2-Boot.png"
SOURCE_URL = f"https://raw.githubusercontent.com/MarkusMaal/WindowsBootscreenSimulatorPlus/{SOURCE_REVISION}/{SOURCE_PATH}"
SOUND = ASSETS / "www/assets/sounds/startup.wav"
VIDEO = OUTPUT / "xp-startup-remake.mp4"
POSTER = OUTPUT / "xp-startup-remake-poster.png"
WIDTH, HEIGHT = 1280, 960
DURATION = 5.5
FRAME_RATE = 24


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_bitmap() -> None:
    data = BOOT_BITMAP.read_bytes()
    # Pin both the downloaded bytes and the Git object advertised by the source
    # tree. Do not silently substitute another image or download during builds.
    git_blob = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if sha256(BOOT_BITMAP) != BITMAP_SHA256 or git_blob != BITMAP_GIT_BLOB:
        raise SystemExit("Boot bitmap differs from the pinned source; refusing to render")


def main() -> None:
    for required in (BOOT_BITMAP, SOUND):
        if not required.is_file():
            raise SystemExit(f"Missing input: {required}")
    verify_bitmap()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    filters = ";".join([
        # The full original 640x480 boot bitmap (including the wavy flag,
        # wordmark and border) is enlarged by an exact 2x pixel replication.
        # The progress interior is the only area animated locally.
        f"[0:v]scale={WIDTH}:{HEIGHT}:flags=neighbor,setsar=1[base]",
        f"color=c=black:s=236x18:r={FRAME_RATE}:d={DURATION}[tube]",
        f"color=c=0x245edb:s=44x18:r={FRAME_RATE}:d={DURATION},drawbox=x=12:y=0:w=4:h=18:color=black:t=fill,drawbox=x=28:y=0:w=4:h=18:color=black:t=fill[blocks]",
        "[tube][blocks]overlay=x='mod(t*128,280)-44':y=0:shortest=1[progress]",
        "[base][progress]overlay=x=518:y=708:shortest=1,format=yuv420p,fade=t=out:st=5.25:d=0.25[video]",
        f"[1:a]adelay=500|500,apad=whole_dur={DURATION},atrim=duration={DURATION},afade=t=out:st=5.2:d=0.3[audio]",
    ])
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-filter_complex_threads", "1",
        "-loop", "1", "-framerate", str(FRAME_RATE), "-i", str(BOOT_BITMAP), "-i", str(SOUND),
        "-filter_complex", filters, "-map", "[video]", "-map", "[audio]",
        "-c:v", "libx264", "-threads", "2", "-preset", "medium", "-crf", "17",
        "-profile:v", "baseline", "-level:v", "4.0", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-movflags", "+faststart",
        "-metadata", "title=XP startup remake using archived SP2 boot artwork",
        "-metadata", "comment=Archived XP SP2 boot bitmap; locally timed progress and startup sound. Not an original Windows boot recording.",
        "-t", str(DURATION), str(VIDEO),
    ], check=True)
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", "0.4", "-i", str(VIDEO),
        "-frames:v", "1", "-update", "1", str(POSTER),
    ], check=True)
    metadata = {
        "description": "XP startup remake using archived original XP SP2 boot artwork. Timing, progress blocks and audio composition are local; not an original Windows boot recording.",
        "generator": "tools/generate-startup-video.py",
        "video": {
            "file": "boot/" + VIDEO.name, "bytes": VIDEO.stat().st_size, "sha256": sha256(VIDEO),
            "width": WIDTH, "height": HEIGHT, "frame_rate": FRAME_RATE,
            "duration_seconds": DURATION, "video_codec": "H.264 Constrained Baseline",
            "pixel_format": "yuv420p", "audio_codec": "AAC", "audio_sample_rate": 44100,
        },
        "poster": {"file": "boot/" + POSTER.name, "bytes": POSTER.stat().st_size, "sha256": sha256(POSTER), "frame_time_seconds": 0.4},
        "inputs": [
            {
                "file": "boot/originals/" + BOOT_BITMAP.name, "bytes": BOOT_BITMAP.stat().st_size,
                "sha256": sha256(BOOT_BITMAP), "source_url": SOURCE_URL,
                "source_revision": SOURCE_REVISION, "source_git_blob_sha1": BITMAP_GIT_BLOB,
                "download_mirror_url": f"https://cdn.jsdelivr.net/gh/MarkusMaal/WindowsBootscreenSimulatorPlus@{SOURCE_REVISION}/{SOURCE_PATH}",
                "width": 640, "height": 480,
                "transformation": "Downloaded PNG bytes unchanged. Full image scaled 2x with nearest-neighbor pixel replication; animated blocks cover only the progress-bar interior; final video is H.264 yuv420p and fades out. No tracing, polygon redraw, vector replacement, or AI image generation.",
                "verification_scope": "Exact bytes match the fixed public archive Git blob. Archive labels it XP SP2 boot artwork. This is not independent extraction from a Microsoft-signed XP kernel or proof of redistribution permission.",
            },
            {
                "file": "www/assets/sounds/startup.wav", "sha256": sha256(SOUND),
                "source_url": "https://raw.githubusercontent.com/bartekl1/windows-ui-assets/21970f48b8f66b4d44742cb30388c1454512d681/Sounds/Windows%20XP/Windows%20XP%20Startup.wav",
                "transformation": "Delay 0.5 seconds, pad and fade the ending, encode to AAC.",
            },
        ],
        "rights": "Windows artwork and sound remain owned by Microsoft and their respective rights holders. The archive repository's MIT license does not establish Microsoft artwork redistribution rights. See docs/XP_BOOT_ASSETS.md and www/assets/licenses. No publication authorized by this change.",
    }
    (OUTPUT / "xp-startup-remake.provenance.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(metadata["video"], indent=2))


if __name__ == "__main__":
    main()
