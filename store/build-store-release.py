#!/usr/bin/env python3
"""Assemble the offline Store release from the dashboard and baked settings sources."""
import hashlib
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(os.environ['ARCADE_RELEASE_WORKSPACE']).resolve()
STORE = ROOT / "store/arcade-dashboard"
OUT = ROOT / "release/out"
DASH = ROOT / "apps/club-dashboard"
SETTINGS = ROOT / "apps/club-settings"
TOOL_VERSION = "0.2.6"
SETTINGS_VERSION = "0.2.5"
BASE = f"https://github.com/Hcaepllams/-87arcade-id8-widget/releases/download/v{TOOL_VERSION}"


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def tool():
    files = []

    def include(path, source=None, mode="0644"):
        dest = STORE / path
        if source:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, dest)
        dest.chmod(int(mode, 8))
        files.append(dict(path=path, mode=mode))

    for name in ("lifecycle", "manager", "preferences", "registry", "runtime", "state"):
        include("framework/" + name + ".js", ROOT / "framework/widgets" / (name + ".js"))
    for src in sorted(DASH.iterdir()):
        if src.suffix in (".json", ".js") and not src.name.endswith(".test.js"):
            include("apps/club-dashboard/" + src.name, src)
    for src in sorted((DASH / "someipInterfaces").glob("*.json")):
        include("apps/club-dashboard/someipInterfaces/" + src.name, src)
    assets = DASH / "assets"
    paths = [assets / name for name in ("preview.png", "logo.json", "logo.rgba")]
    for pattern in ("fonts/*.json", "themes/*.json", "themes/*.rgba.z"):
        paths.extend(sorted(assets.glob(pattern)))
    for src in paths:
        include("apps/club-dashboard/" + str(src.relative_to(DASH)), src)
    kit = ROOT / "idrive7-apps/kit/runtime"
    for name in ("canvas.js", "fonts.js", "i18n.js", "locale.json", "signals.js"):
        include("kit/" + name, kit / name)
    include("kit/LICENSE", ROOT / "idrive7-apps/LICENSE")
    # The standalone kit and dashboard are siblings. The upstream layout nests
    # signals three levels below an installed OAP app.
    signals = STORE / "kit/signals.js"
    source = signals.read_text()
    start = source.index("const APP_ROOT =")
    end = source.index(";", source.index("const DIRS =", start)) + 1
    signals.write_text(source[:start] + "const DIRS = [path.join(__dirname, '../apps/club-dashboard/someipInterfaces')];" + source[end:])
    for name in ("build/arcade-carplay-feed", "guidance-stream.js", "start-arcade-carplay-feed.sh"):
        include("carplay/" + name, ROOT / "apps/club-carplay" / name, "0755")
    include("run-dashboard.sh", mode="0755")
    include("registry.json")
    include("cluster-render.d/arcade87.conf", mode="0644")
    meta = dict(id="arcade-dashboard", kind="tool", version=TOOL_VERSION, mguHmi=["ID8"],
                requires={"mgu-deploy": "0.7.0", "cluster-render": "0.5.10"}, uninstallable=True,
                title="87 Arcade Cluster", description="Vehicle readings and thirteen cluster themes, including a screen calibration target.",
                releaseNotes="更新多套仪表主题的背景与车辆图层，保留 13 套主题（含屏幕标定）。")
    names = ["arcade-dashboard", "arcade-carplay-feed"]
    units = [name + ".service" for name in names]
    write_json(STORE / "component.json", dict(meta, files=files, units=[dict(name=u) for u in units],
               enable=[dict(unit=u, target="multi-user.target") for u in units], recmgr=names, restart=units))
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([ROOT / "mgu-store/deploy/hu", "artifact", STORE, "--out", tmp], check=True)
        shutil.move(Path(tmp) / f"arcade-dashboard@{TOOL_VERSION}.tgz", OUT / f"arcade-dashboard-{TOOL_VERSION}.tgz")
    return meta


def settings():
    descriptor = json.loads((SETTINGS / "mgu-app.json").read_text())
    assert descriptor["version"] == SETTINGS_VERSION
    name = f"arcade_settings@{SETTINGS_VERSION}.src.tgz"
    dest = STORE.parent / "arcade_settings"
    with tarfile.open(SETTINGS / name) as archive:
        files = [dict(path=entry.name, mode=f"{entry.mode:04o}") for entry in archive.getmembers()]
    for path in [file["path"] for file in files] + ["src/font-cjk.json"]:
        target = dest / path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SETTINGS / path, target)
    shutil.copyfile(SETTINGS / name, OUT / f"arcade_settings-{SETTINGS_VERSION}.tgz")
    meta = dict(id="arcade_settings", kind="app", version=SETTINGS_VERSION, build="unit", mguHmi=["ID8"],
                requires={"arcade-dashboard": TOOL_VERSION, "cluster-render": "0.4.0"}, uninstallable=True,
                title="87 Arcade Settings", description="Choose dashboard layouts, readings and colour thresholds.",
                releaseNotes="使用正式主题名称，设置页采用 7+6 两行网格，并重烘 435 字字图集。")
    write_json(dest / "component.json", dict(meta, files=files))
    return meta


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    entries = [tool(), settings()]
    icon = OUT / "87-arcade.png"
    shutil.copyfile(SETTINGS / f"arcade_settings@{SETTINGS_VERSION}/rhmiData/variantGroups/Common/images/arcade.png", icon)
    assert icon.stat().st_size <= 128 * 1024
    localized = [("87 Arcade 仪表", "显示车辆数据，提供十三款仪表主题，含屏幕标定。"),
                 ("87 Arcade 设置", "设置仪表布局、显示数据和颜色阈值。")]
    for entry, (title, description) in zip(entries, localized):
        tag = entry["id"] + "@" + entry["version"]
        name = tag + ".tgz"
        file = OUT / (entry["id"] + "-" + entry["version"] + ".tgz")
        url = f"{BASE}/{file.name}"
        translation = dict(title=title, description=description)
        # Store validates the local installation name independently of the download URL.
        entry.update(artifact=dict(name=name, size=file.stat().st_size, sha256=digest(file),
                                   url=url, downloadUrl=url), icon=icon.name, iconSize=icon.stat().st_size,
                     iconSha256=digest(icon), texts={"zh-CN": translation, "zh-Hans": translation})
    write_json(OUT / "catalog.json", dict(schema=2, components=entries))
    subprocess.run(["node", "-e", "require(process.argv[1]).parse(require('fs').readFileSync(process.argv[2], 'utf8'))",
                    ROOT / "mgu-store/native/mgu-updater/js/catalog.js", OUT / "catalog.json"], check=True)


if __name__ == "__main__":
    main()
