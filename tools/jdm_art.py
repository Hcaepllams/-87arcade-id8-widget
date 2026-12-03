"""Bake the registered night panoramas and the two instrument label atlases."""
import json
import runpy
import subprocess
import tempfile
import zlib
from pathlib import Path
from PIL import Image
from panorama import master, foreground, quantize, feather

TOOLS = Path(__file__).resolve().parent
ASSETS = TOOLS.parent / 'assets'
ROOT = TOOLS.parents[2]

def bake(theme, font):
    bake_face = runpy.run_path(str(TOOLS / 'bake-fonts.py'))['bake']
    chars = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789°/%.+-abcdefghijklmnopqrstuvwxyz'
    faces = [bake_face(Path('/System/Library/Fonts/Supplemental') / font, n, chars, False)
             for n in (10, 13, 16, 20)]
    (ASSETS / 'fonts' / f'{theme}-label.json').write_text(json.dumps(dict(sizes=faces), separators=(',',':'))+'\n')
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / 'car.png'
        subprocess.run(['sips', '-s', 'format', 'png', str(TOOLS / f'{theme}-car.svg'),
                        '--out', str(png)], check=True)
        with Image.open(png) as image:
            chassis = image.convert('RGBA')
    with Image.open(ROOT / f'artifacts/{theme}-redesign/bg-{theme}-raw.jpg') as source:
        image = master(source)
    directory = ASSETS / 'themes'
    for mode, width in [('road',105),('sport',75)]:
        fg = foreground(image,mode,directory / f'{theme}-backdrop.rgba.z')
        base = quantize(feather(fg,mode))
        stem = directory / f'{theme}-{mode}-bg'
        stem.with_suffix('.rgba.z').write_bytes(zlib.compress(base.tobytes(),9))
        car = chassis.resize((width, round(width * chassis.height / chassis.width)), Image.Resampling.LANCZOS)
        (directory / f'{theme}-{mode}-car.rgba.z').write_bytes(zlib.compress(car.tobytes(),9))
        stem.with_suffix('.json').write_text(json.dumps(dict(width=fg.width,height=fg.height,
            carWidth=car.width,carHeight=car.height)))
    subprocess.run(['node',str(TOOLS / 'bake-default-plans.js'),theme],cwd=ROOT,check=True)
