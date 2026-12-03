"""Bake panoramic monitors and the movable cockpit instruments on their native pixel grids."""
import base64
import json
import subprocess
import zlib
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[3]
ASSETS = ROOT / 'apps/club-dashboard/assets'
UNITS = {
    '78': ('SYS-78', ['#709EFF', '#FBC454', '#F45B70']),
    'zero': ('ZERO-SYS', ['#51EABB', '#BAF4FF', '#75D9EE']),
    'uni': ('PSY-01', ['#FF4568', '#F2E9E7', '#FF8396'])
}
# Single-stroke capitals on an octagonal drafting grid. A space separates strokes.
PATHS = {
    'A':'0a0260828a 0686','B':'0a007081847505 7586887a0a',
    'C':'8170200208187a89','D':'0a006082887a0a','E':'80000a8a 0575',
    'F':'0a0080 0575','G':'8170200208187a888555','H':'000a 808a 0585',
    'I':'1070 404a 1a7a','J':'3080886a2a08','K':'000a 8006 358a',
    'L':'000a8a','M':'0a0045808a','N':'0a008a80','O':'206082887a2a080220',
    'P':'0a006082847606','Q':'206082887a2a080220 568a','R':'0a006082847606 468a',
    'S':'8170200204157586886a1a09','T':'0080 404a','U':'00082a6a8880',
    'V':'0005478580','W':'00071a456a8780','X':'008a 800a','Y':'004580 454a',
    'Z':'00800a8a','0':'206082887a2a080220','1':'0340404a 1a7a',
    '2':'012070818374180a8a','3':'007081837445 7486886a0a','4':'606a 600686',
    '5':'8000057586886a0a','6':'7070200208186a88867505','7':'0080453a',
    '8':'206082847515040220 157586886a2a080615','9':'8575050402206082886a1a',
    '[':'60000a6a',']':'20808a2a','/':'800a','-':'1676','+':'0585 4149',
    '.':'4a49','%':'800a 10203223130110 65758789796a65','°':'20314233231220',' ':''
}
def points(stroke):
    return [(int(stroke[i],16),int(stroke[i+1],16)) for i in range(0,len(stroke),2)]


def mask(ch, size):
    tile = Image.new('L',(80,96))
    draw = ImageDraw.Draw(tile)
    for stroke in PATHS[ch].split():
        draw.line([(6+8*x,7+8*y) for x,y in points(stroke)], fill=255,width=10,joint='curve')
    return tile.resize((round(size*.86),size),Image.Resampling.LANCZOS)


def packed(buf):
    return base64.b64encode(zlib.compress(buf,9)).decode()


def atlas(size):
    w = mask('A',size).width
    sheet = Image.new('L',(len(PATHS)*w,size))
    glyphs = {}
    for i,ch in enumerate(PATHS):
        sheet.paste(mask(ch,size),(i*w,0))
        glyphs[ord(ch)] = [i*w,0,w,size,0,-size,round(size*.43) if ch==' ' else w+max(1,round(size*.12))]
    return dict(size=size,atlasW=sheet.width,atlasH=size,glyphs=glyphs,alpha=packed(sheet.tobytes()))


def stamp(im,s,x,y,size,color):
    for ch in s:
        m=mask(ch,size)
        im.paste(color,(x,y,x+m.width,y+size),m)
        x+=round(size*.43) if ch==' ' else m.width+max(1,round(size*.12))


def chassis(w,p):
    h=round(w*2.23)
    img=Image.new('RGBA',(400,892))
    d=ImageDraw.Draw(img)
    def coords(path):
        return [(round((50+x)*3.99),round(y*891/223)) for x,y in path]
    def shell(half,fill,edge):
        ps=coords(half+[(-x,y) for x,y in reversed(half)])
        d.polygon(ps,fill=fill)
        d.line(ps+ps[:1],fill=edge,width=3,joint='curve')
    shell([(27,0),(39,3),(44,9),(45,22),(50,33),(50,58),(46,68),(42,77),
           (42,141),(48,151),(50,158),(50,188),(45,199),(43,213),(37,219),(26,223)],
          '#263744','#DAE9EC')
    shell([(28,56),(37,64),(27,93),(22,98)],'#132A39','#9ABBC8')
    shell([(20,98),(25,102),(25,137),(21,146)],'#8495A2','#F1F5ED')
    shell([(22,147),(31,166),(29,175)],'#172D3C','#9DBCC7')
    for side in (-1,1):
        def line(ps,fill,width=3):
            d.line(coords([(side*x,y) for x,y in ps]),fill=fill,width=width,joint='curve')
        def panel(ps,fill,edge):
            d.polygon(coords([(side*x,y) for x,y in ps]),fill=fill)
            line(ps+ps[:1],edge,2)
        panel([(2,17),(29,20),(36,31),(30,53),(20,58),(3,55)],'#B5C1C7','#EBF3F4')
        panel([(40,24),(47,34),(48,54),(35,68),(31,59)],'#8294A1',p[0])
        panel([(38,73),(35,94),(34,137),(39,147),(40,130)],'#486373','#BFCBD0')
        panel([(29,150),(39,145),(48,159),(48,184),(38,178)],'#9FAEB8',p[0])
        panel([(2,179),(27,176),(37,183),(37,195),(17,198),(2,196)],'#A6B5C0','#F4F5EF')
        line([(2,5),(15,5),(17,12),(2,12),(2,5)],'#D4DFE3')
        for xx in (5,8,11): line([(xx,6),(xx+1,11)],'#758695',2)
        line([(20,10),(38,8),(40,13),(28,15),(20,10)],p[1],5)
        line([(9,21),(25,24),(28,32),(23,49)],'#667C89')
        line([(29,56),(35,62),(25,88)],p[0],4)
        line([(3,102),(18,103),(21,109),(21,131),(16,139)],'#5B7180',3)
        line([(1,151),(20,153),(26,165)],'#658698')
        line([(17,203),(39,199),(41,194)],p[1],5)
        line([(2,215),(20,215),(29,212),(37,212)],'#B2C4CB')
        for yy in (34,160):
            for j in range(4): line([(43,yy+j*3),(47,yy+j*3-1)],'#DCE6EB',2)
    return img.resize((w,h),Image.Resampling.LANCZOS)


