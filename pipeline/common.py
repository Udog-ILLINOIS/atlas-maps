"""Shared by 02_tiles.py and 03_search.py: raw access, category mapping, cleaned POI list with one importance rank."""
import duckdb, os, re, math, json, hashlib, unicodedata
from collections import defaultdict, Counter
import numpy as np, shapely
from shapely.strtree import STRtree
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),".."); RAW=os.path.join(ROOT,"data","raw"); OUT=os.path.join(ROOT,"data","out")
W,S,E,N=-80.290,25.700,-80.110,25.870
def rows(sql):
    c=duckdb.connect(); c.execute("set enable_progress_bar=false")
    r=c.execute(re.sub(r"\{(\w+)\}",lambda m:f"'{RAW}/{m[1]}.parquet'",sql)); k=[d[0] for d in r.description]
    return [dict(zip(k,x)) for x in r.fetchall()]
def hid(s): return int.from_bytes(hashlib.blake2b(s.encode(),digest_size=4).digest(),"big") or 1
def fold(s): return "".join(ch for ch in unicodedata.normalize("NFKD",s) if not unicodedata.combining(ch)).lower()
def norm(s): return re.sub(r"\s+"," ",re.sub(r"[^a-z0-9]+"," ",re.sub(r"['’.]","",fold(s)).replace("&"," and "))).strip()

# icon == category key. (key, label, base importance, taxonomy nodes; the first category whose node is on the place's path wins)
CATS=[l.split("|") for l in """airport|Airport|.60|airport
stadium|Stadium & arena|.80|stadium_arena
hospital|Hospital|.62|hospital
university|College & university|.52|college_university campus_building
museum|Museum|.66|museum
beach|Beach|.62|beach
marina|Marina|.42|marina boating_place
transit|Transit station|.45|train_station bus_station rail_facility_or_service ground_transport_facility_or_service ferry_service public_transit_facility_or_service
theatre|Theatre & music|.46|performing_arts_venue event_venue festival_venue
cinema|Cinema|.48|movie_theater
gallery|Art gallery|.34|arts_and_crafts_space art_gallery
nightlife|Nightclub|.40|dance_club nightlife_venue adult_entertainment_venue casino
bar|Bar|.36|alcoholic_beverage_venue bar lounge pub
coffee|Coffee & cafe|.38|coffee_shop cafe tea_room non_alcoholic_beverage_venue
dessert|Bakery & dessert|.33|bakery dessert_shop ice_cream_shop
fastfood|Fast food|.34|fast_food_restaurant casual_eatery food_truck_stand food_court
restaurant|Restaurant|.38|restaurant food_and_drink
hotel|Hotel|.48|lodging
mall|Shopping mall|.62|shopping_mall department_store
pharmacy|Pharmacy|.40|pharmacy_and_drug_store pharmacy drugstore
grocery|Grocery|.42|grocery_store supermarket food_and_beverage_store convenience_store warehouse_club_store market superstore
gas|Gas station|.40|gas_station fueling_station
charging|EV charging|.30|ev_charging_station
parking|Parking|.28|parking
carrental|Car rental|.28|car_rental_service vehicle_rental_service
carcare|Car repair & sales|.20|vehicle_service automotive_service vehicle_dealer vehicle_parts_store
library|Library|.50|library
school|School|.40|elementary_school middle_school high_school preschool school private_school public_school
police|Police|.48|police_station
fire|Fire station|.44|fire_station
post|Post office|.42|post_office
government|Government & civic|.36|government_office embassy courthouse community_and_government
worship|Place of worship|.34|place_of_worship religious_organization
park|Park|.50|park recreational_trail_or_path dog_park playground
gym|Gym & fitness|.30|gym fitness_studio sport_or_fitness_facility
sports|Sports & recreation|.30|sports_and_recreation
attraction|Attraction|.46|amusement_attraction animal_attraction science_attraction amusement_park memorial_site monument cultural_center gaming_venue arts_and_entertainment historic_site geographic_entities cultural_and_historic
bank|Bank|.34|bank_or_credit_union bank credit_union
atm|ATM|.18|atm
dentist|Dentist|.18|dental_clinic
vet|Vet & pets|.24|veterinary_care veterinarian animal_or_pet_service animal_and_pet_store
doctor|Doctor & clinic|.18|health_care
beauty|Beauty & spa|.20|lifestyle_services personal_or_beauty_service
laundry|Laundry|.22|laundry_service
clothing|Clothing|.28|fashion_and_apparel_store
electronics|Electronics|.28|electronics_store
shop|Shop|.24|shopping
education|Classes & learning|.18|education
finance|Finance & insurance|.10|financial_service
law|Legal|.08|legal_service
realestate|Real estate|.08|real_estate_service housing_or_property_service
home|Home services|.08|home_service building_or_construction_service
travel|Travel services|.14|travel_and_transportation
office|Business|.08|services_and_business""".splitlines()]
NODE={}
for i,(k,_,_,ns) in enumerate(CATS):
    for n in ns.split(): NODE.setdefault(n,i)
