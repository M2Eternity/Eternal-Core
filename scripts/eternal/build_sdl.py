"""Core 4.1.0 (drawing 118): SDL3.dll with the one change a DualSense's microphone needs (src-tauri/resources/SDL3-core.patch).

Stock SDL reads the microphone's Bluetooth reports as buttons and sticks. This takes libsdl-org's own 3.4.16 source release
(size and SHA-256 pinned in external-binaries.json, "sdl3-source"), applies the patch, builds it the way libsdl-org builds
its own x64 DLL (MSBuild on VisualC/SDL/SDL.vcxproj, Release, static runtime), checks the result and puts it in
src-tauri/resources/SDL3.dll with its SHA-256 beside it (SDL3.sha256, which setup_pad.rs compiles in).

A source that isn't the pinned one stops the build. Anything else that goes wrong (no compiler, a failed compile, a DLL that
lacks an export) keeps libsdl-org's stock DLL with a warning: Core then finds no marker in SDL_GetRevision and hides the
microphone's rows (eternal/pad_talk.rs). Everything else works as before.

Usage: python scripts/eternal/build_sdl.py <repo root> [--cache <folder>]
       python scripts/eternal/build_sdl.py <repo root> --mingw --out <folder>   (a trial on Linux; touches nothing in the repo)
"""
import argparse
import ctypes
import hashlib
import json
import os
import pathlib
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

MARKER = b"core-dualsense-mic-1"


class Stock(Exception):
    """Core keeps the stock DLL: said in the log, never a failed build."""


def stop(message):
    print(f"::error::{message}")
    sys.exit(1)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def source(pin, folder):
    data = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(pin["url"], headers={"User-Agent": "core-build"}), timeout=300) as response:
                data = response.read()
            break
        except OSError as error:
            print(f"SDL source: {error}")
    if data is None:
        raise Stock("SDL's source could not be downloaded")
    if len(data) != pin["size"] or sha256(data) != pin["sha256"]:
        stop(f"SDL {pin['version']}'s source differs from the pin")
    archive = folder / "sdl.tar.gz"
    archive.write_bytes(data)
    with tarfile.open(archive) as tar:
        tar.extractall(folder, filter="data")
    return folder / pin["entry"]


def patched(root, patch, folder):
    # The checkout may have turned its line ends into CRLF; SDL's source has LF.
    clean = folder / "core.patch"
    clean.write_bytes(patch.read_bytes().replace(b"\r\n", b"\n"))
    # Outside any repository, so that git takes the paths from here.
    env = dict(os.environ, GIT_CEILING_DIRECTORIES=str(folder))
    for step in (["--check"], []):
        subprocess.run(["git", "apply", "--verbose", *step, str(clean)], cwd=root, env=env, check=True)
    text = (root / "src/joystick/hidapi/SDL_hidapi_ps5.c").read_bytes()
    if text.count(b"(data[1] & 0x0F) == 2") != 1 or MARKER not in (root / "VisualC/SDL/Directory.Build.props").read_bytes():
        raise Stock("the patch left no trace in SDL's source")


def msbuild(root):
    vswhere = pathlib.Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Microsoft Visual Studio/Installer/vswhere.exe"
    found = subprocess.run([str(vswhere), "-latest", "-products", "*", "-requires", "Microsoft.Component.MSBuild", "-find", r"MSBuild\**\Bin\MSBuild.exe"],
                           capture_output=True, text=True, check=True).stdout.splitlines()
    if not found:
        raise Stock("MSBuild was not found")
    subprocess.run([found[0], str(root / "VisualC/SDL/SDL.vcxproj"), "/m", "/nologo", "/v:minimal", "/p:BuildInParallel=true", "/p:Platform=x64", "/p:Configuration=Release"], check=True)
    return built(root / "VisualC")


def mingw(root):
    out = root / "build"
    subprocess.run(["cmake", "-S", str(root), "-B", str(out), "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release",
                    f"-DCMAKE_TOOLCHAIN_FILE={root / 'build-scripts/cmake-toolchain-mingw64-x86_64.cmake'}",
                    "-DSDL_SHARED=ON", "-DSDL_STATIC=OFF", "-DSDL_TESTS=OFF", "-DSDL_TEST_LIBRARY=OFF", f"-DSDL_VENDOR_INFO={MARKER.decode()}"], check=True)
    subprocess.run(["cmake", "--build", str(out), "-j", "4"], check=True)
    return built(out)


