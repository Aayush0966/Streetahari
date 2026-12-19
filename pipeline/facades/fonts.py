"""Font loading with a fallback chain, so painters run on any machine.

The painters name a preferred font (an absolute path or a bare file name).
That exact font is used when it exists, so output is unchanged on a machine
that has it. Otherwise the same file name is looked up in the usual font
directories (distros disagree: Debian puts Liberation under
``/usr/share/fonts/truetype/liberation``, Arch under
``/usr/share/fonts/liberation``), then a short list of widely installed
substitutes for the same kind of face, and finally Pillow's bundled default
font. Loading therefore never fails just because e.g. FreeFont is absent,
as on the GitHub runner.
"""

from __future__ import annotations

from functools import cache
from pathlib import Path

from PIL import ImageFont

FONT_DIRS = (
    Path("/usr/share/fonts"),
    Path("/usr/local/share/fonts"),
    Path.home() / ".local" / "share" / "fonts",
    Path.home() / ".fonts",
    Path("/Library/Fonts"),
    Path("C:/Windows/Fonts"),
)

# Substitutes by kind of face, most faithful first. Devanagari signs need a
# face that actually carries the script, so Noto Sans Devanagari leads there;
# the generic bold faces after it only keep the painter running.
_FALLBACKS: dict[str, tuple[str, ...]] = {
    "devanagari": (
        "NotoSansDevanagari-Bold.ttf",
        "NotoSansDevanagari-Regular.ttf",
        "FreeSansBold.ttf",
        "FreeSans.ttf",
        "NotoSans-Bold.ttf",
        "DejaVuSans-Bold.ttf",
        "LiberationSans-Bold.ttf",
    ),
    "serif-italic": (
        "LiberationSerif-Italic.ttf",
        "DejaVuSerif-Italic.ttf",
        "NotoSerif-Italic.ttf",
        "FreeSerifItalic.ttf",
        "LiberationSerif-Regular.ttf",
        "DejaVuSerif.ttf",
    ),
    "serif-bold": (
        "LiberationSerif-Bold.ttf",
        "DejaVuSerif-Bold.ttf",
        "NotoSerif-Bold.ttf",
        "FreeSerifBold.ttf",
        "LiberationSerif-Regular.ttf",
        "DejaVuSerif.ttf",
    ),
    "serif": (
        "LiberationSerif-Regular.ttf",
        "DejaVuSerif.ttf",
        "NotoSerif-Regular.ttf",
        "FreeSerif.ttf",
    ),
    "sans-bold": (
        "LiberationSans-Bold.ttf",
        "DejaVuSans-Bold.ttf",
        "NotoSans-Bold.ttf",
        "FreeSansBold.ttf",
        "LiberationSans-Regular.ttf",
        "DejaVuSans.ttf",
        "NotoSans-Regular.ttf",
        "FreeSans.ttf",
    ),
    "sans": (
        "LiberationSans-Regular.ttf",
        "DejaVuSans.ttf",
        "NotoSans-Regular.ttf",
        "FreeSans.ttf",
    ),
}


def _kind(name: str) -> str:
    low = name.lower()
    if "devanagari" in low or "freesansbold" in low:
        # FreeSansBold is the Devanagari face in paint.py (it has the script).
        return "devanagari"
    if "serif" in low:
        if "italic" in low:
            return "serif-italic"
        if "bold" in low:
            return "serif-bold"
        return "serif"
    if "bold" in low:
        return "sans-bold"
    return "sans"


@cache
def _find(filename: str) -> str | None:
    """Locate a font file by name in the usual font directories."""
    for root in FONT_DIRS:
        if not root.is_dir():
            continue
        direct = root / filename
        if direct.is_file():
            return str(direct)
        match = next(root.rglob(filename), None)
        if match is not None:
            return str(match)
    return None


@cache
def _resolve(preferred: str) -> str | None:
    """First existing font for a preferred path/name, or None for the default."""
    if Path(preferred).is_file():
        return preferred
    name = Path(preferred).name
    candidates = (name, *_FALLBACKS[_kind(name)])
    for candidate in dict.fromkeys(candidates):
        found = _find(candidate)
        if found is not None:
            return found
    return None


def load_font(preferred: str | Path, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Load `preferred` at `size`, falling back as described above."""
    resolved = _resolve(str(preferred))
    if resolved is not None:
        try:
            return ImageFont.truetype(resolved, size)
        except OSError:
            pass  # unreadable/corrupt file: fall through to the default
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Pillow < 10.1 has no size argument
        return ImageFont.load_default()
