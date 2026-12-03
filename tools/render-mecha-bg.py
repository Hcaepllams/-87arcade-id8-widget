"""Bake the launch hangar, movable armor artwork and condensed cap atlas."""
import base64
import json
import subprocess
import tempfile
import zlib
from pathlib import Path

from PIL import Image, ImageDraw
from panorama import master, foreground, feather, quantize

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
UNITS = {"01": dict(ink="#EEFFF3", green="#57EBA1", amber="#FFAF47", violet="#936AC8",
                    edge="#69777E", armor="#0B0814BA", crimson="#F45A64")}
P = UNITS["01"]

# Each cap is cut on a five-column punch grid. Recessed corner pixels keep
# counters open at the small sizes used for SPORT units.
CAPS = {
    "A":"0e11111f111111","B":"1e11111e11111e","C":"0f10101010100f",
    "D":"1e11111111111e","E":"1f10101e10101f","F":"1f10101e101010",
    "G":"0f10101711110f","H":"1111111f111111","I":"0e04040404040e",
    "J":"0702020212120c","K":"11121418141211","L":"1010101010101f",
    "M":"111b1b15111111","N":"11191915131311","O":"0e11111111110e",
    "P":"1e11111e101010","Q":"0e11111115120d","R":"1e11111e141211",
    "S":"0f10100e01011e","T":"1f040404040404","U":"1111111111110e",
    "V":"11111111110a04","W":"11111115151b11","X":"11110a040a1111",
    "Y":"11110a04040404","Z":"1f01020408101f","0":"0e11131519110e",
    "1":"040c040404040e","2":"0e11010204081f","3":"1e01010e01011e",
    "4":"02060a121f0202","5":"1f10101e01011e","6":"0e10101e11110e",
    "7":"1f010204080808","8":"0e11110e11110e","9":"0e11110f01010e",
    "[":"0e08080808080e","]":"0e02020202020e","/":"01020204080810",
    "-":"0000000e000000","+":"0004041f040400",".":"00000000000606",
    "°":"0c12120c000000","%":"191a0204080b13"," ":"00000000000000"
}


def mask(ch, height):
    tile = Image.new("L", (20, 28))
    d = ImageDraw.Draw(tile)
    for y, row in enumerate(bytes.fromhex(CAPS[ch])):
        for x in range(5):
            if row & (16 >> x):
                d.rectangle((4*x, 4*y, 4*x+3, 4*y+3), fill=255)
    return tile.resize((round(height*.63), height), Image.Resampling.LANCZOS)


def atlas(size):
    width = round(size*.63)
    sheet = Image.new("L", (len(CAPS)*width, size))
    glyphs = {}
    for i, ch in enumerate(CAPS):
        sheet.paste(mask(ch, size), (i*width, 0))
        glyphs[ord(ch)] = [i*width, 0, width, size, 0, -size,
                           round(size*.42) if ch == " " else width+max(1, round(size*.14))]
    return dict(size=size, atlasW=sheet.width, atlasH=size, glyphs=glyphs, alpha=packed(sheet))


def packed(image):
    return base64.b64encode(zlib.compress(image.tobytes(), 9)).decode()


def stamp(image, string, x, y, size, color):
    for ch in string:
        m = mask(ch, size)
        image.paste(color, (x, y, x+m.width, y+m.height), m)
        x += m.width + max(1, round(size*.14))


def armor(size, cut, edge):
    w, h = size
    im = Image.new("RGBA", size)
    ImageDraw.Draw(im).polygon([(cut,0),(w-cut-1,0),(w-1,cut),(w-1,h-cut-1),
        (w-cut-1,h-1),(cut,h-1),(0,h-cut-1),(0,cut)], fill=P["armor"], outline=edge)
    return im


