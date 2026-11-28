#!/usr/bin/env python3
"""
Media Helper for english-immersion-coach:
1. check     - Verify optional media dependencies (edge-tts, youtube-transcript-api, yt-dlp).
2. clean-srt - Convert local .srt / .vtt subtitles into clean readable Markdown (zero deps).
3. subtitles - Fetch YouTube English captions and save clean Markdown (uses youtube-transcript-api or yt-dlp).
4. tts       - Synthesize natural English MP3 for blind listening & shadowing (uses edge-tts).

Examples:
  python media_helper.py check
  python media_helper.py clean-srt --in raw.vtt --out lessons/demo/transcript.md
  python media_helper.py subtitles --url "https://www.youtube.com/watch?v=..." --out lessons/demo/transcript.md
  python media_helper.py tts --text "The deal hinges on regulatory approval." --out lessons/demo/audio/clip1.mp3
"""

from __future__ import annotations

import argparse
import importlib.util
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def extract_video_id(url: str) -> str | None:
    patterns = [
        r"(?:v=|/v/|youtu\.be/|/embed/|/shorts/)([A-Za-z0-9_-]{11})",
        r"^([A-Za-z0-9_-]{11})$",
    ]
    for pat in patterns:
        m = re.search(pat, url.strip())
        if m:
            return m.group(1)
    return None


def fmt_timestamp(seconds: float) -> str:
    sec = int(max(0, seconds))
    mins, s = divmod(sec, 60)
    hrs, mins = divmod(mins, 60)
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{s:02d}"
    return f"{mins:02d}:{s:02d}"


def clean_subtitle_text(raw: str) -> str:
    """Convert raw SRT or WebVTT text into clean, deduplicated paragraphs with periodic timestamps."""
    lines = raw.splitlines()
    entries: list[tuple[float, str]] = []
    ts_re = re.compile(r"(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})\s*-->")

    cur_sec = 0.0
    buf: list[str] = []

    def flush() -> None:
        if not buf:
            return
        text = " ".join(buf)
        text = re.sub(r"<[^>]+>", "", text)  # strip HTML/VTT tags
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            entries.append((cur_sec, text))
        buf.clear()

    for line in lines:
        s = line.strip()
        if not s or s.startswith(("WEBVTT", "Kind:", "Language:", "NOTE")):
            if not s:
                flush()
            continue
        if s.isdigit():
            continue
        m = ts_re.match(s)
        if m:
            flush()
            h = int(m.group(1)[:-1]) if m.group(1) else 0
            mi = int(m.group(2))
            sc = int(m.group(3))
            cur_sec = h * 3600 + mi * 60 + sc
            continue
        buf.append(s)
    flush()

    return entries_to_markdown(entries)


def entries_to_markdown(entries: list[tuple[float, str]], block_seconds: int = 45) -> str:
    """Deduplicate rolling caption lines and group into readable paragraphs with timestamps."""
    deduped: list[tuple[float, str]] = []
    prev_text = ""
    for ts, txt in entries:
        # Remove exact or rolling prefix duplicates common in auto-captions
        if txt == prev_text:
            continue
        if prev_text and txt.startswith(prev_text):
            delta = txt[len(prev_text):].strip()
            if delta:
                deduped.append((ts, delta))
        else:
            deduped.append((ts, txt))
        prev_text = txt

    if not deduped:
        return ""

    paragraphs: list[str] = []
    cur_start = deduped[0][0]
    cur_chunks: list[str] = []

    for ts, txt in deduped:
        if cur_chunks and (ts - cur_start >= block_seconds) and cur_chunks[-1].endswith((".", "?", "!", '"')):
            paragraphs.append(f"**[{fmt_timestamp(cur_start)}]** " + " ".join(cur_chunks))
            cur_start = ts
            cur_chunks = [txt]
        else:
            cur_chunks.append(txt)

    if cur_chunks:
        paragraphs.append(f"**[{fmt_timestamp(cur_start)}]** " + " ".join(cur_chunks))

    return "\n\n".join(paragraphs) + "\n"


def cmd_check(_args: argparse.Namespace) -> None:
    print("Optional Media Tool Availability:")
    print(f"  edge-tts (article -> MP3)              : {'OK' if (has_module('edge_tts') or shutil.which('edge-tts')) else 'Not installed (pip install edge-tts)'}")
    print(f"  youtube-transcript-api (YT captions)   : {'OK' if has_module('youtube_transcript_api') else 'Not installed (pip install youtube-transcript-api)'}")
    print(f"  yt-dlp (fallback caption/audio fetch)  : {'OK' if shutil.which('yt-dlp') else 'Not installed (pip install yt-dlp)'}")


def cmd_clean_srt(args: argparse.Namespace) -> None:
    src = Path(args.input)
    if not src.exists():
        print(f"Error: file not found: {src}", file=sys.stderr)
        sys.exit(1)
    raw = src.read_text(encoding="utf-8", errors="replace")
    md = clean_subtitle_text(raw)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(md, encoding="utf-8")
    print(f"Cleaned subtitle saved to {out} ({len(md)} chars)")