BASE={k:float(b) for k,_,b,_ in CATS}; LABEL={k:l for k,l,_,_ in CATS}
NAMECAT=[(r"\bpublix\b|whole foods|trader joe|winn dixie|sedanos|\baldi\b|fresco y mas|milams","grocery"),(r"\bstarbucks\b|dunkin","coffee"),(r"\bwalgreens\b|cvs pharmacy|navarro discount","pharmacy"),(r"^(shell|chevron|exxon|mobil|marathon|sunoco|bp|76|valero|citgo|westar)$","gas")]
def category(name,hier,basic):
    n=norm(name)
    for rx,k in NAMECAT:
        if re.search(rx,n): return k
    best=None
    for node in reversed(hier or []):
        if node in NODE: best=NODE[node]; break
    if best is None and basic in NODE: best=NODE[basic]
    if best is None: return None
    k=CATS[best][0]
    if k=="attraction" and hier and hier[0]=="geographic_entities": k={"beach":"beach"}.get(hier[-1],k)
    return k
CORP=re.compile(r"\b(llc|inc|corp|co|ltd|pa|pl|pllc|the|miami|beach|florida|fl|usa|of|at|and|by|south|north)\b")
def key(s):
    n=norm(s); k=re.sub(r"\s+"," ",CORP.sub(" ",n)).strip(); return k or n
OSMCAT={"international_airport":"airport","regional_airport":"airport","airport":"airport","seaplane_airport":"airport","hotel":"hotel","hospital":"hospital","school":"school","university":"university","college":"university","stadium":"stadium","park":"park","golf_course":"sports","marina":"marina","nature_reserve":"park","library":"library","church":"worship","cathedral":"worship","synagogue":"worship","temple":"worship","religious":"worship","retail":"shop","theme_park":"attraction","cemetery":"attraction","fire_station":"fire","post_office":"post","government":"government","train_station":"transit","playground":"park","dog_park":"park","beach":"beach","plaza":"attraction","railway_station":"transit","subway_station":"transit","ferry_terminal":"transit","bus_station":"transit","museum":"museum"}

# Leaf types whose parent category would mislead ("gym" -> fishing charter, "attraction" -> condominium listed as a historic site)
SUBCAT={"fishing_charter":"sports","fishing_area":"sports","miniature_golf_course":"sports","swimming_pool":"sports","tennis_court":"sports","golf_course":"sports","soccer_field":"sports","race_track":"sports","tobacco_shop":"shop","vitamin_and_supplement_store":"shop","money_transfer_service":"finance",
 "heliport":"travel","limo_service":"travel","taxi_service":"travel","truck_stop":"travel","car_sharing":"carrental","psychic_advising":"office","ticket_office_or_booth":"office","garbage_collection_service":"home",
 "social_or_community_service":"office","charity_organization":"office","youth_organization":"office","senior_citizen_service":"office","labor_union":"office","social_and_human_service":"office"}
