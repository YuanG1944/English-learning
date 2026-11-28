#!/usr/bin/env python3
"""
FSRS-4.5 Spaced Repetition & Active-Reuse Manager for english-immersion-coach.
Pure Python standard library (no external dependencies).

Usage examples:
  python srs_fsrs.py add --term "hinge on" --meaning "depend critically on" --context "The deal hinges on regulatory approval." --lesson "2026-11-28-sample"
  python srs_fsrs.py due --limit 5
  python srs_fsrs.py review --id 1 --rating 3
  python srs_fsrs.py review --id "hinge on" --rating 4 --reused
  python srs_fsrs.py stats
  python srs_fsrs.py export-anki --out memory/anki-export.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

# FSRS-4.5 default weights (17 parameters)
W = [
    0.4072, 1.1829, 3.1262, 15.4722,  # w0..w3: initial stability for Again, Hard, Good, Easy
    7.2102, 0.5316, 1.0651, 0.0234,   # w4..w7: difficulty params
    1.616, 0.1544, 1.0824, 1.9813,    # w8..w11: recall stability params
    0.0953, 0.2975, 2.2042, 0.2407,   # w12..w15: forget stability + hard penalty
    2.9466,                            # w16: easy bonus
]
REQUEST_RETENTION = 0.90
MAX_INTERVAL = 365
FACTOR = 19 / 81
DECAY = -0.5

DEFAULT_DB = Path(__file__).resolve().parents[4] / "memory" / "vocab.json"


def today_str() -> str:
    return date.today().isoformat()


def parse_date(s: str | None) -> date:
    if not s:
        return date.today()
    return date.fromisoformat(s[:10])


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def init_stability(rating: int) -> float:
    return max(0.1, W[rating - 1])


def init_difficulty(rating: int) -> float:
    return clamp(W[4] - math.exp(W[5] * (rating - 1)) + 1.0, 1.0, 10.0)


def retrievability(elapsed_days: float, stability: float) -> float:
    if stability <= 0:
        return 0.0
    return (1.0 + FACTOR * max(0.0, elapsed_days) / stability) ** DECAY


def next_interval(stability: float) -> int:
    raw = (stability / FACTOR) * (REQUEST_RETENTION ** (1.0 / DECAY) - 1.0)
    return int(clamp(round(raw), 1, MAX_INTERVAL))


def next_difficulty(d: float, rating: int) -> float:
    d0_easy = init_difficulty(4)
    delta = -W[6] * (rating - 3)
    next_d = d + delta
    # Mean reversion toward initial difficulty of Easy/Good
    mean_reverted = W[7] * d0_easy + (1.0 - W[7]) * next_d
    return clamp(mean_reverted, 1.0, 10.0)


def next_recall_stability(d: float, s: float, r: float, rating: int) -> float:
    hard_penalty = W[15] if rating == 2 else 1.0
    easy_bonus = W[16] if rating == 4 else 1.0
    new_s = s * (
        1.0
        + math.exp(W[8])
        * (11.0 - d)
        * (s ** (-W[9]))
        * (math.exp(W[10] * (1.0 - r)) - 1.0)
        * hard_penalty
        * easy_bonus
    )
    return max(0.1, new_s)


def next_forget_stability(d: float, s: float, r: float) -> float:
    new_s = (
        W[11]
        * (d ** (-W[12]))
        * (((s + 1.0) ** W[13]) - 1.0)
        * math.exp(W[14] * (1.0 - r))
    )
    return max(0.1, min(new_s, s))


def load_db(db_path: Path) -> dict[str, Any]:
    if not db_path.exists():
        db_path.parent.mkdir(parents=True, exist_ok=True)
        return {"schema_version": 1, "cards": []}
    with db_path.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_db(db_path: Path, data: dict[str, Any]) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with db_path.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def find_card(cards: list[dict[str, Any]], key: str) -> dict[str, Any] | None:
    if key.isdigit():
        cid = int(key)
        for c in cards:
            if c.get("id") == cid:
                return c
    low = key.strip().lower()
    for c in cards:
        if str(c.get("term", "")).strip().lower() == low:
            return c
    return None


def cmd_add(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    data = load_db(db_path)
    cards = data.setdefault("cards", [])

    existing = find_card(cards, args.term)
    now = today_str()
    if existing:
        if args.meaning:
            existing["meaning"] = args.meaning
        if args.context:
            existing["context"] = args.context
        if args.contrast:
            existing["contrast"] = args.contrast
        if args.collocations:
            existing["collocations"] = args.collocations
        if args.register:
            existing["register"] = args.register
        if args.lesson and args.lesson not in existing.get("lessons", []):
            existing.setdefault("lessons", []).append(args.lesson)
        existing["updated_at"] = now
        save_db(db_path, data)
        print(f"Updated existing card #{existing['id']}: {existing['term']}")
        return

    next_id = max((c.get("id", 0) for c in cards), default=0) + 1
    # First review scheduled for tomorrow (day + 1)
    first_due = (date.today() + timedelta(days=1)).isoformat()
    card = {
        "id": next_id,
        "term": args.term.strip(),
        "meaning": args.meaning.strip(),
        "context": args.context.strip(),
        "contrast": (args.contrast or "").strip(),
        "collocations": (args.collocations or "").strip(),
        "register": (args.register or "neutral").strip(),
        "tags": [t.strip() for t in (args.tag or "").split(",") if t.strip()],
        "lessons": [args.lesson.strip()] if args.lesson else [],
        "created_at": now,
        "updated_at": now,
        "state": "new",
        "stability": 0.0,
        "difficulty": 0.0,
        "reps": 0,
        "lapses": 0,
        "active_reuses": 0,
        "last_review": None,
        "next_review": first_due,
    }
    cards.append(card)
    save_db(db_path, data)
    print(f"Added card #{next_id}: '{card['term']}' (first review: {first_due})")


def priority_key(card: dict[str, Any], ref_date: date) -> tuple[float, int, float, int]:
    due_d = parse_date(card.get("next_review"))
    overdue_days = (ref_date - due_d).days
    stability = float(card.get("stability") or 0.5)
    overdue_ratio = overdue_days / max(1.0, stability)
    lapses = int(card.get("lapses") or 0)
    # Sort descending by overdue_ratio, lapses; ascending by stability, id
    return (-overdue_ratio, -lapses, stability, int(card.get("id", 0)))


def cmd_due(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    data = load_db(db_path)
    cards = data.get("cards", [])
    ref = date.today()

    due_cards = [c for c in cards if parse_date(c.get("next_review")) <= ref]
    due_cards.sort(key=lambda c: priority_key(c, ref))

    if args.include_upcoming and len(due_cards) < args.limit:
        upcoming = [c for c in cards if c not in due_cards]
        upcoming.sort(key=lambda c: (parse_date(c.get("next_review")), -int(c.get("lapses", 0))))
        due_cards.extend(upcoming[: max(0, args.limit - len(due_cards))])

    selected = due_cards[: args.limit]
    if args.json:
        print(json.dumps(selected, ensure_ascii=False, indent=2))
        return

    if not selected:
        print(f"No cards due today ({ref.isoformat()}). Total cards in bank: {len(cards)}.")
        return

    print(f"Due cards ({len(selected)} shown / {len([c for c in cards if parse_date(c.get('next_review')) <= ref])} total due on {ref.isoformat()}):")
    for c in selected:
        overdue = (ref - parse_date(c.get("next_review"))).days
        print(
            f"  #{c['id']} [{c['state']}|S={c['stability']:.1f}d|lapses={c['lapses']}|reuses={c.get('active_reuses', 0)}|overdue={overdue}d] "
            f"{c['term']} — {c['meaning']}"
        )
        if c.get("context"):
            print(f"      Context: {c['context']}")


def cmd_review(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    data = load_db(db_path)
    cards = data.get("cards", [])
    card = find_card(cards, args.id)
    if not card:
        print(f"Error: card '{args.id}' not found.", file=sys.stderr)
        sys.exit(1)

    rating = int(args.rating)
    if rating not in (1, 2, 3, 4):
        print("Error: rating must be 1 (Again), 2 (Hard), 3 (Good), or 4 (Easy).", file=sys.stderr)
        sys.exit(1)

    ref = date.today()
    if card.get("reps", 0) == 0 or card.get("stability", 0.0) <= 0:
        new_s = init_stability(rating)
        new_d = init_difficulty(rating)
        if rating == 1:
            card["lapses"] = int(card.get("lapses", 0)) + 1
            interval = 1
            card["state"] = "relearning"
        else:
            interval = next_interval(new_s)
            card["state"] = "review"
    else:
        elapsed = max(1, (ref - parse_date(card.get("last_review"))).days)
        old_s = float(card["stability"])
        old_d = float(card["difficulty"])
        r = retrievability(elapsed, old_s)
        new_d = next_difficulty(old_d, rating)
        if rating == 1:
            new_s = next_forget_stability(old_d, old_s, r)
            card["lapses"] = int(card.get("lapses", 0)) + 1
            interval = 1
            card["state"] = "relearning"
        else:
            new_s = next_recall_stability(old_d, old_s, r, rating)
            interval = next_interval(new_s)
            card["state"] = "mature" if new_s >= 21.0 else "review"

    card["stability"] = round(new_s, 2)
    card["difficulty"] = round(new_d, 2)
    card["reps"] = int(card.get("reps", 0)) + 1
    if args.reused:
        card["active_reuses"] = int(card.get("active_reuses", 0)) + 1
    card["last_review"] = ref.isoformat()
    card["next_review"] = (ref + timedelta(days=interval)).isoformat()
    card["updated_at"] = ref.isoformat()

    save_db(db_path, data)
    labels = {1: "Again", 2: "Hard", 3: "Good", 4: "Easy"}
    print(
        f"Reviewed #{card['id']} '{card['term']}' -> {labels[rating]} | "
        f"S={card['stability']}d, D={card['difficulty']}, next={card['next_review']} (+{interval}d), "
        f"reuses={card['active_reuses']}"
    )


def cmd_stats(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    data = load_db(db_path)
    cards = data.get("cards", [])
    ref = date.today()
    due = sum(1 for c in cards if parse_date(c.get("next_review")) <= ref)
    new_cnt = sum(1 for c in cards if c.get("state") == "new")
    mature = sum(1 for c in cards if float(c.get("stability", 0)) >= 21.0)
    reuses = sum(int(c.get("active_reuses", 0)) for c in cards)
    lapses = sum(int(c.get("lapses", 0)) for c in cards)

    print(f"Vocab Bank Stats ({db_path.name})")
    print(f"  Total cards   : {len(cards)}")
    print(f"  Due today     : {due}")
    print(f"  New / Unseen  : {new_cnt}")
    print(f"  Mature (>=21d): {mature}")
    print(f"  Active reuses : {reuses}")
    print(f"  Total lapses  : {lapses}")


def cmd_list(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    data = load_db(db_path)
    cards = data.get("cards", [])
    if args.lesson:
        cards = [c for c in cards if args.lesson in c.get("lessons", [])]
    if not cards:
        print("No cards found.")
        return
    for c in cards:
        print(
            f"#{c['id']:>3} | {c['term']:<28} | {c['state']:<10} | "
            f"S={c['stability']:>5.1f}d | next={c['next_review']} | {c['meaning']}"
        )


def cmd_export_anki(args: argparse.Namespace) -> None:
    db_path = Path(args.db)
    data = load_db(db_path)
    cards = data.get("cards", [])
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["Front", "Back", "Context", "Contrast", "Collocations", "Tags"])
        for c in cards:
            tags = " ".join(c.get("tags", []) + c.get("lessons", []))
            writer.writerow([
                c.get("term", ""),
                c.get("meaning", ""),
                c.get("context", ""),
                c.get("contrast", ""),
                c.get("collocations", ""),
                tags,
            ])
    print(f"Exported {len(cards)} cards to {out}")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="FSRS-4.5 Vocabulary Scheduler")
    p.add_argument("--db", default=str(DEFAULT_DB), help="Path to vocab.json")
    sub = p.add_subparsers(dest="command", required=True)

    pa = sub.add_parser("add", help="Add or update a vocabulary/collocation card")
    pa.add_argument("--term", required=True)
    pa.add_argument("--meaning", required=True)
    pa.add_argument("--context", default="")
    pa.add_argument("--contrast", default="")
    pa.add_argument("--collocations", default="")
    pa.add_argument("--register", default="neutral")
    pa.add_argument("--lesson", default="")
    pa.add_argument("--tag", default="")
    pa.set_defaults(func=cmd_add)

    pd = sub.add_parser("due", help="List due cards prioritized for review")
    pd.add_argument("--limit", type=int, default=5)
    pd.add_argument("--include-upcoming", action="store_true")
    pd.add_argument("--json", action="store_true")
    pd.set_defaults(func=cmd_due)

    pr = sub.add_parser("review", help="Record a review outcome using FSRS-4.5")
    pr.add_argument("--id", required=True, help="Card numeric ID or exact term")
    pr.add_argument("--rating", required=True, type=int, choices=[1, 2, 3, 4])
    pr.add_argument("--reused", action="store_true", help="Mark as actively reused in writing/speaking")
    pr.set_defaults(func=cmd_review)

    ps = sub.add_parser("stats", help="Show vocabulary bank statistics")
    ps.set_defaults(func=cmd_stats)

    pl = sub.add_parser("list", help="List all cards or filter by lesson")
    pl.add_argument("--lesson", default="")
    pl.set_defaults(func=cmd_list)

    pe = sub.add_parser("export-anki", help="Export cards to Anki-importable CSV")
    pe.add_argument("--out", default="memory/anki-export.csv")
    pe.set_defaults(func=cmd_export_anki)

    return p


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
