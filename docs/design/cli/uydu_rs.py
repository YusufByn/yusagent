"""yusAgent (YA-10, ticket 56): writes `crates/pa-tui/src/ya_cli/uydu_pixels.rs` from
`uydu-pixels.json`: for the panel (24 x 20) and the home screen (34 x 30), the five states without
the moon and the moon's 14 images (PR 4: the moon turns, answer 11: at rest it shows image 0).
One letter per color, `.` transparent.

    python3 docs/design/cli/uydu_rs.py
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "docs/design/cli/uydu-pixels.json"
TARGET = ROOT / "crates/pa-tui/src/ya_cli/uydu_pixels.rs"
STATES = ["working", "thinking", "done", "failed", "stopped"]
SIZES = [("PANEL", "24x20"), ("WELCOME", "34x30")]


def grid(rows: list, palette: list) -> list[str]:
    out = []
    for row in rows:
        line = ""
        for color in row:
            if color is None:
                line += "."
                continue
            if color not in palette:
                palette.append(color)
            line += chr(ord("a") + palette.index(color))
        out.append(line)
    return out


def main() -> None:
    sizes = json.loads(SOURCE.read_text())["sizes"]
    palette: list[str] = []
    arts = {}
    for name, key in SIZES:
        size = sizes[key]
        arts[name] = (
            int(key.split("x")[0]),
            [grid(size["states"][state], palette) for state in STATES],
            [grid(frame, palette) for frame in size["moon_frames"]],
        )
    out = [
        "//! yusAgent (YA-10, ticket 56): Uydu's pixels, written by `docs/design/cli/uydu_rs.py` from",
        "//! `docs/design/cli/uydu-pixels.json` (do not edit by hand). One letter per [`PALETTE`] color,",
        "//! `.` transparent. The moon's images are laid over a state: they already hide the moon behind",
        "//! the orb.",
        "",
        "/// The colors, `a` first.",
        "pub(super) const PALETTE: [(u8, u8, u8); %d] = [" % len(palette),
    ]
    for color in palette:
        r, g, b = (int(color[i : i + 2], 16) for i in (1, 3, 5))
        out.append(f"    (0x{r:02x}, 0x{g:02x}, 0x{b:02x}),")
    out.append("];")
    out += [
        "",
        "/// One size of the drawing.",
        "pub(super) struct Art {",
        "    /// Columns (pixels per row).",
        "    pub(super) width: usize,",
        "    /// Working, thinking, done, failed, stopped.",
        "    pub(super) states: [&'static [&'static str]; 5],",
        "    /// The moon's images, 200 ms each.",
        "    pub(super) moon: [&'static [&'static str]; %d]," % len(arts["PANEL"][2]),
        "}",
    ]
    for name, (width, states, moons) in arts.items():
        out.append("")
        out.append(f"pub(super) const {name}: Art = Art {{")
        out.append(f"    width: {width},")
        out.append("    states: [")
        for state in STATES:
            out.append(f"        &{name}_{state.upper()},")
        out.append("    ],")
        out.append("    moon: [")
        for index in range(len(moons)):
            out.append(f"        &{name}_MOON_{index},")
        out.append("    ],")
        out.append("};")
        rows = len(states[0])
        for state, lines in zip(STATES, states):
            out.append("")
            out.append(f"const {name}_{state.upper()}: [&str; {rows}] = [")
            out += [f'    "{line}",' for line in lines]
            out.append("];")
        for index, lines in enumerate(moons):
            out.append("")
            out.append(f"const {name}_MOON_{index}: [&str; {rows}] = [")
            out += [f'    "{line}",' for line in lines]
            out.append("];")
    TARGET.write_text("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
