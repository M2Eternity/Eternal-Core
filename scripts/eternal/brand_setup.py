"""Rebrand Aster's installer as Core at build time, without editing upstream's files in git.

Run by .github/workflows/build-check.yml on the checkout, before src-tauri/setup/Build.ps1
compiles Setup.cs. It only touches text inside C# string literals and two XAML titles; code,
resource names (Aster.msi), feature ids (AsterDesktop) and the data folder stay as they are.
In Window.xaml it also swaps Aster's art for Core's final Mark V mark (1.2.0): the header's
«aster» wordmark becomes the keyhole mark and CORE, the title bar's «a» the small mark, Aster's
yellow point of light Core's crimson; the animated eye stays in the tree (Setup.cs drives it) but
is hidden. The window icon (src-tauri/icons/setup.ico) is Core's in git.

Usage: python scripts/eternal/brand_setup.py [repo root]
"""
import re
import sys
from pathlib import Path

NAME = "Core"
# The app still keeps its data in %LOCALAPPDATA%\Aster (paths.rs ROOT_NAME), so the uninstaller's
# data folder must keep that name.
KEEP_LINES = ('Path.Combine(Local, "Aster")',)

LITERAL = re.compile(r'"(?:[^"\\\n]|\\.)*"')
WORD = re.compile(r"\bAster\b(?!\.\w)")  # not Aster.msi (AsterOptions has no word break)
FRENCH_ELISION = re.compile(r"d’Aster\b")


def brand_literal(match: re.Match) -> str:
    text = FRENCH_ELISION.sub(f"de {NAME}", match.group(0))
    return WORD.sub(NAME, text)


def brand_cs(path: Path) -> int:
    out, changed = [], 0
    for line in path.read_text(encoding="utf-8").splitlines(keepends=True):
        if not any(keep in line for keep in KEEP_LINES):
            new = LITERAL.sub(brand_literal, line)
            changed += new != line
            line = new
        out.append(line)
    path.write_text("".join(out), encoding="utf-8")
    return changed


