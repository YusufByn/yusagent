"""yusAgent (YA-10, ticket 56): writes `crates/pa-tui/src/ya_cli/uydu_pixels.rs` from
`uydu-pixels.json`: the 24 x 20 grids of four states (`thinking` comes with the animation, PR 4), each with the moon's first image laid
over it (answer 11: Uydu at rest shows `moon_frames[0]`). One letter per color, `.` transparent.

    python3 docs/design/cli/uydu_rs.py
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "docs/design/cli/uydu-pixels.json"
TARGET = ROOT / "crates/pa-tui/src/ya_cli/uydu_pixels.rs"
STATES = ["working", "done", "failed", "stopped"]


def main() -> None:
    size = json.loads(SOURCE.read_text())["sizes"]["24x20"]
    moon = size["moon_frames"][0]
    palette: list[str] = []
    grids = {}
    for state in STATES:
        rows = []
        for y, row in enumerate(size["states"][state]):
            line = ""
            for x, color in enumerate(row):
                color = moon[y][x] or color
                if color is None:
                    line += "."
                    continue
                if color not in palette:
                    palette.append(color)
                line += chr(ord("a") + palette.index(color))
            rows.append(line)
        grids[state] = rows
    out = [
        "//! yusAgent (YA-10, ticket 56): Uydu's 24 x 20 pixels, written by",
        "//! `docs/design/cli/uydu_rs.py` from `docs/design/cli/uydu-pixels.json` (do not edit by hand).",
        "//! Each state with the moon's first image laid over it; one letter per [`PALETTE`] color, `.`",
        "//! transparent.",
        "",
        "/// The colors, `a` first.",
        "pub(super) const PALETTE: [(u8, u8, u8); %d] = [" % len(palette),
    ]
    for color in palette:
        r, g, b = (int(color[i : i + 2], 16) for i in (1, 3, 5))
        out.append(f"    (0x{r:02x}, 0x{g:02x}, 0x{b:02x}),")
    out.append("];")
    for state in STATES:
        out.append("")
        out.append(f"pub(super) const {state.upper()}: [&str; 20] = [")
        for line in grids[state]:
            out.append(f'    "{line}",')
        out.append("];")
    TARGET.write_text("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
