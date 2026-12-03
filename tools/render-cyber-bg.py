"""Bake the original Cyber LCD glass and geometric label atlas."""

import argparse
import base64
import json
import math
from pathlib import Path
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps


ASSETS = Path(__file__).resolve().parents[1] / "assets"
SCALE = 3


def tyre_bay(mode):
    # One coupe outline for both modes. The layer moves with configurable tyre cards.
    scale = .69 if mode == "sport" else 1
    w, h = round(156 * scale), round(400 * scale)
    layer = Image.new("RGBA", (w * SCALE, h * SCALE))
    pen = ImageDraw.Draw(layer)

    def coords(points):
        return [(round((w / 2 + x * scale) * SCALE), round((h / 2 + y * scale) * SCALE))
                for x, y in points]

    def line(points, color, width=1):
        pen.line(coords(points), color, round(width * SCALE), joint="curve")

    def symmetric(half):
        return half + [(-x, y) for x, y in reversed(half)]

    contour = symmetric([(37, -148.5), (53, -142), (60, -132), (62, -121),
                         (66, -115), (66, -112), (53, -108), (53, -67),
                         (65, -63), (61, -48), (56, -34), (56, 41),
                         (65, 60), (66, 65), (53, 69), (53, 109),
                         (66, 113), (64, 128), (57, 139), (43, 148.5)])
    pen.polygon(coords(contour), "#102433")
    line(contour + contour[:1], "#6ce3f3", 1.6)
    # Windshield, roof and rear glass form one tapered coupe greenhouse.
    for half, fill in [
        ([(42, -59), (48, -50), (37, -16)], "#173849"),
        ([(37, -16), (34, 43), (29, 56)], "#122a3b"),
        ([(29, 56), (34, 60), (43, 83), (39, 91)], "#193646"),
    ]:
        pane = symmetric(half)
        pen.polygon(coords(pane), fill)
        line(pane + pane[:1], "#5895aa")
    for side in (-1, 1):
        def detail(points, color, width=1):
            line([(side * x, y) for x, y in points], color, width)

        detail([(11, -134), (40, -132), (47, -122), (43, -81), (37, -67)], "#47849b")
        detail([(55, -130), (51, -120), (34, -118)], "#a6f6ff", 1.7)
        detail([(2, -139), (18, -139), (21, -133), (3, -133), (2, -139)], "#477e94")
        detail([(48, -43), (41, -13), (39, 45), (48, 68), (50, 27), (50, -34)], "#35657d")
        detail([(51, 100), (43, 110), (36, 120)], "#46758a")
        detail([(58, 125), (50, 132), (29, 133)], "#e380bc", 1.8)
        detail([(0, 139), (39, 139), (45, 136)], "#4f7791")
        for end in (-1, 1):
            detail([(67, end * 174), (67, end * 183), (59, end * 191), (34, end * 191)],
                   "#28576b" if end < 0 else "#62354e")
            detail([(10, end * 188), (0, end * 188)], "#305268")
    raw = layer.resize((w, h), Image.Resampling.LANCZOS).tobytes()
    return {"w": w, "h": h, "scale": scale,
            "rgba": base64.b64encode(zlib.compress(raw, 9)).decode("ascii")}


def procedural_background(w, h):
    yy, xx = np.mgrid[:h, :w]
    u, v = xx / w, yy / h
    channels = [np.interp(v, [0, .43, 1], c) for c in zip((4, 7, 17), (9, 14, 31), (5, 7, 18))]
    rgb = np.stack(channels, -1)
    for cx, cy, sx, sy, tint in [
        (.04, .33, .35, .40, (0, 9, 16)),
        (.84, .24, .45, .36, (13, 0, 14)),
        (.51, .80, .36, .21, (2, 10, 17)),
        (.46, .51, .25, .30, (-3, -7, -12)),
    ]:
        glow = np.exp(-((u - cx) / sx) ** 2 - ((v - cy) / sy) ** 2)
        rgb += glow[:, :, None] * tint
    grain = np.random.default_rng(87).integers(0, 3, size=(h, w))
    rgb += grain[:, :, None]
    rgb[2::5, 2::5] += (4, 5, 8)
    base = Image.fromarray(np.uint8(np.clip(rgb, 0, 255))).convert("RGBA")

    grid = Image.new("RGBA", (w * SCALE, h * SCALE))
    draw = ImageDraw.Draw(grid)

    def stroke(coords, color, width):
        draw.line([(round(x * SCALE), round(y * SCALE)) for x, y in coords],
                  fill=color, width=max(1, round(width * SCALE)))

    # Receding grid, visible through the lower glass.
    horizon = h * .65
    for j in range(1, 46):
        end = w * (j - 12) / 23
        for n in range(12):
            a, b = (n / 12) ** 1.25, ((n + 1) / 12) ** 1.25
            cx = w * .48
            tint = (46, 179, 202) if end < cx else (149, 63, 168)
            stroke([(cx + (end - cx) * a, horizon + (h - horizon) * a),
                    (cx + (end - cx) * b, horizon + (h - horizon) * b)],
                   (*tint, round(40 * b ** 1.55)), .65)
    for n in range(1, 11):
        y = horizon + (h - horizon) * (n / 11) ** 2
        stroke([(0, y), (w, y)], (58, 133, 172, 6 + 2 * n), .65)

    return Image.alpha_composite(base, grid.resize((w, h), Image.Resampling.LANCZOS))