def cmd_subtitles(args: argparse.Namespace) -> None:
    vid = extract_video_id(args.url)
    if not vid:
        print(f"Error: could not extract YouTube video ID from '{args.url}'", file=sys.stderr)
        sys.exit(1)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    # Strategy 1: youtube_transcript_api
    if has_module("youtube_transcript_api"):
        from youtube_transcript_api import YouTubeTranscriptApi  # type: ignore

        langs = [l.strip() for l in args.lang.split(",") if l.strip()]
        try:
            api = YouTubeTranscriptApi()
            if hasattr(api, "fetch"):
                fetched = api.fetch(vid, languages=langs)
                entries = [(float(x.start), str(x.text).replace("\n", " ").strip()) for x in fetched]
            else:
                fetched = YouTubeTranscriptApi.get_transcript(vid, languages=langs)
                entries = [(float(x["start"]), str(x["text"]).replace("\n", " ").strip()) for x in fetched]
            md = f"# Transcript ({vid})\n\nSource: https://www.youtube.com/watch?v={vid}\n\n" + entries_to_markdown(entries)
            out.write_text(md, encoding="utf-8")
            print(f"Fetched transcript via youtube-transcript-api -> {out}")
            return
        except Exception as e:
            print(f"youtube-transcript-api failed ({e}), trying yt-dlp fallback...", file=sys.stderr)

    # Strategy 2: yt-dlp
    if shutil.which("yt-dlp"):
        with tempfile.TemporaryDirectory() as tmp:
            cmd = [
                "yt-dlp",
                "--skip-download",
                "--write-subs",
                "--write-auto-subs",
                "--sub-langs",
                args.lang,
                "--sub-format",
                "vtt/srt",
                "-o",
                str(Path(tmp) / "%(id)s.%(ext)s"),
                f"https://www.youtube.com/watch?v={vid}",
            ]
            r = subprocess.run(cmd, capture_output=True, text=True)
            subs = list(Path(tmp).glob("*.vtt")) + list(Path(tmp).glob("*.srt"))
            if subs:
                raw = subs[0].read_text(encoding="utf-8", errors="replace")
                md = f"# Transcript ({vid})\n\nSource: https://www.youtube.com/watch?v={vid}\n\n" + clean_subtitle_text(raw)
                out.write_text(md, encoding="utf-8")
                print(f"Fetched transcript via yt-dlp -> {out}")
                return
            print(f"yt-dlp did not find English subtitles: {r.stderr}", file=sys.stderr)

    print(
        "No YouTube subtitle tool available. Install one with:\n"
        "  pip install youtube-transcript-api\n"
        "or\n"
        "  pip install yt-dlp",
        file=sys.stderr,
    )
    sys.exit(2)


def cmd_tts(args: argparse.Namespace) -> None:
    if args.file:
        text = Path(args.file).read_text(encoding="utf-8").strip()
    elif args.text:
        text = args.text.strip()
    else:
        print("Error: provide --text or --file.", file=sys.stderr)
        sys.exit(1)

    if not text:
        print("Error: input text is empty.", file=sys.stderr)
        sys.exit(1)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    if has_module("edge_tts"):
        import asyncio
        import edge_tts  # type: ignore

        async def _run() -> None:
            comm = edge_tts.Communicate(text, voice=args.voice, rate=args.rate)
            await comm.save(str(out))

        asyncio.run(_run())
        print(f"Generated MP3 ({args.voice}, rate={args.rate}) -> {out}")
        return

    if shutil.which("edge-tts"):
        cmd = ["edge-tts", "--voice", args.voice, f"--rate={args.rate}", "--text", text, "--write-media", str(out)]
        subprocess.run(cmd, check=True)
        print(f"Generated MP3 via edge-tts CLI -> {out}")
        return

    print(
        "edge-tts is not installed yet. Install it for free natural neural English audio:\n"
        "  pip install edge-tts",
        file=sys.stderr,
    )
    sys.exit(2)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Media & Listening Helper for English Immersion Coach")
    sub = p.add_subparsers(dest="command", required=True)

    pc = sub.add_parser("check", help="Check installed optional media tools")
    pc.set_defaults(func=cmd_check)

    psrt = sub.add_parser("clean-srt", help="Clean local .srt/.vtt file into Markdown")
    psrt.add_argument("--in", dest="input", required=True)
    psrt.add_argument("--out", required=True)
    psrt.set_defaults(func=cmd_clean_srt)

    psub = sub.add_parser("subtitles", help="Download YouTube subtitles as clean Markdown")
    psub.add_argument("--url", required=True)
    psub.add_argument("--out", required=True)
    psub.add_argument("--lang", default="en,en-US,en-GB")
    psub.set_defaults(func=cmd_subtitles)

    ptts = sub.add_parser("tts", help="Generate natural English MP3 for listening & shadowing")
    ptts.add_argument("--text", default="")
    ptts.add_argument("--file", default="")
    ptts.add_argument("--out", required=True)
    ptts.add_argument("--voice", default="en-US-AndrewNeural", help="e.g. en-US-AndrewNeural, en-US-AvaNeural, en-GB-RyanNeural")
    ptts.add_argument("--rate", default="+0%", help="e.g. -10% for shadowing, +0% normal")
    ptts.set_defaults(func=cmd_tts)

    return p


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
