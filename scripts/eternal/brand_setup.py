"""Rebrand Aster's installer as Core at build time, without editing upstream's files in git.

Run by .github/workflows/build-check.yml on the checkout, before src-tauri/setup/Build.ps1
compiles Setup.cs. It only touches text inside C# string literals and two XAML titles; code,
resource names (Aster.msi), feature ids (AsterDesktop) and the data folder stay as they are.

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


def main() -> None:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    setup = root / "src-tauri" / "setup"
    cs = brand_cs(setup / "Setup.cs")
    xaml = brand_xaml(setup / "Window.xaml")
    print(f"Branded the installer as {NAME}: {cs} lines in Setup.cs, {xaml} titles in Window.xaml")
    if cs < 20:
        sys.exit("Fewer Setup.cs lines than expected; upstream's installer may have changed shape.")


if __name__ == "__main__":
    main()