def chassis(w):
    h = round(w*2.23)
    # Dimensions include the flared fenders. Both projections use one isotropic master.
    k = 4
    im = Image.new("RGBA", (w*k, h*k))
    d = ImageDraw.Draw(im)
    def pts(path):
        return [(round((x+50)*(w*k-1)/100), round((y+111.5)*(h*k-1)/223)) for x,y in path]
    def shell(half, fill, outline):
        poly = half + [(-x,y) for x,y in reversed(half)]
        d.polygon(pts(poly), fill=fill)
        d.line(pts(poly+poly[:1]), fill=outline, width=k, joint="curve")
    shell([(29,-111.5),(40,-108),(44,-102),(46,-89),(50,-79),(50,-49),(46,-42),
           (42,-30),(42,27),(47,42),(50,49),(50,83),(47,91),(46,101),(39,108),(29,111.5)],
          "#19192B", P["green"])
    shell([(30,-48),(36,-40),(28,-16),(25,-12)], "#203A39", "#94CDAA")
    shell([(25,-9),(27,28),(24,41)], "#26243C", P["violet"])
    shell([(25,44),(34,64),(31,71)], "#24413D", "#80BAA2")
    for side in (-1,1):
        def line(path, color, width=1):
            d.line(pts([(x*side,y) for x,y in path]), fill=color, width=round(width*k), joint="curve")
        def facet(path, fill, edge):
            shape = pts([(side*x,y) for x,y in path])
            d.polygon(shape, fill=fill)
            d.line(shape+shape[:1], fill=edge, width=max(1,k//2))
        # Shoulder stamping, stepped fender lips and sill return.
        facet([(32,-90),(43,-87),(48,-78),(47,-50),(39,-35),(36,-46)],
              "#2B2C42","#88819C")
        facet([(40,34),(48,48),(49,78),(44,88),(32,75),(36,56)],
              "#25283B","#89809A")
        facet([(40,-32),(42,-28),(42,25),(38,47),(36,38)],
              "#28433D","#73AF95")
        facet([(1,-92),(22,-89),(29,-72),(25,-54),(4,-57)],
              "#252C36","#6E8A84")
        line([(2,-89),(17,-86),(23,-73),(22,-62)],"#4B5B6A")
        line([(4,-54),(28,-51),(35,-45)],"#79A997")
        for n in range(1,5):
            y=-43+5*n
            line([(2,y-2),(24,y-1),(32-n,y+1)],"#42655C",.55)
        facet([(26,-11),(34,-30),(33,24),(28,36)],"#182B32","#A192A8")
        line([(3,-5),(20,-5),(23,0),(21,33),(15,36)],"#655578")
        line([(4,48),(23,49),(29,58)],"#506B66",.7)
        for n in range(3):
            line([(4,90+n*2),(15,90+n*2),(19,88+n*2)],"#59626D",.7)
        line([(4,106),(8,102),(26,102),(32,104)],"#7E828F")
        for n in range(3):
            line([(19+n*4,-108),(19+n*4,-105)],"#7D807F",.65)
        line([(2,-105),(14,-105),(16,-99),(2,-99),(2,-105)],P["amber"])
        line([(20,-100),(36,-101),(40,-97),(27,-95)],P["green"],1.3)
        line([(18,-93),(33,-89),(32,-65),(27,-52)],"#71958C")
        line([(40,-46),(32,-13),(31,36),(38,53),(39,33),(39,-28)],"#688086")
        line([(6,80),(29,79),(39,86),(41,93)],"#8E719E")
        line([(17,99),(38,97),(40,92)],P["amber"],1.5)
        line([(0,105),(33,105),(40,102)],"#688086")
        for y in (-75,56):
            for j in range(4):
                line([(42,y+j*2),(46,y-2+j*2)],"#63877E",.6)
    return im.resize((w,h),Image.Resampling.LANCZOS)


def bake(mode,w,h):
    sport = mode == "sport"
    with Image.open(ROOT / "artifacts/mecha-redesign/bg-mecha-01-raw.jpg") as src:
        base = foreground(master(src), mode, ASSETS/"themes/mecha-backdrop.rgba.z")
    head = 36 if sport else 44
    overlay = Image.new("RGBA",base.size)
    d = ImageDraw.Draw(overlay)
    d.rectangle((0,0,w,head-1),fill="#100D19EC")
    d.line((0,head-1,w,head-1),fill="#78668F")
    y = head//2-4
    for x in range(12,138):
        for dy in range(8):
            d.point((x,y+dy),fill=P["amber"] if (x+dy)%13<6 else "#2B201C")
    badge = [(154,5),(291,5),(298,12),(298,head-6),(159,head-6),(150,head-15),(150,10)]
    d.polygon(badge,fill="#1C1929",outline=P["violet"])
    d.line(badge[:2],fill=P["green"])
    stamp(overlay,"UNIT-01 // 87",165,(head-13)//2,13,P["ink"])
    end = w-215
    d.line((310,head//2,end,head//2),fill="#495657")
    for x in range(311,end,13):
        d.rectangle((x,head//2-3,x+3,head//2+1),fill="#638774")
    title = "["+mode.upper()+" // TACTICAL]"
    stamp(overlay,title,w-18-sum(mask(ch,13).width+2 for ch in title),(head-13)//2,13,P["amber"])
    base = feather(quantize(Image.alpha_composite(base,overlay)), mode)
    car = chassis(94 if sport else 142)
    panel = armor((96,96),8,P["edge"])
    stem = ASSETS / "themes" / ("mecha-"+mode+"-bg")
    def sprite(im):
        return dict(w=im.width,h=im.height,rgba=packed(im))
    meta = dict(width=w, height=h, palette=P, chassis=sprite(car), armor=sprite(panel))
    # Use the shipping layout engine so the offline plates and live gauges agree to the pixel.
    compiler = """
        const fs = require('fs');
        const [mode, w, h, raw, plans] = process.argv.slice(1);
        const {Canvas} = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
        const {compose} = require('./mecha-render');
        const {settings} = require(require('path').join(process.env.SIMULATOR_DIR, 'cyber-review'));
        const layout = settings('mecha', mode).modes[mode], cv = new Canvas(+w,+h);
        cv.d.set(fs.readFileSync(raw));
        const artwork = JSON.parse(fs.readFileSync(plans, 'utf8'));
        const preset = {key:JSON.stringify([layout.primary,layout.columns]), plans:compose(cv,mode,layout,artwork)};
        fs.writeFileSync(raw,Buffer.from(cv.d));
        fs.writeFileSync(plans,JSON.stringify(preset));
    """
    with tempfile.TemporaryDirectory() as tmp:
        raw, plans = Path(tmp)/"frame", Path(tmp)/"plans"
        raw.write_bytes(base.tobytes())
        plans.write_text(json.dumps(meta))
        subprocess.run(["node","-e",compiler,mode,str(w),str(h),str(raw),str(plans)],cwd=ROOT,check=True)
        frame = raw.read_bytes()
        preset = json.loads(plans.read_text())
    delta = int.from_bytes(frame,"little") ^ int.from_bytes(base.tobytes(),"little")
    preset["underlay"] = base64.b64encode(zlib.compress(delta.to_bytes(len(frame),"little"),9)).decode()
    meta["preset"] = preset
    stem.with_suffix(".json").write_text(json.dumps(meta,separators=(",",":"))+"\n")
    stem.with_suffix(".rgba.z").write_bytes(zlib.compress(frame,9))


if __name__ == "__main__":
    (ASSETS/"fonts/mecha-label.json").write_text(json.dumps(
        {"sizes":[atlas(s) for s in (9,11,13,16,20,24)]},separators=(",",":"))+"\n")
    for args in [("road",1040,608),("sport",840,528)]:
        bake(*args)
    subprocess.run(["node", str(Path(__file__).with_name("bake-default-plans.js")), "mecha"], check=True)
