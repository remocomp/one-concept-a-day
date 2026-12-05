#!/usr/bin/env python3
"""Validate the concepts, generate narration, and assemble the static site in ./site.

Usage:
  python scripts/build.py                        # use existing narration only
  python scripts/build.py --tts                  # also create missing narration with edge-tts (CI)
  python scripts/build.py --allow-missing-audio  # local preview without narration

A concept with any failed check, or with incomplete Hebrew narration, is quarantined
(left out of the release), never shipped half working. If nothing survives, the build
fails and the live release stays as it is.
"""
import argparse
import asyncio
import hashlib
import json
import os
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
CONTENT = ROOT / "content"
AUDIO = ROOT / "audio"
SITE = ROOT / "site"

SCHEMA = 1
LANGS = ["he", "pt", "en"]
REQUIRED_AUDIO = ["he"]  # missing Hebrew blocks a concept; pt/en fall back to the device voice
VOICES = {"he": "he-IL-HilaNeural", "pt": "pt-PT-RaquelNeural", "en": "en-GB-SoniaNeural"}
RATE = "-8%"
CATS = {"thinking", "money", "people", "science", "nature", "body", "math", "creativity", "ethics", "growth"}
MAX_WORDS = {"hook": 30, "say": 55, "reveal": 70, "mission": 45, "dinner": 30, "idea": 30, "option": 10}


def audio_path(lang, text):
    h = hashlib.sha1(f"{VOICES[lang]}|{RATE}|{text}".encode("utf-8")).hexdigest()[:16]
    return f"audio/{lang}/{h}.mp3"


class Problems(list):
    def add(self, where, msg):
        self.append(f"{where}: {msg}")


def check_loc(obj, where, probs, limit=None):
    if not isinstance(obj, dict):
        probs.add(where, "missing localized text")
        return
    for lang in LANGS:
        v = obj.get(lang)
        if not isinstance(v, str) or not v.strip():
            probs.add(where, f"missing {lang}")
        elif limit and lang == "en" and len(v.split()) > limit:
            probs.add(where, f"too long for a child ({len(v.split())} words, limit {limit})")


def narration_items(c):
    """Every piece of text a child may need to hear, keyed by field."""
    items = {"title": c["title"], "idea": c["idea"], "hook": c["hook"], "reveal": c["reveal"],
             "mission": c["mission"], "dinner": c["dinner"]}
    for i, o in enumerate(c["options"]):
        items[f"options.{i}"] = o
    for i, s in enumerate(c["story"]):
        items[f"story.{i}"] = s["say"]
    return items


def validate(c, probs):
    w = f"concept {c.get('id', '?')}"
    if c.get("schema") != SCHEMA:
        probs.add(w, f"schema must be {SCHEMA}")
    if not isinstance(c.get("n"), int) or c["n"] < 1:
        probs.add(w, "needs a positive whole number n (its place in the line)")
    if c.get("cat") not in CATS:
        probs.add(w, f"cat must be one of {sorted(CATS)}")
    if not c.get("emoji"):
        probs.add(w, "needs an emoji for its album card")
    check_loc(c.get("title"), f"{w}.title", probs, 6)
    check_loc(c.get("idea"), f"{w}.idea", probs, MAX_WORDS["idea"])
    check_loc(c.get("hook"), f"{w}.hook", probs, MAX_WORDS["hook"])
    opts = c.get("options") or []
    if not 2 <= len(opts) <= 3:
        probs.add(w, "needs 2 or 3 guess options")
    for i, o in enumerate(opts):
        check_loc(o, f"{w}.options.{i}", probs, MAX_WORDS["option"])
    ans = c.get("answer", "missing")
    if ans != "missing" and ans is not None and not (isinstance(ans, int) and 0 <= ans < len(opts)):
        probs.add(w, "answer must be an option index, or null when there is no wrong answer")
    if ans == "missing":
        probs.add(w, "answer must be set (an index, or null)")
    story = c.get("story") or []
    if len(story) != 3:
        probs.add(w, "story needs exactly 3 panels")
    for i, s in enumerate(story):
        if not s.get("scene"):
            probs.add(f"{w}.story.{i}", "needs a scene")
        if s.get("mood") not in (None, "curious", "happy", "wow", "think", "sleepy"):
            probs.add(f"{w}.story.{i}", "unknown mood")
        check_loc(s.get("say"), f"{w}.story.{i}", probs, MAX_WORDS["say"])
    check_loc(c.get("reveal"), f"{w}.reveal", probs, MAX_WORDS["reveal"])
    check_loc(c.get("mission"), f"{w}.mission", probs, MAX_WORDS["mission"])
    check_loc(c.get("dinner"), f"{w}.dinner", probs, MAX_WORDS["dinner"])


def load_concepts():
    out = []
    for p in sorted((CONTENT / "concepts").glob("*.json")):
        data = json.loads(p.read_text(encoding="utf-8"))
        out.extend(data if isinstance(data, list) else [data])
    return out