def glass(mode, w, h, header, artwork):
    if artwork:
        source = ASSETS.parents[2] / "artifacts" / "cyber-redesign" / f"bg-{artwork}-raw.jpg"
        with Image.open(source) as image:
            crop = ImageOps.fit(image.convert("RGB"), (w, h), Image.Resampling.LANCZOS)
        color = ImageEnhance.Color(crop).enhance(.72)
        base = ImageEnhance.Brightness(color).enhance(.72).convert("RGBA")
        if artwork == "tunnel":
            title_y = 62 if mode == "sport" else 72
            band = Image.new("L", (1, h))
            for y in range(h):
                band.putpixel((0, y), round(51 * math.exp(-((y - title_y) / 16) ** 2)))
            base = Image.composite(Image.new("RGBA", base.size, "black"), base, band.resize(base.size))
    else:
        base = procedural_background(w, h)

    overlay = Image.new("RGBA", (w * SCALE, h * SCALE))
    draw = ImageDraw.Draw(overlay)

    def points(coords):
        return [(round(x * SCALE), round(y * SCALE)) for x, y in coords]

    def shape(coords, color):
        draw.polygon(points(coords), fill=color)

    def stroke(coords, color, width=1):
        draw.line(points(coords), fill=color, width=max(1, round(width * SCALE)))

    # A recessed badge and a single dogleg trace keep the header visually static.
    inset = 12 if mode == "sport" else 17
    badge = 120 if mode == "sport" else 145
    shape([(0, 0), (w, 0), (w, header), (0, header)], (3, 8, 18, 228))
    shape([(inset + 13, 5), (badge, 5), (badge - 12, header - 4),
           (inset, header - 4), (inset, 18)], (13, 34, 48, 245))
    stroke([(inset, 20), (inset + 14, 6), (badge - 2, 6)], (74, 164, 186, 225))
    trace_end = w - (320 if mode == "sport" else 380)
    stroke([(badge + 6, header * .45), (w * .45, header * .45),
            (w * .45 + 8, header * .45 + 8), (trace_end, header * .45 + 8)], (57, 105, 128, 205))
    for i in range(3):
        x = trace_end + 5 + i * 5
        stroke([(x, header * .45 + 8), (x + 4, header * .45 + 4)], (173, 74, 134, 220))
    stroke([(inset, header), (w - inset - 12, header), (w - inset, header - 12)], (49, 89, 115, 216))
    stroke([(2, header + 27), (inset, header + 42), (inset, h * .72), (inset + 26, h * .72 + 26)],
           (33, 156, 176, 115), 1.4)
    stroke([(w - 11, header + 29), (w - 11, h - 47), (w - 37, h - 21)],
           (230, 74, 146, 106), 1.3)
    stroke([(inset + 26, h - 19), (w * .38, h - 19), (w * .38 + 8, h - 11),
            (w - 75, h - 11), (w - 59, h - 27)], (70, 103, 145, 142))
    for i in range(6):
        x = w - 112 + i * 8
        stroke([(x, h - 23), (x + 4, h - 27)], (132, 60, 120, 170), 1.35)
    bevel = overlay.resize((w, h), Image.Resampling.LANCZOS)
    base = Image.alpha_composite(base, bevel.filter(ImageFilter.GaussianBlur(5)))
    base = Image.alpha_composite(base, bevel)
    mask = Image.new("L", overlay.size)
    ImageDraw.Draw(mask).polygon(points([(23, 2), (w - 20, 2), (w - 4, 18), (w - 4, h - 38),
                                        (w - 36, h - 6), (19, h - 6), (3, h - 22), (3, 22)]), fill=255)
    base.putalpha(mask.resize((w, h), Image.Resampling.LANCZOS))
    stem = ASSETS / "themes" / (("cyber-tunnel-" if artwork == "tunnel" else "cyber-") + mode + "-bg")
    meta = {"width": w, "height": h}
    if artwork == "tunnel":
        # Ordered rounding retains dim gradients with six RGB bits and original cutout alpha.
        pixels = np.array(base)
        threshold = np.array([[0, 2], [3, 1]])
        rgb = pixels[:, :, :3].astype(np.int32)
        levels = (rgb * 63 + np.tile(threshold, (h//2, w//2))[:, :, None]*64 + 31)//255
        pixels[:, :, :3] = (levels*255 + 31)//63
        base = Image.fromarray(pixels)
    else:
        meta["tyreBay"] = tyre_bay(mode)
    stem.with_suffix(".rgba.z").write_bytes(zlib.compress(base.tobytes(), 9))
    stem.with_suffix(".json").write_text(json.dumps(meta) + "\n")


# Each stroke runs on a wide 8×7 cap grid. Chamfered joins are drawn into the atlas.
GLYPHS = {
    "A": "07 02 20 60 82 87|04 84", "B": "07 00 60 81 83 73 84 86 67 07|03 73",
    "C": "81 70 20 02 05 27 77 86", "D": "07 00 60 82 85 67 07",
    "E": "80 00 07 87|03 63", "F": "07 00 80|03 63",
    "G": "81 70 20 02 05 27 77 86 83 53", "H": "00 07|80 87|03 83",
    "I": "10 70|40 47|17 77", "J": "30 80 85 67 27 05 04",
    "K": "00 07|80 33 03|33 87", "L": "00 07 87",
    "M": "07 00 10 42 70 80 87", "N": "07 00 10 77 87 80",
    "O": "20 60 82 85 67 27 05 02 20", "P": "07 00 60 81 83 64 04",
    "Q": "20 60 82 85 67 27 05 02 20|54 88", "R": "07 00 60 81 82 63 03|53 87",
    "S": "81 70 20 01 02 23 64 85 86 67 17 06", "T": "00 80|40 47",
    "U": "00 05 27 67 85 80", "V": "00 03 37 57 83 80",
    "W": "00 07 17 44 77 87 80", "X": "00 87|80 07",
    "Y": "00 43 80|43 47", "Z": "00 80 07 87",
    "0": "20 60 82 85 67 27 05 02 20|15 71", "1": "21 40 47|17 77",
    "2": "01 20 60 81 82 06 07 87", "3": "00 70 81 82 63 33|63 84 85 67 17 06",
    "4": "60 04 84|61 67", "5": "80 00 03 63 84 86 67 17 06",
    "6": "71 60 30 02 05 27 67 85 84 63 03", "7": "00 80 82 37",
    "8": "20 60 81 82 63 23 02 01 20|23 04 06 27 67 86 84 63",
    "9": "85 24 03 01 20 60 82 85 67 27 16",
    "°": "21 30 50 61 52 32 21", "/": "07 80", "%": "07 80|10 30 32 12 10|56 76 77 57 56",
    "+": "13 73|41 45", "-": "13 73", "×": "12 75|72 15", ".": "36 46", " ": "",
}


def atlas(size):
    cells = list(GLYPHS.items())
    width, height = math.ceil(size * 1.22), size + 6
    sheet = Image.new("L", (len(cells) * width, height))
    glyphs = {}
    for i, (ch, strokes) in enumerate(cells):
        bitmap = Image.new("L", (width * SCALE, height * SCALE))
        pen = ImageDraw.Draw(bitmap)
        for stroke in strokes.split("|"):
            coords = [(SCALE * (1.5 + int(x) * size * .118),
                       SCALE * (1.5 + int(y) * size * .123)) for x, y in stroke.split()]
            if coords:
                pen.line(coords, fill=255, width=round(size * SCALE * .099), joint="curve")
        sheet.paste(bitmap.resize((width, height), Image.Resampling.LANCZOS), (i * width, 0))
        advance = round(size * (.49 if ch == " " else 1.12)) + 2
        glyphs[ord(ch)] = [i * width, 0, width, height, 0, -size, advance]
    return {"size": size, "atlasW": sheet.width, "atlasH": sheet.height, "glyphs": glyphs,
            "alpha": base64.b64encode(zlib.compress(sheet.tobytes(), 9)).decode("ascii")}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artwork", choices=("city", "tunnel"), help="use a centered illustration instead of the procedural grid")
    args = parser.parse_args()
    (ASSETS / "themes").mkdir(exist_ok=True)
    glass("road", 1120, 660, 48, args.artwork)
    glass("sport", 760, 556, 40, args.artwork)
    if args.artwork == "tunnel":
        raise SystemExit(0)
    (ASSETS / "fonts" / "cyber-label.json").write_text(
        json.dumps({"sizes": [atlas(size) for size in (9, 11, 13, 15, 18, 22)]}, separators=(",", ":")) + "\n"
    )