SIGHT=re.compile(r"\b(museum|monument|memorial|historic|lighthouse|fort|statue|ruins?|walls?|mural|landmark|sign|villa|castle|mansion|garden|gardens|bridge|causeway|tower museum|freedom tower|plaza|park|district|market|theat(er|re)|house museum|barnacle|observatory|cemetery|church|temple|station|pier|island|stadium)\b")
HOMEY=re.compile(r"\b(condos?|condominiums?|apartments?|lofts?|residences?|association|towers?|villas|suites|homes|assoc|hoa|rentals?)\b")
SHOREPLACE=re.compile(r"\b(miami beach|south beach|sobe|mid beach|north beach)\b")
STATIONY=re.compile(r"\b(station|terminal|stop|metromover|metrorail|tri rail|trirail|port|ferry|bus|central|depot)\b")
def refine(p,osm=False):
    """Second opinion on category from the leaf type and the name; returns None to drop the listing."""
    n=norm(p["name"]); cat=p["cat"]; sub=p["sub"] or ""
    if sub=="money_transfer_service" and not re.search(r"western union|money|envios|cash|remit|transfer|exchange|ria\b|moneygram",n): sub=""   # supermarkets with a counter
    if re.search(r"\bde c ?v\b|\bs de r ?l\b",n): return None                                   # foreign companies geocoded to a mail address
    cat=SUBCAT.get(sub,cat) if cat not in("pharmacy","coffee") or sub in("fishing_charter",) else cat
    if cat=="attraction" and sub=="historic_site" and (HOMEY.search(n) or not SIGHT.search(n)): cat="realestate"
    if cat=="attraction" and HOMEY.search(n) and re.search(r"\b(condo|condos|condominiums?|apartments?|association|hoa)\b",n): cat="realestate"
    if sub=="zoo" and not osm and not re.search(r"zoo|jungle|aquarium|wildlife|animal|safari|parrot|monkey|bird",n): cat="office"; p["sub"]="corporate_or_business_office"
    if cat=="airport" and "seaplane" in n: cat="travel"                                          # "airport" means the one with the terminals
    if cat=="university" and re.match(r"(building|bldg|parking) ?\w{0,5}$",n): cat="education"      # "Building 5000" on a campus
    if cat=="airport" and not osm:
        other=re.search(r"lauderdale|laguardia|heathrow|\bjfk\b|toronto|cancun|punta cana|sangster|montego|orlando|flight",n)
        if other: return None
        if sub=="airport": cat="travel"                                                         # airlines, lounges, gates and duplicates tagged "airport"
        elif sub=="airport_terminal" and not re.search(r"terminal|concourse",n): cat="travel"
    if cat in("hotel","beach","attraction") and not osm and not (p.get("addr") or "").strip() and SHOREPLACE.search(n) and p["x"]<-80.155: return None   # says Miami Beach, pinned on the mainland
    return cat
OSMSUB=[("entertainment",r"museum","museum"),("entertainment",r"casino","nightlife"),("entertainment",r"theat|perform|concert|opera","theatre"),("entertainment",r"","attraction"),("civic",r"police","police"),("civic",r"fire","fire"),("civic",r"city hall|court","government"),("office",r"city hall","government"),("garden",r"","park"),("charging_station",r"","charging"),("medical",r"medical center|hospital","hospital"),("clinic",r"medical center|cancer center","hospital")]
def osm_cat(o):
    if o["cls"] in OSMCAT: return OSMCAT[o["cls"]]
    if o["cls"] is None: return "theatre" if re.search(r"convention center",norm(o["name"])) else None
    for c,rx,k in OSMSUB:
        if o["cls"]==c and re.search(rx,norm(o["name"])): return k

