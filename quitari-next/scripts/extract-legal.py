"""Extract the legal notice text from the original Quitari HTML.

Usage:  python -I scripts/extract-legal.py <path-to-quitari.html> scripts/legal.json

The HTML is untrusted data. It is read as text and sliced with regular expressions.
Nothing in it is executed, parsed as a browser DOM, or loaded anywhere.
"""

import html
import json
import re
import sys

ANCHOR = 'id="legalNoticeOverlay"'


def clean(fragment: str) -> str:
    """Strip tags, unescape entities, and collapse whitespace. Output is plain text."""
    text = re.sub(r"<[^>]*>", "", fragment)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: python -I scripts/extract-legal.py <quitari.html> <out.json>")
    html_path, out_path = sys.argv[1], sys.argv[2]
    with open(html_path, "rb") as fh:
        raw = fh.read().decode("utf-8", errors="replace")

    if raw.count(ANCHOR) != 1:
        raise SystemExit(f"expected exactly one {ANCHOR}, found {raw.count(ANCHOR)}")
    start = raw.index(ANCHOR)
    # The overlay ends before the "J'ai lu et j'accepte" button. That button is not part of the notice.
    end = raw.index("<button", start)
    block = raw[start:end]

    headings = [clean(m) for m in re.findall(r"<h2[^>]*>(.*?)</h2>", block, flags=re.S)]
    title_match = re.search(r"<h1[^>]*>(.*?)</h1>", block, flags=re.S)
    if not title_match:
        raise SystemExit("title <h1> not found")
    title = clean(title_match.group(1))

    # Paragraphs are grouped under the <h2> that comes before them.
    sections = []
    parts = re.split(r"(<h2[^>]*>.*?</h2>)", block, flags=re.S)
    current = None
    for part in parts:
        h2 = re.match(r"<h2[^>]*>(.*?)</h2>", part, flags=re.S)
        if h2:
            current = {"heading": clean(h2.group(1)), "paragraphs": []}
            sections.append(current)
        elif current is not None:
            for p in re.findall(r"<p[^>]*>(.*?)</p>", part, flags=re.S):
                current["paragraphs"].append(clean(p))

    result = {
        "source": "quitari.html#legalNoticeOverlay",
        "title": title,
        "sections": sections,
        "headingCount": len(headings),
    }
    with open(out_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    print(f"title: {title}")
    for s in sections:
        print(f"{s['heading']} -> {len(s['paragraphs'])} paragraph(s)")


if __name__ == "__main__":
    main()
