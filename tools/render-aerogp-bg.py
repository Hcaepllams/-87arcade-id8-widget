"""Bake the full-cluster cockpit and transparent instrument seats."""
import json
import runpy
import subprocess
import tempfile
import zlib
from pathlib import Path
from PIL import Image, ImageDraw

shared = runpy.run_path(str(Path(__file__).with_name('render-frame-bg.py')))
ROOT, ASSETS = shared['ROOT'], shared['ASSETS']
packed, quantize = shared['packed'], shared['quantize']
INK, ICE, BLUE, FIRE = '#F4F8FF', '#4E8EFF', '#FFD939', '#FF4058'


def glyph(ch, size):
    tile = Image.new('L', (80, 100))
    draw = ImageDraw.Draw(tile)
    for stroke in shared['PATHS'][ch].split():
        pts = [(5 + 5.5*x + 2.2*(10-y), 7+8.5*y) for x,y in shared['points'](stroke)]
        draw.line(pts, fill=255, width=10, joint='curve')
    return tile.resize((max(2, round(.8*size)), size), Image.Resampling.LANCZOS)


def atlas(size):
    chars = list(shared['PATHS'])
    width = glyph('A', size).width
    sheet = Image.new('L', (len(chars)*width, size))
    glyphs = {}
    for i,ch in enumerate(chars):
        sheet.paste(glyph(ch, size), (i*width,0))
        glyphs[ord(ch)] = [i*width,0,width,size,0,-size,width if ch!=' ' else width//2]
    return dict(size=size, atlasW=sheet.width, atlasH=size, glyphs=glyphs, alpha=packed(sheet.tobytes()))


def formula(w):
    im = Image.new('RGBA', (200, 450))
    d = ImageDraw.Draw(im)
    def body(half, color, edge=INK):
        points = half + [(200-x,y) for x,y in reversed(half)]
        d.polygon(points, fill=color)
        d.line(points+points[:1], fill=edge, width=3, joint='curve')
    body([(102,1),(118,53),(194,35),(196,56),(131,86),(116,82),
          (126,158),(160,191),(179,220),(172,317),(141,358),(151,399),
          (188,391),(188,421),(119,437)], '#234CAA')
    body([(101,6),(111,56),(114,132),(124,170),(119,186)], INK)
    for side in (-1,1):
        def flank(points,color):
            d.polygon([(100+side*x,y) for x,y in points],fill=color)
        for y,ww,hh in [(81,26,45),(143,26,45),(312,33,73)]:
            flank([(10,y+8),(87,y+14),(87,y+19),(10,y+15)],ICE)
            x=100+side*(99-ww/2)
            d.rounded_rectangle((int(x-ww/2),y,int(x+ww/2),y+hh),6,fill='#121C2B',outline='#9AB8CB',width=3)
        flank([(23,178),(61,202),(72,227),(58,291),(38,321)],INK)
        flank([(33,192),(59,214),(65,227),(49,216)],FIRE)
        flank([(38,232),(59,243),(49,283),(35,299)],'#101A2F')
        flank([(42,288),(57,276),(51,312),(34,337)],BLUE)
        flank([(12,408),(31,407),(33,447),(12,447)],ICE)
        flank([(15,434),(29,434),(29,447),(15,447)],'#0A182A')
    body([(101,144),(113,162),(122,203),(117,239),(106,258)],'#081A36',ICE)
    return im.resize((w,round(w*2.25)),Image.Resampling.LANCZOS)


def backdrop():
    src = Image.open(ROOT/'artifacts/aerogp-redesign/bg-aerogp-ultrawide-raw.jpg')
    # The photograph's dark slit occupies source rows 204..257. Keep those
    # rows at their measured global height and fit the lower cockpit beneath.
    im = Image.new('RGB',(688,313))
    stops = [(150,0),(204,19),(258,46),(402,71),(src.height,313)]
    for (sy,y),(end,bottom) in zip(stops,stops[1:]):
        im.paste(src.resize((688,bottom-y),Image.Resampling.LANCZOS,(0,sy,src.width,end)),(0,y))
    im = quantize(im.convert('RGBA'))
    # Trace every dark row through the central slit and inset the shared safe area.
    runs = []
    for y in range(19,46):
        left = right = im.width//2
        if max(im.getpixel((left,y))[:3]) > 12: continue
        while max(im.getpixel((left-1,y))[:3]) <= 12: left -= 1
        while max(im.getpixel((right+1,y))[:3]) <= 12: right += 1
        if right-left > 160: runs.append((left,right,y))
    l,r = max(a for a,b,y in runs)+2,min(b for a,b,y in runs)-1
    visor = dict(x=392+2*l,y=166+2*runs[0][2],w=2*(r-l),h=2*(runs[-1][2]-runs[0][2]+1))
    stem = ASSETS/'themes/aerogp-backdrop'
    stem.with_suffix('.rgba.z').write_bytes(zlib.compress(im.tobytes(),9))
    stem.with_suffix('.json').write_text(json.dumps(dict(w=688,h=313,visor=visor,
        slitRows=[[392+2*a,392+2*b+2,166+2*y] for a,b,y in runs]))+'\n')
    return visor


def bake(mode,w,h,car_width,visor):
    sport = mode == 'sport'
    im = Image.new('RGBA',(w,h))
    regions = {}
    def face(name,x,y,right,bottom):
        r = dict(x=x,y=y,w=right-x,h=bottom-y)
        regions[name] = dict(rect=r,bounds=r.copy(),outline=[(x,y),(right-1,y),(right-1,bottom-1),(x,bottom-1)])
    vx,vy = visor['x']-(690 if sport else 590),visor['y']-(198 if sport else 176)
    face('visor',vx,vy,vx+visor['w'],vy+visor['h'])
    top,bottom = (116,411) if sport else (138,464)
    margin = 18 if sport else 22
    gap = 12 if sport else 18
    width = (w-2*margin-2*gap)//3
    for i,name in enumerate(('left','center','right')):
        x = (margin+i*(width+gap))//2*2
        face(name,x,top,x+width,bottom-10)
    bay_width = 334 if sport else 390
    face('bay',(w-bay_width)//2,bottom+5,(w+bay_width)//2,h-(34 if sport else 28))
    # Chamfered glass seats follow the angular outer fairings.
    glass = Image.new('RGBA',(w,h))
    d = ImageDraw.Draw(glass)
    for name,region in regions.items():
        if name=='visor': continue
        r=region['rect']
        x,y=r['x']-5,r['y']-5
        end,base=r['x']+r['w']+4,r['y']+r['h']+4
        poly=[(x+9,y),(end,y),(end,base-9),(end-9,base),(x,base),(x,y+9)]
        d.polygon(poly,fill=(5,9,18,148),outline=(53,101,137,108))
        d.line((x+10,y,end-12,y),fill='#416EB4')
        d.line((x+10,y,x+30,y),fill='#FFD637',width=2)
    im=Image.alpha_composite(im,glass)
    car=formula(car_width)
    meta=dict(variant="wedge",width=w,height=h,regions=regions,palette=[BLUE,ICE,'#FFAD58'],
              chassis=dict(w=car.width,h=car.height,rgba=packed(car.tobytes())))
    # Compile the showcase through the shipping compositor to keep slot geometry identical.
    compiler="""
const fs=require('fs');
const [mode,dir]=process.argv.slice(1);
const {Canvas}=require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const {settings}=require(require('path').join(process.env.SIMULATOR_DIR, 'cyber-review'));
const {compose}=require('./aerogp-render');
const meta=JSON.parse(fs.readFileSync(dir+'/meta.json'));
const layout=settings('aerogp',mode).modes[mode];
const cv=new Canvas(meta.width,meta.height);
cv.d.set(fs.readFileSync(0));
const plans=compose(cv,mode,layout,meta);
fs.writeFileSync(dir+'/layout.json',JSON.stringify({plans,columns:layout.columns,primary:layout.primary}));
process.stdout.write(Buffer.from(cv.d));
"""
    clean=quantize(im).tobytes()
    with tempfile.TemporaryDirectory() as temp:
        tmp=Path(temp)
        (tmp/'meta.json').write_text(json.dumps(meta))
        pixels=subprocess.check_output(['node','-e',compiler,mode,temp],input=clean,cwd=ROOT)
        meta.update(json.loads((tmp/'layout.json').read_text()))
    baked=quantize(Image.frombytes('RGBA',(w,h),pixels)).tobytes()
    # The sparse XOR restores the untouched panorama when a driver rearranges slots.
    meta['restore']=packed(bytes(a^b for a,b in zip(baked,clean)))
    stem=ASSETS/'themes'/f'aerogp-{mode}-bg'
    stem.with_suffix('.rgba.z').write_bytes(zlib.compress(baked,9))
    stem.with_suffix('.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')


if __name__=='__main__':
    (ASSETS/'fonts/aerogp-label.json').write_text(json.dumps(dict(sizes=[atlas(n) for n in (8,10,12,14,16,20)]),separators=(',',':'))+'\n')
    visor=backdrop()
    bake('road',1040,608,104,visor)
    bake('sport',840,528,80,visor)
    subprocess.run(["node", str(Path(__file__).with_name("bake-default-plans.js")), "aerogp"], check=True)