def osm_named():
    """Named OSM features: their presence is the best open signal for 'people consider this a place'."""
    out=[]
    for t in ("building","land_use","land","infrastructure"):
        for r in rows(f"select id,name,class,subtype,wkb from {{{t}}} where name is not null and coalesce(class,'') not in ('pier','bus_stop','stop_position','bridge','viaduct','movable','island','islet','archipelago','tree','motorway_junction','parking','parking_entrance','bicycle_rental','taxiway','taxilane','airport_gate','runway','power_line','substation','street_lamp','gate','toilets','information','artwork','reef','platform','traffic_signals','stop','crossing','residential','grass','wood')"):
            g=shapely.from_wkb(bytes(r["wkb"])); p=shapely.point_on_surface(g) if not g.is_empty else g
            if p.is_empty: continue
            out.append(dict(id=r["id"],name=r["name"],cls=r["class"] or r["subtype"],geom=g,x=p.x,y=p.y,area=g.area*1.11e5*1e5))
    return out

# is_under_construction on a road that OSM keeps open (construction=widening etc., see 04_construction.py) is not a closure
OPEN={}
for v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"construction_open.json")))["ways"].values():
    for i,a,b in v["where"]: OPEN.setdefault(i,[]).append((a,b))
def reopen(i,flags):
    for f in flags or []:
        a,b=f.get('between') or (0,1); probe=[a+(b-a)*k/20 for k in range(1,20)]     # the whole span must be open
        if 'is_under_construction' in (f['values'] or []) and all(any(p<=m<=q for p,q in OPEN.get(i,())) for m in probe): f['values']=[v for v in f['values'] if v!='is_under_construction']
    return flags

NOTPLACE=re.compile(r"Mobile Home|Trailer|^(HMS Bounty|Torch of Friendship|The Rock)$")   # GNIS lists these as populated places; nobody calls them neighbourhoods

def place_points():
    """Neighbourhood label points. Overture's division point for Coconut Grove sits 2.5 km away inside Coral Gables; the median of places whose own address says so is used instead when it is > 1 km off."""
    out={}
    for r in rows("select name,x,y from {division} where subtype='neighborhood' and name is not null"):
        q=rows(f"select median(x) x,median(y) y,count(*) n from (select x,y,unnest(addresses) a from {{place}}) where lower(a.locality)='{r['name'].lower().replace(chr(39),chr(39)*2)}'")[0]
        if q["n"]>=30 and math.hypot((q["x"]-r["x"])*100200,(q["y"]-r["y"])*111200)>1000: out[r["name"]]=(q["x"],q["y"])
    return out

