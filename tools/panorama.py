"""G87 artwork registration in z=0 coordinates, before foreground decoration."""
import zlib
from PIL import Image, ImageChops, ImageDraw

WINDOWS = {"road": (198, 10, 1238, 618), "sport": (298, 32, 1138, 560)}


def master(image):
    assert image.size == (1376, 768)
    return image.crop((0, 71, 1376, 697)).convert("RGBA")


def quantize(image):
    return image.point([v & 252 for v in range(256)] * 3 + list(range(256)))


def foreground(image, mode, stem):
    if mode == "road":
        small = quantize(image.resize((688, 313), Image.Resampling.LANCZOS))
        stem.write_bytes(zlib.compress(small.tobytes(), 9))
    return image.crop(WINDOWS[mode])


def feather(image, mode):
    # Reveal the scaled panorama at the perimeter, retaining full detail inside.
    edge = Image.new("L", image.size)
    draw = ImageDraw.Draw(edge)
    top = 5 if mode == "road" else 3  # First visible header row is 6 or 4.
    for n in range(7):
        draw.rectangle((n, top+n, image.width-1-n, image.height-1-n), fill=round(255*n/6))
    image.putalpha(ImageChops.darker(edge, image.getchannel("A")))
    return image