def built(folder):
    dlls = sorted(folder.rglob("SDL3.dll"), key=lambda path: path.stat().st_mtime)
    if not dlls:
        raise Stock("the build made no SDL3.dll")
    return dlls[-1]


def exports(data):
    """The names a 64-bit DLL exports."""
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    machine, count, size = struct.unpack_from("<H", data, pe + 4)[0], struct.unpack_from("<H", data, pe + 6)[0], struct.unpack_from("<H", data, pe + 20)[0]
    if machine != 0x8664:
        raise Stock("the DLL isn't 64-bit")
    sections = [struct.unpack_from("<IIII", data, pe + 24 + size + 40 * at + 8) for at in range(count)]

    def place(address):
        for length, start, raw, offset in sections:
            if start <= address < start + max(length, raw):
                return address - start + offset
        raise Stock("the DLL can't be read")

    table = place(struct.unpack_from("<I", data, pe + 24 + 112)[0])
    names = place(struct.unpack_from("<I", data, table + 32)[0])
    found = set()
    for at in range(struct.unpack_from("<I", data, table + 24)[0]):
        start = place(struct.unpack_from("<I", data, names + 4 * at)[0])
        found.add(data[start:data.index(b"\0", start)].decode())
    return found


def check(data, stock, version):
    """Ours is SDL in full: everything the release exports, the marker, and (on Windows) it loads and says so itself."""
    if MARKER not in data:
        raise Stock("the built DLL doesn't say it is Core's")
    missing = exports(stock) - exports(data)
    if missing:
        raise Stock(f"the built DLL lacks {len(missing)} of SDL's functions: {', '.join(sorted(missing)[:5])}")
    if os.name == "nt":
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            path = pathlib.Path(folder) / "SDL3.dll"
            path.write_bytes(data)
            sdl = ctypes.CDLL(str(path))
            sdl.SDL_GetRevision.restype = ctypes.c_char_p
            number = sdl.SDL_GetVersion()
            said = f"{number // 1000000}.{number // 1000 % 1000}.{number % 1000}"
            if said != version or MARKER not in sdl.SDL_GetRevision():
                raise Stock(f"the built DLL says {said}, {sdl.SDL_GetRevision()}")
            print("SDL says", sdl.SDL_GetRevision().decode())
            handle = sdl._handle
            del sdl
            ctypes.windll.kernel32.FreeLibrary(ctypes.c_void_p(handle))


def main():
    options = argparse.ArgumentParser()
    options.add_argument("root", type=pathlib.Path)
    options.add_argument("--cache", type=pathlib.Path)
    options.add_argument("--mingw", action="store_true")
    options.add_argument("--out", type=pathlib.Path)
    asked = options.parse_args()
    resources = asked.root.resolve() / "src-tauri/resources"
    pins = json.loads((asked.root / "src-tauri/external-binaries.json").read_text("utf-8"))
    pin, stock = pins["sdl3-source"], (resources / "SDL3.dll").read_bytes()
    if sha256(stock) != pins["sdl3"]["payload_sha256"]:
        stop("src-tauri/resources/SDL3.dll is not libsdl-org's release DLL")
    try:
        kept = asked.cache / "SDL3.dll" if asked.cache else None
        if kept and kept.is_file():
            data = kept.read_bytes()
            print("SDL3.dll: the one built before, from the same source and patch")
        else:
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as name:
                folder = pathlib.Path(name).resolve()
                root = source(pin, folder)
                patched(root, resources / "SDL3-core.patch", folder)
                data = (mingw if asked.mingw else msbuild)(root).read_bytes()
        check(data, stock, pin["version"])
    except (Stock, OSError, subprocess.SubprocessError, struct.error, IndexError, ValueError, AttributeError) as error:
        # A cached DLL that fails goes too, so that the next run builds again.
        if asked.cache:
            shutil.rmtree(asked.cache, ignore_errors=True)
        print(f"::warning::Core ships libsdl-org's own SDL3.dll, so the DualSense's microphone over Bluetooth stays hidden: {error}")
        return
    target = asked.out.resolve() if asked.out else resources
    target.mkdir(parents=True, exist_ok=True)
    (target / "SDL3.dll").write_bytes(data)
    (target / "SDL3.sha256").write_text(sha256(data) + "\n", "ascii", newline="\n")
    if kept and not kept.is_file():
        kept.parent.mkdir(parents=True, exist_ok=True)
        kept.write_bytes(data)
    print(f"SDL3.dll is SDL {pin['version']} with Core's change, {len(data)} bytes, SHA-256 {sha256(data)}")


if __name__ == "__main__":
    main()