def quantize(im):
    rgb=[i & 252 for i in range(256)]
    return im.point(rgb*3+list(range(256)))


def bake(unit,mode,w,h):
    name,p=UNITS[unit]
    sport=mode=='sport'
    with Image.open(ROOT/f'artifacts/frame-redesign/bg-frame-{unit}-raw.jpg') as src:
        image=ImageOps.fit(src.convert('RGB'),(w,h),Image.Resampling.LANCZOS)
    if unit=='uni':
        # Neutral ceramic highlights carry the mask. Saturated seam pixels retain their color.
        neutral=Image.frombytes('L',image.size,bytes(round(255*min(1,max(0,(l-140)/65))*
            max(0,1-(max(px)-min(px))/95)) for px,l in zip(image.getdata(),image.convert('L').getdata())))
        image=Image.composite(image.point(lambda v:round(v*.70)),image,neutral)
    else:
        image=image.point(lambda v:round(v*(.96 if unit=='78' else .98)))
    image=image.convert('RGBA')
    head=34 if sport else 42
    d=ImageDraw.Draw(image)
    d.rectangle((0,0,w-1,head-1),fill='#101B26')
    d.line((0,head-1,w,head-1),fill=p[0])
    mid=head//2
    for dx in (0,7):
        d.line([(13+dx,mid-6),(25+dx,mid-6),(32+dx,mid+2),(24+dx,mid+2)],fill=p[1],width=2)
    stamp(image,name+' // 87',48,mid-6,12,'#F5F9FB')
    title='[PANORAMIC // '+mode.upper()+']'
    stamp(image,title,w-18-sum(round(12*.43) if ch==' ' else mask(ch,12).width+1 for ch in title),mid-6,12,'#E6F0F7')
    for j in range(-2,3):
        xx=w//2+j*40
        stamp(image,str((360+j*10)%360).zfill(3),xx-9,mid-11,6,p[1])
    y=18 if sport else 22
    for j in range(20):
        xx=w//2-100+j*10
        d.line((xx,y,xx,y+(6 if j%4==2 else 2)),fill=p[1] if j%4==2 else p[0])
    d.polygon([(w//2-3,y+10),(w//2+3,y+10),(w//2,y+7)],fill=p[1])
    car=chassis(92 if sport else 138,p)
    meta=dict(width=w,height=h,palette=p,chassis=dict(w=car.width,h=car.height,rgba=packed(car.tobytes())))
    # Ask the shipping layout for the exact car datum on the showcase layout.
    compiler="""
const [mode,theme]=process.argv.slice(1);
const layout=require('./simulator/cyber-review').settings(theme,mode).modes[mode];
const {chassisDatum}=require('./apps/club-dashboard/frame-render');
console.log(JSON.stringify(chassisDatum(mode,layout,0)));
"""
    x,y=json.loads(subprocess.check_output(['node','-e',compiler,mode,'frame_'+unit],cwd=ROOT))
    left,top=x-car.width//2-8,y-car.height//2-12
    box=(left,top,left+car.width+16,top+car.height+24)
    patch=quantize(image.crop(box))
    meta['underlay']=dict(x=left,y=top,w=patch.width,h=patch.height,rgba=packed(patch.tobytes()))
    d.line((left,y,box[2]-1,y),fill='#607686')
    d.line((x,top,x,box[3]-1),fill=p[0])
    image.alpha_composite(car,(left+8,top+12))
    baked=quantize(image).tobytes()
    stem=ASSETS/'themes'/f'frame-{unit}-{mode}-bg'
    stem.with_suffix('.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')
    stem.with_suffix('.rgba.z').write_bytes(zlib.compress(baked,9))


if __name__=='__main__':
    (ASSETS/'fonts/frame-label.json').write_text(json.dumps(
        dict(sizes=[atlas(n) for n in (8,10,12,15,18,22)]),separators=(',',':'))+'\n')
    for unit in UNITS:
        for mode,w,h in [('road',1120,660),('sport',760,556)]:
            bake(unit,mode,w,h)
