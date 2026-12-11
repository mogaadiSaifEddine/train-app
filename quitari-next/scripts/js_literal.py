"""Hand-written tokenizer for the JavaScript literal subset used by the source page.

Only data literals are supported: objects, arrays, single/double quoted strings,
numbers, true/false/null, and // and /* */ comments. Nothing is evaluated.
"""
from __future__ import annotations

import re

_NUM_RE = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")
_IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
_ESC = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}


class LiteralError(ValueError):
    pass


def match_end(text: str, start: int) -> int:
    """Return the index of the bracket that closes the one at `start`.

    Strings and comments are skipped so brackets inside them are ignored.
    """
    pairs = {"[": "]", "{": "}", "(": ")"}
    stack: list[str] = []
    i = start
    n = len(text)
    while i < n:
        c = text[i]
        if c in "\"'`":
            i = _skip_string(text, i)
            continue
        if text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j + 1
            continue
        if text.startswith("/*", i):
            j = text.find("*/", i + 2)
            if j < 0:
                raise LiteralError("unterminated block comment")
            i = j + 2
            continue
        if c in pairs:
            stack.append(pairs[c])
        elif c in "]})":
            if not stack or stack.pop() != c:
                raise LiteralError(f"unbalanced {c} at {i}")
            if not stack:
                return i
        i += 1
    raise LiteralError("literal never closed")


def _skip_string(text: str, i: int) -> int:
    quote = text[i]
    i += 1
    while i < len(text):
        c = text[i]
        if c == "\\":
            i += 2
            continue
        if c == quote:
            return i + 1
        i += 1
    raise LiteralError("unterminated string")


class Parser:
    def __init__(self, text: str):
        self.s = text
        self.i = 0
        self.comments: list[tuple[int, str]] = []  # (index, comment text)

    def ws(self) -> None:
        s, n = self.s, len(self.s)
        while self.i < n:
            c = s[self.i]
            if c.isspace() or c == ",":
                if c == ",":
                    # commas are only separators; the callers check them explicitly
                    break
                self.i += 1
            elif s.startswith("//", self.i):
                j = s.find("\n", self.i)
                end = n if j < 0 else j
                self.comments.append((self.i, s[self.i + 2 : end].strip()))
                self.i = end
            elif s.startswith("/*", self.i):
                j = s.find("*/", self.i + 2)
                self.comments.append((self.i, s[self.i + 2 : j].strip()))
                self.i = j + 2
            else:
                break

    def skip_ws_and_commas(self) -> None:
        while True:
            self.ws()
            if self.i < len(self.s) and self.s[self.i] == ",":
                self.i += 1
            else:
                return

    def value(self):
        self.skip_ws_and_commas()
        s = self.s
        if self.i >= len(s):
            raise LiteralError("unexpected end")
        c = s[self.i]
        if c == "{":
            return self.obj()
        if c == "[":
            return self.arr()
        if c in "\"'":
            return self.string()
        m = _NUM_RE.match(s, self.i)
        if m and (c.isdigit() or c in "+-."):
            self.i = m.end()
            text = m.group(0)
            return float(text) if any(ch in text for ch in ".eE") else int(text)
        m = _IDENT_RE.match(s, self.i)
        if m:
            word = m.group(0)
            if word in ("true", "false", "null"):
                self.i = m.end()
                return {"true": True, "false": False, "null": None}[word]
        raise LiteralError(f"unexpected token at {self.i}: {s[self.i:self.i+30]!r}")

    def string(self) -> str:
        s = self.s
        quote = s[self.i]
        self.i += 1
        out: list[str] = []
        while True:
            if self.i >= len(s):
                raise LiteralError("unterminated string")
            c = s[self.i]
            if c == quote:
                self.i += 1
                return "".join(out)
            if c == "\\":
                nxt = s[self.i + 1]
                if nxt == "u":
                    out.append(chr(int(s[self.i + 2 : self.i + 6], 16)))
                    self.i += 6
                    continue
                if nxt == "x":
                    out.append(chr(int(s[self.i + 2 : self.i + 4], 16)))
                    self.i += 4
                    continue
                out.append(_ESC.get(nxt, nxt))
                self.i += 2
                continue
            out.append(c)
            self.i += 1

    def obj(self, positions: dict | None = None) -> dict:
        s = self.s
        self.i += 1
        out: dict = {}
        while True:
            self.skip_ws_and_commas()
            if self.i >= len(s):
                raise LiteralError("unterminated object")
            if s[self.i] == "}":
                self.i += 1
                return out
            entry_start = self.i
            c = s[self.i]
            if c in "\"'":
                key = self.string()
            else:
                m = _IDENT_RE.match(s, self.i) or _NUM_RE.match(s, self.i)
                if not m:
                    raise LiteralError(f"bad key at {self.i}")
                key = m.group(0)
                self.i = m.end()
            self.ws()
            if s[self.i] != ":":
                raise LiteralError(f"expected ':' at {self.i}")
            self.i += 1
            if key in out:
                raise LiteralError(f"duplicate key {key!r}")
            if positions is not None:
                positions[key] = entry_start
            out[key] = self.value()

    def arr(self, positions: list | None = None) -> list:
        s = self.s
        self.i += 1
        out: list = []
        while True:
            self.skip_ws_and_commas()
            if self.i >= len(s):
                raise LiteralError("unterminated array")
            if s[self.i] == "]":
                self.i += 1
                return out
            if positions is not None:
                positions.append(self.i)
            out.append(self.value())


def parse_literal(text: str):
    """Parse a complete JS data literal (object or array).

    Returns (value, comments, positions). `comments` is a list of (index, text)
    and `positions` holds the start index of each top-level entry (dict for an
    object, list for an array), so callers can relate comments to entries.
    """
    p = Parser(text)
    p.skip_ws_and_commas()
    if text[p.i] == "{":
        positions: dict | list = {}
        value = p.obj(positions)
    elif text[p.i] == "[":
        positions = []
        value = p.arr(positions)
    else:
        raise LiteralError("literal must start with { or [")
    p.ws()
    if p.i != len(text):
        raise LiteralError(f"trailing text at {p.i}")
    return value, p.comments, positions