async def synth(jobs, attempts=3):
    import edge_tts  # only needed with --tts

    sem = asyncio.Semaphore(4)

    async def one(lang, text, path):
        out = ROOT / path
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".part")
        for n in range(attempts):
            try:
                async with sem:
                    await asyncio.wait_for(
                        edge_tts.Communicate(text, VOICES[lang], rate=RATE).save(str(tmp)), timeout=45)
                if tmp.stat().st_size > 1000:
                    tmp.replace(out)
                    return True
            except Exception as e:  # network or service change
                print(f"  tts retry {n + 1} for {path}: {e}", file=sys.stderr)
                await asyncio.sleep(2 * (n + 1))
        return False

    return await asyncio.gather(*(one(*j) for j in jobs))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tts", action="store_true", help="generate missing narration with edge-tts")
    ap.add_argument("--allow-missing-audio", action="store_true", help="local preview without narration")
    args = ap.parse_args()

    ui = json.loads((CONTENT / "ui.json").read_text(encoding="utf-8"))
    raw = load_concepts()

    probs = Problems()
    for k, v in ui.items():
        check_loc(v, f"ui.{k}", probs)
    for cat in CATS:
        if f"cat.{cat}" not in ui:
            probs.add("ui", f"missing name for category {cat}")
    if probs:  # problems in shared UI text stop the build
        print("Build stopped:\n  " + "\n  ".join(probs), file=sys.stderr)
        sys.exit(1)

    quarantined = {}
    seen_ids, seen_n, seen_titles = {}, {}, {}
    good = []
    for c in raw:
        p = Problems()
        validate(c, p)
        cid = c.get("id")
        if not cid or cid in seen_ids:
            p.add(f"concept {cid}", "missing or duplicate id")
        if c.get("n") in seen_n:
            p.add(f"concept {cid}", f"same place n={c.get('n')} as {seen_n[c.get('n')]}")
        t = (c.get("title") or {}).get("en", "").strip().lower()
        if t and t in seen_titles:
            p.add(f"concept {cid}", f"same title as {seen_titles[t]} (duplicate idea?)")
        seen_ids[cid] = True
        seen_n.setdefault(c.get("n"), cid)
        seen_titles.setdefault(t, cid)
        if p:
            quarantined[cid] = list(p)
        else:
            good.append(c)

    # Narration
    wanted = []
    for c in good:
        for loc in narration_items(c).values():
            for lang in LANGS:
                wanted.append((lang, loc[lang], audio_path(lang, loc[lang])))
    for k, v in ui.items():
        if v.get("speak"):
            for lang in LANGS:
                wanted.append((lang, v[lang], audio_path(lang, v[lang])))
    missing = sorted({j for j in wanted if not (ROOT / j[2]).exists()})
    if missing and args.tts:
        print(f"Generating {len(missing)} narration clips…")
        asyncio.run(synth(missing))
    have = lambda p: (ROOT / p).exists()

    bundle_concepts = []
    for c in good:
        audio, incomplete = {}, []
        for field, loc in narration_items(c).items():
            audio[field] = {}
            for lang in LANGS:
                p = audio_path(lang, loc[lang])
                if have(p):
                    audio[field][lang] = p
                elif lang in REQUIRED_AUDIO:
                    incomplete.append(f"{field}/{lang}")
        if incomplete and not args.allow_missing_audio:
            quarantined[c["id"]] = [f"missing Hebrew narration: {', '.join(incomplete[:4])}…"]
            continue
        bundle_concepts.append({**c, "audio": audio})

    ui_audio = {}
    for k, v in ui.items():
        if v.get("speak"):
            ui_audio[k] = {lang: audio_path(lang, v[lang]) for lang in LANGS if have(audio_path(lang, v[lang]))}
            if not args.allow_missing_audio and "he" not in ui_audio[k]:
                print(f"Build stopped: missing Hebrew narration for UI line '{k}'", file=sys.stderr)
                sys.exit(1)

    for cid, why in quarantined.items():
        print(f"QUARANTINED {cid}:\n  " + "\n  ".join(why), file=sys.stderr)
    if not bundle_concepts:
        print("Build stopped: no concept passed the checks.", file=sys.stderr)
        sys.exit(1)

    # Release
    sha = os.environ.get("GITHUB_SHA", "")[:7] or "local"
    release = time.strftime("%Y%m%d-%H%M%S", time.gmtime()) + "-" + sha
    bundle = {"schema": SCHEMA, "release": release, "ui": ui, "uiAudio": ui_audio,
              "concepts": sorted(bundle_concepts, key=lambda c: c["n"])}

    if SITE.exists():
        shutil.rmtree(SITE)
    shutil.copytree(APP, SITE)
    (SITE / "sw.js").write_text((APP / "sw.js").read_text(encoding="utf-8").replace("__RELEASE__", release), encoding="utf-8")
    (SITE / "content").mkdir()
    (SITE / "content" / "bundle.json").write_text(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    used = set()
    for c in bundle_concepts:
        for per in c["audio"].values():
            used.update(per.values())
    for per in ui_audio.values():
        used.update(per.values())
    for p in sorted(used):
        dst = SITE / p
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / p, dst)
    (SITE / ".nojekyll").write_text("")

    files = ["./"] + sorted(
        str(p.relative_to(SITE)).replace(os.sep, "/")
        for p in SITE.rglob("*")
        if p.is_file() and p.name not in ("sw.js", ".nojekyll", "release.json")
        and not str(p.relative_to(SITE)).startswith("audio")  # narration is cached on demand
    )
    (SITE / "release.json").write_text(json.dumps({"release": release, "schema": SCHEMA, "files": files}, indent=1), encoding="utf-8")

    print(f"Release {release}: {len(bundle_concepts)} concepts, {len(used)} narration clips, "
          f"{len(quarantined)} quarantined, {len(files)} files.")


if __name__ == "__main__":
    main()