def brand_xaml(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    new = text.replace('Title="Aster Setup"', f'Title="{NAME} Setup"').replace('Text="Aster Setup"', f'Text="{NAME} Setup"')
    path.write_text(new, encoding="utf-8")
    return text.count('"Aster Setup"')


# Core's mark in WPF path markup, from the final Mark V files (src/eternal/shell/geometry.ts).
FRAME = ("M 92 147.34 A 61.08 61.08 0 1 1 164 147.34 L 183.91 234.92 L 72.09 234.92 Z "
         "M 111.35 138.32 A 43.62 43.62 0 1 1 144.65 138.32 L 162.34 217.53 L 93.66 217.53 Z")
ORBIT_BACK = ("M 28.58 194.77 A 112.65 45.86 -26.76 0 1 107.86 101.9 A 112.65 45.86 -26.76 0 1 229.67 93.37 L 219.42 97.23 "
              "A 101.76 34.65 -26.76 0 0 112.53 111.16 A 101.76 34.65 -26.76 0 0 37.78 188.82 Z")
ORBIT_FRONT = ("M 229.1 92.12 A 112.65 45.86 -26.76 0 1 149.16 183.79 A 112.65 45.86 -26.76 0 1 27.92 193.57 L 37.27 187.91 "
               "A 101.76 34.65 -26.76 0 0 143.73 173.03 A 101.76 34.65 -26.76 0 0 218.99 96.28 Z")
HEART_OUTER = [
    "M -8.22 -32.98 A 33.98 33.98 0 0 0 -32.67 9.37 L -22.36 6.41 A 23.26 23.26 0 0 1 -5.63 -22.57 Z",
    "M -24.45 23.61 A 33.98 33.98 0 0 0 24.45 23.61 L 16.73 16.16 A 23.26 23.26 0 0 1 -16.73 16.16 Z",
    "M 32.67 9.37 A 33.98 33.98 0 0 0 8.22 -32.98 L 5.63 -22.57 A 23.26 23.26 0 0 1 22.36 6.41 Z",
]
HEART_INNER = [
    "M 16.29 -13.67 A 21.27 21.27 0 0 0 -16.29 -13.67 L -9.95 -8.35 A 12.99 12.99 0 0 1 9.95 -8.35 Z",
    "M -19.98 -7.27 A 21.27 21.27 0 0 0 -3.69 20.94 L -2.26 12.79 A 12.99 12.99 0 0 1 -12.21 -4.44 Z",
    "M 3.69 20.94 A 21.27 21.27 0 0 0 19.98 -7.27 L 12.21 -4.44 A 12.99 12.99 0 0 1 2.26 12.79 Z",
]
LETTERS = (
    "M 0 11 C 0 4.2 4.5 0 11.5 0 H 32 V 6.6 H 12.2 C 9 6.6 7.2 8.4 7.2 11.6 V 28.4 C 7.2 31.6 9 33.4 12.2 33.4 H 32 V 40 H 11.5 C 4.5 40 0 35.8 0 29 Z "
    "M 44 11 C 44 4.2 48.5 0 55.5 0 H 68.5 C 75.5 0 80 4.2 80 11 V 29 C 80 35.8 75.5 40 68.5 40 H 55.5 C 48.5 40 44 35.8 44 29 Z "
    "M 51.2 11.6 V 28.4 C 51.2 31.6 53 33.4 56.2 33.4 H 67.8 C 71 33.4 72.8 31.6 72.8 28.4 V 11.6 C 72.8 8.4 71 6.6 67.8 6.6 H 56.2 C 53 6.6 51.2 8.4 51.2 11.6 Z "
    "M 94 0 H 118 C 124.8 0 129 4.2 129 10.8 C 129 16 125.8 19.8 120.5 21.2 L 130 40 H 121.8 L 113 22.6 H 101.2 V 40 H 94 Z "
    "M 101.2 6.6 V 16.2 H 117.2 C 120.2 16.2 121.8 14.4 121.8 11.4 C 121.8 8.4 120.2 6.6 117.2 6.6 Z "
    "M 142 0 H 174 V 6.6 H 149.2 V 16.5 H 170 V 23.1 H 149.2 V 33.4 H 174 V 40 H 142 Z"
)


def mark_xaml(matrix: str) -> str:
    """The keyhole mark in its own 256 box, placed by a MatrixTransform (m11,m12,m21,m22,dx,dy)."""
    heart = ('<Ellipse Canvas.Left="-26.61" Canvas.Top="-26.61" Width="53.22" Height="53.22" Fill="#4A1120"/>'
             + "".join(f'<Path Data="{d}" Fill="#6E1526" Stroke="#E0314A" StrokeThickness="1.78"/>' for d in HEART_OUTER)
             + "".join(f'<Path Data="{d}" Fill="#E0314A"/>' for d in HEART_INNER)
             + '<Ellipse Canvas.Left="-9.53" Canvas.Top="-9.53" Width="19.06" Height="19.06" Stroke="#E0314A" StrokeThickness="2.93"/>'
             + '<Ellipse Canvas.Left="-8.07" Canvas.Top="-8.07" Width="16.14" Height="16.14" Fill="#FFFFFF"/>')
    return (f'<Canvas Width="256" Height="256" RenderTransform="{matrix}">'
            f'<Path Data="{ORBIT_BACK}" Fill="#DCE4EE" Opacity="0.88"/>'
            f'<Path Data="F0 {FRAME}" Fill="#DCE4EE"/>'
            f'<Canvas Canvas.Left="128" Canvas.Top="98">{heart}</Canvas>'
            f'<Path Data="{ORBIT_FRONT}" Fill="#DCE4EE"/>'
            '<Ellipse Canvas.Left="208.1" Canvas.Top="82.41" Width="30.6" Height="30.6" Fill="#0B0B0C"/>'
            '<Ellipse Canvas.Left="209.97" Canvas.Top="84.28" Width="26.86" Height="26.86" Fill="#E0314A"/>'
            '</Canvas>')


# Header: the keyhole mark (its bounds, x 27-239 and y 37-235, scaled to the 127.6 high canvas) and CORE.
HEADER = ('<Canvas>' + mark_xaml("0.62,0,0,0.62,-16.7,-22.9")
          + f'<Path Fill="#E8EEF5" Data="F0 {LETTERS}" RenderTransform="1.3,0,0,1.3,152,37.8"/></Canvas>')
# Title bar: the small mark in the «a»'s 104 x 107.6 box.
TITLE_MARK = '<Canvas Width="104" Height="107.6">' + mark_xaml("0.5,0,0,0.5,-11,-10") + '</Canvas>'

HEADER_WORDMARK = re.compile(r'<Path Fill="#F4F4F1" Data="F1 M83 126H104V20[^"]*"/>')
TITLE_A = re.compile(r'<Canvas Width="104" Height="107\.6">\s*<Path Fill="#F4F4F1" Data="F1 M83 106H104V0[^"]*"/>\s*<Ellipse[^>]*/>\s*</Canvas>')
EYE = '<Canvas x:Name="Eye" Canvas.Left="0" Canvas.Top="20" Width="104" Height="107.6">'


def brand_art(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    text, header = HEADER_WORDMARK.subn(lambda _: HEADER, text)
    text, title = TITLE_A.subn(lambda _: TITLE_MARK, text)
    eyes = text.count(EYE)
    text = text.replace(EYE, EYE[:-1] + ' Visibility="Hidden">')
    yellow = text.count("#FFCF12")
    text = text.replace("#FFCF12", "#E0314A")
    path.write_text(text, encoding="utf-8")
    print(f"Installer art: header {header}, title mark {title}, eye hidden {eyes}, yellow to crimson {yellow}")
    if header != 1 or title != 1 or eyes != 1:
        sys.exit("Window.xaml's art has changed shape upstream; update scripts/eternal/brand_setup.py.")


def main() -> None:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    setup = root / "src-tauri" / "setup"
    cs = brand_cs(setup / "Setup.cs")
    xaml = brand_xaml(setup / "Window.xaml")
    brand_art(setup / "Window.xaml")
    print(f"Branded the installer as {NAME}: {cs} lines in Setup.cs, {xaml} titles in Window.xaml")
    if cs < 20:
        sys.exit("Fewer Setup.cs lines than expected; upstream's installer may have changed shape.")


if __name__ == "__main__":
    main()
