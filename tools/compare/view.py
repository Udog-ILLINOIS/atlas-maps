# Contact sheets: photo | labels | game | labels. python3 tools/compare/view.py <run> <out.jpg> 3,17,40
import sys,json,os
from PIL import Image,ImageDraw
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../.cache/compare/')
run,out,ids=sys.argv[1:4];S={s['i']:s for s in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'spots.json')))}
C=[(0,0,0),(120,180,255),(90,90,100),(225,200,225),(150,200,90),(20,110,40),(190,90,60),(250,160,30),(250,250,0),(255,0,200),(0,60,200),(120,70,120),(160,160,160),(60,60,60),(255,120,120)]
ids=[int(x) for x in ids.split(',')];W=440;R=[]
def lab(b,w=160):
    h=len(b)//w;m=Image.new('RGB',(w,h));m.putdata([C[v] if v<len(C) else (255,255,255) for v in b]);return m
for i in ids:
    s=S[i];h=round(W/s['ar']);r=Image.new('RGB',(4*W,h+16),'white');g=f'{D}runs/{run}/{i}'
    P=[Image.open(f'{D}{i}.jpg').convert('RGB'),lab(open(f'{D}{i}.lab','rb').read())]
    if os.path.exists(g+'.jpg'):P+=[Image.open(g+'.jpg'),lab(open(g+'.cls','rb').read())]
    for k,m in enumerate(P):r.paste(m.resize((W,h),Image.NEAREST if k%2 else Image.BILINEAR),(k*W,16))
    ImageDraw.Draw(r).text((4,2),f"{i} {s['town']} {s['year']} ({s['set']})",fill='black');R.append(r)
o=Image.new('RGB',(4*W,sum(r.height for r in R)));y=0
for r in R:o.paste(r,(0,y));y+=r.height
o.save(out,quality=85)
