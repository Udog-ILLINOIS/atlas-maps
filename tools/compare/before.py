# Photo | earlier run | later run. python3 tools/compare/before.py <run> <run> <out.jpg> ids
import sys,json,os
from PIL import Image,ImageDraw,ImageFont
R=os.path.dirname(os.path.abspath(__file__))+'/../../';D=R+'.cache/compare/';a,b,out,ids=sys.argv[1:5];S={s['i']:s for s in json.load(open(R+'tools/compare/spots.json'))};W=560;rows=[]
def score(r,i): return ''
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',17) if os.path.exists('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf') else ImageFont.load_default(17)
for i in map(int,ids.split(',')):
    s=S[i];P=[Image.open(f) for f in (f'{D}{i}.jpg',f'{D}runs/{a}/{i}.jpg',f'{D}runs/{b}/{i}.jpg')];H=int(W*P[1].height/P[1].width);r=Image.new('RGB',(3*W+20,H+30),'white');d=ImageDraw.Draw(r)
    for k,(p,t) in enumerate(zip(P,(f"{s['town']}, photo {s['year']} © {s['by']} / Mapillary, CC BY-SA 4.0",'game before','game now'))): r.paste(p.convert('RGB').resize((W,H)),(k*(W+10),28)); d.text((k*(W+10)+2,4),t,fill='black',font=F)
    rows.append(r)
o=Image.new('RGB',(rows[0].width,sum(r.height for r in rows)),'white');y=0
for r in rows:o.paste(r,(0,y));y+=r.height
o.save(out,quality=88)
