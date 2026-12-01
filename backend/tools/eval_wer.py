"""Word / character error rate between a transcript and a human-corrected reference.

    python tools/eval_wer.py reference.txt transcript.txt

Both files may contain "[1.2s - 4.5s]:" timestamp prefixes; they are ignored.
Lower is better (0.00 = identical). Needs no extra packages.
"""
import re
import sys


def clean(text: str) -> str:
    text = re.sub(r"\[[^\]]*\]\s*:?", " ", text)             # [0.0s - 4.8s]:
    text = re.sub(r"[^\w\s]", " ", text, flags=re.UNICODE)   # punctuation (keeps Gujarati/Hindi letters and marks)
    return re.sub(r"\s+", " ", text).strip().lower()


def edit_distance(a: list, b: list) -> int:
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def rates(ref: str, hyp: str) -> tuple[float, float]:
    ref, hyp = clean(ref), clean(hyp)
    rw, hw = ref.split(), hyp.split()
    wer = edit_distance(rw, hw) / max(1, len(rw))
    cer = edit_distance(list(ref), list(hyp)) / max(1, len(ref))
    return wer, cer


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    ref, hyp = (open(p, encoding="utf-8").read() for p in sys.argv[1:])
    wer, cer = rates(ref, hyp)
    print(f"WER {wer:.1%}   CER {cer:.1%}   (reference words: {len(clean(ref).split())})")