def load_pois():
    cache=os.path.join(RAW,"pois.json")
    if os.path.exists(cache) and os.path.getmtime(cache)>os.path.getmtime(__file__): return json.load(open(cache))
    ZIPS={r["z"] for r in rows("select distinct postcode z from {address}")}|{"33109","33154","33102","33152","33199","33124","33122","33299","33119","33239","33242","33233","33101","33231","33114"}
    P=[]
    for r in rows("select id,name,taxonomy.hierarchy h,basic_category b,confidence c,websites w,phones p,addresses a,x,y from {place} where name is not null and confidence>=0.35"):
        if not(W<=r["x"]<=E and S<=r["y"]<=N): continue
        letters=[ch for ch in r["name"] if ch.isalpha()]
        if not norm(r["name"]) or sum(ord(ch)>0x24f for ch in letters)>.3*len(letters) or re.search(r"\btest(ing)?\b.*\b(bulk|update|page|listing)\b",r["name"].lower()): continue
        a=(r["a"] or [{}])[0] or {}; z=(a.get("postcode") or "")[:5]
        far=(a.get("country") or "US")!="US" or (a.get("region") or "FL")[-2:].upper() not in("FL","DA") or (z and z not in ZIPS)   # listing belongs elsewhere, geocoded here by mistake
        if far and r["c"]<.97: continue
        cat=category(r["name"],r["h"],r["b"])
        if cat in("beach","attraction","park","realestate","office","hotel") and re.match(r"^\d+ .*\b(st|street|ave|avenue|dr|drive|rd|road|ct|court|ter|terrace|pl|place)\b",norm(r["name"])) and re.search(r"\d{5}|miami|\b(st|street|ave|avenue|dr|drive|ct|ter)$",norm(r["name"])): continue
        if cat is None: continue
        P.append(dict(id=hid(r["id"]),name=re.sub(r"\s+"," ",r["name"]).strip(),cat=cat,sub=(r["h"] or [None])[-1],conf=r["c"],web=(r["w"] or [None])[0],tel=(r["p"] or [None])[0],addr=a.get("freeform"),city=a.get("locality"),x=r["x"],y=r["y"],osm=0,key=key(r["name"])))
    # OSM match
    O=osm_named(); tr=STRtree([o["geom"] for o in O]); used=set()
    pts=shapely.points([(p["x"],p["y"]) for p in P])
    pi,oi=tr.query(pts,predicate="dwithin",distance=.0006)
    ok=[key(o["name"]) for o in O]
    def like(a,b):
        if a==b: return True
        A,B=set(a.split()),set(b.split()); return len(A&B)>=max(1,.67*min(len(A),len(B))) and len(A&B)>.5*max(len(A),len(B))
    best=defaultdict(list)
    for a,b in zip(pi,oi):
        if like(P[a]["key"],ok[b]): best[b].append(a)
    for b,L in best.items():
        o=O[b]; want=osm_cat(o)
        a=max(L,key=lambda a:(P[a]["key"]==ok[b],P[a]["cat"]==want,P[a]["conf"]))
        if P[a]["cat"]=="beach" and want not in("beach","park"): continue
        P[a]["osm"]=max(P[a]["osm"],o["area"],1); used.add(b)
        if want and P[a]["cat"] in ("office","attraction","travel","realestate"): P[a]["cat"]=want
    for b,o in enumerate(O):
        if b in used or osm_cat(o) is None or not(W<=o["x"]<=E and S<=o["y"]<=N) or len(norm(o["name"]))<3: continue
        P.append(dict(id=hid(o["id"]),name=o["name"],cat=osm_cat(o),sub=o["cls"] or "convention_center",conf=.9,web=None,tel=None,addr=None,city=None,x=o["x"],y=o["y"],osm=max(1,o["area"]),key=ok[b]))
    # category second opinion; beaches must be at a mapped beach; stations say so ("Bayfront Park" the park, "Bayfront Park Station" the stop)
    sand=STRtree([shapely.from_wkb(bytes(r["wkb"])) for t in("land_use","land") for r in rows(f"select wkb from {{{t}}} where class in('beach','sand')")])
    Q=[]
    for p in P:
        p["cat"]=refine(p,bool(p["osm"]))
        if p["cat"] is None: continue
        if p["cat"]=="beach":
            if not len(sand.query(shapely.Point(p["x"],p["y"]),predicate="dwithin",distance=.0025)) or re.search(r"real estate|media|movers|swimwear|condo|apartment|vacation|rental|flyboard|\bclub\b|\blady\b",norm(p["name"])): p["cat"]="travel" if not p["osm"] else "park"
        if p["cat"]=="transit" and (p["sub"] or "") in("train_station","railway_station","subway_station","bus_station","metro_station","light_rail_and_subway_station") and not STATIONY.search(norm(p["name"])): p["name"]+=" Station"; p["key"]=key(p["name"])
        Q.append(p)
    P=Q
    # base score
    stack=Counter((round(p["x"],5),round(p["y"],5)) for p in P)
    chain=Counter(p["key"] for p in P)
    for p in P:
        s=BASE[p["cat"]]-(.07 if chain[p["key"]]>=5 and p["cat"] in("mall","pharmacy","grocery","gas","coffee","fastfood","bank","shop","restaurant") else 0)+.22*(p["conf"]-.8)+(.04 if p["web"] else 0)+(.02 if p["tel"] else 0)
        if p["osm"]: s+=.10+.025*max(0,math.log10(p["osm"]+1)-2)
        s-=.035*math.log2(stack[(round(p["x"],5),round(p["y"],5))])
        if p["cat"] in("airport","hospital","beach","park","attraction","university","stadium","mall","museum") and not p["osm"]: s-=.13   # vendors and offices inside such places are tagged alike
        if re.search(r"\b(llc|inc|corp|pa|md|dr|dds|office|suite|associates)\b",norm(p["name"])): s-=.08
        if re.search(r"\bde c ?v\b|\bs de r ?l\b|\bs a s?\b$",norm(p["name"])): s-=.25
        p["s"]=s
    # dedupe: same key within 150 m, near-same key within 40 m
    for p in P: p["tk"]=frozenset(p["key"].split())
    P.sort(key=lambda p:-p["s"]); grid=defaultdict(list); keep=[]
    for p in P:
        gx,gy=int(p["x"]/.0015),int(p["y"]/.0014); dup=False
        for i in(-1,0,1):
            for j in(-1,0,1):
                for q in grid[(gx+i,gy+j)]:
                    if p["tk"].isdisjoint(q["tk"]): continue
                    d=math.hypot((p["x"]-q["x"])*100200,(p["y"]-q["y"])*111200)
                    if (d<150 and p["key"]==q["key"]) or (d<60 and p["cat"]==q["cat"] and like(p["key"],q["key"])) or (d<80 and p["tel"] and p["tel"]==q["tel"] and like(p["key"],q["key"])): dup=True; q["tel"]=q["tel"] or p["tel"]; q["web"]=q["web"] or p["web"]; q["addr"]=q["addr"] or p["addr"]; break
                if dup: break
            if dup: break
        if not dup: keep.append(p); grid[(gx,gy)].append(p)
    # one entry per landmark: exact same name, same landmark category, and one copy matches a mapped OSM feature
    first={}
    for p in keep:
        k=(p["key"],p["cat"])
        if p["cat"] in("airport","stadium","museum","mall","hospital","marina","park") and k in first and " " in p["key"]: p["drop"]=1
        elif p["osm"]: first.setdefault(k,p)
        # a listing without address whose name matches an addressed or mapped one of the same kind a few km away is that place, pinned badly
        elif p["cat"] in("hotel","airport","hospital","museum","stadium") and not p["osm"] and not (p["addr"] or "").strip() and len(p["key"].split())>1:
            for q in keep:
                if q is p or q["cat"]!=p["cat"] or q.get("drop") or not(q["osm"] or (q["addr"] or "").strip()) or not like(p["key"],q["key"]): continue
                if 150<math.hypot((p["x"]-q["x"])*100200,(p["y"]-q["y"])*111200)<8000: p["drop"]=1; break
    keep=[p for p in keep if not p.get("drop")]
    # landmark signal: how many OTHER nearby places carry this name inside theirs ("loanDepot park Sales HQ")
    g2=defaultdict(list)
    for p in P: g2[(int(p["x"]/.006),int(p["y"]/.0055))].append(p)
    for p in keep:
        k=p["key"]
        if BASE[p["cat"]]<.3 or len(k)<6 or " " not in k and len(k)<8: continue
        gx,gy=int(p["x"]/.006),int(p["y"]/.0055); rx=" "+k+" "; n=0
        for i in(-1,0,1):
            for j in(-1,0,1):
                for q in g2[(gx+i,gy+j)]:
                    if q is not p and rx in " "+q["key"]+" ": n+=1
        p["men"]=n
        if n: p["s"]+=min(.16,.045*math.log2(1+n))
    for p in keep:
        del p["tk"]; p["rank"]=int(round(1000*(1-max(0,min(1,(p["s"]+.05)/1.1))))); p["x"]=round(p["x"],6); p["y"]=round(p["y"],6)
    seen=set(); res=[]
    for p in sorted(keep,key=lambda p:p["rank"]):
        while p["id"] in seen: p["id"]=(p["id"]+1)&0xffffffff
        seen.add(p["id"]); res.append(p)
    with open(cache+".tmp","w") as f: json.dump(res,f)
    os.replace(cache+".tmp",cache); return res
if __name__=="__main__":
    P=load_pois(); print(len(P)); print(Counter(p["cat"] for p in P).most_common())
    for p in P[:90]: print(p["rank"],p["cat"],p["name"],p.get("men"),int(p["osm"]))
