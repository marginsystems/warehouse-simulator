"""Make a deterministic Arcade archive, including DEFLATE for mesh buffers."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def pack(build=Path("dist"), archive=Path("qa/ship/warehouse.zip")):
    archive.parent.mkdir(exist_ok=True, parents=True)
    files = sorted(p for p in build.rglob("*") if p.is_file())
    if build / "index.html" not in files:
        raise ValueError("Build the game before packaging")
    with ZipFile(archive, "w") as dest:
        for path in files:
            entry = ZipInfo(path.relative_to(build).as_posix())
            dest.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(archive) as result:
        for path in files:
            if result.read(path.relative_to(build).as_posix()) != path.read_bytes():
                raise ValueError(f"Archive mismatch for {path}")
    print(f"{archive} contains {len(files)} files, {archive.stat().st_size} bytes")


if __name__ == "__main__":
    pack()
