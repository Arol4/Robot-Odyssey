"""Robot Odyssey's model library. Run in Blender with npm run assets.

Meshes use metres and face Blender -Y, which becomes +Z on glTF export.
Rigid parts share one indexed mesh so instances stay inexpensive in WebGL.
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "assets" / "blender"
EXPORTS = ROOT / "public" / "models"
TAU = math.tau
LIBRARY = {}


def linear(channel):
    return channel / 12.92 if channel <= 0.04045 else ((channel + .055) / 1.055) ** 2.4


def paint(name, hexcolor, metallic=0.0, glow=0.0, roughness=.65):
    rgb = [linear(int(hexcolor[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*rgb, 1)
    if not material.node_tree:
        material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if glow:
        shader.inputs["Emission Color"].default_value = (*rgb, 1)
        shader.inputs["Emission Strength"].default_value = glow
    LIBRARY[name] = material


def palette():
    LIBRARY.clear()
    for args in [
        ("Porcelain", "ECE8D5", .13), ("Chalk", "FFFAE9", .10),
        ("Shade", "A8B6B5", .23), ("Iron", "45505B", .34),
        ("Rubber", "262E3A", .12), ("Graphite", "353D4B", .34),
        ("Glass", "0D2D39", .43, .08, .24), ("Orange", "E77234", .13),
        ("Amber", "FFC078", .08, .45), ("Signal", "A1FFFF", .06, 2.1),
        ("Aqua", "38DCEB", .12, 1.1), ("Crystal", "48DCED", .16, .45),
        ("DeepIce", "1383A7", .14, .3), ("Ice", "A5F9F4", .10, .8),
        ("Alarm", "FF5C30", .12, 1.8), ("Copper", "AB614A", .22),
        ("Concrete", "B9A296", .03), ("Sand", "D49271"), ("Sandlit", "DA9977"),
        ("Rose", "C2816D"), ("Sienna", "AA6C5F"), ("Sediment", "DC9D7B"),
        ("Wine", "875D60"), ("Ochre", "C98A6F"), ("Bark", "604D4A"),
        ("Patina", "547D76"), ("Sage", "729685"), ("Needle", "8FA48C"),
    ]:
        paint(*args)


class Part:
    """Join geometry during construction, retaining per-face palette and flat normals."""

    def __init__(self, name):
        self.name = name
        self.vertices = []
        self.faces = []
        self.colors = []

    def geometry(self, vertices, faces, colors):
        offset = len(self.vertices)
        self.vertices.extend(vertices)
        self.faces.extend(tuple(offset + index for index in face) for face in faces)
        self.colors.extend([colors] * len(faces) if isinstance(colors, str) else colors)

    def finish(self, pivot=(0, 0, 0), parent=None):
        pivot = Vector(pivot)
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([Vector(v) - pivot for v in self.vertices], [], self.faces)
        unique = list(dict.fromkeys(self.colors))
        for color in unique:
            mesh.materials.append(LIBRARY[color])
        for poly, color in zip(mesh.polygons, self.colors):
            poly.material_index = unique.index(color)
        edit = bmesh.new()
        edit.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(edit, faces=edit.faces)
        edit.to_mesh(mesh)
        edit.free()
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = parent
        # NLA evaluation resets keyed location between strips. Keep the structural
        # pivot in delta_location; the clips then contain only servo displacement.
        obj.delta_location = pivot - (Vector(parent["pivot"]) if parent else Vector())
        obj["pivot"] = list(pivot)
        return obj


def loft(p, rings, side, caps=None):
    """Connect equal-sized polygon contours into a closed solid."""
    n = len(rings[0])
    faces = [tuple(reversed(range(n)))]
    colors = [caps or (side if isinstance(side, str) else side[0])]
    for band in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            faces.append((band*n+j, band*n+k, (band+1)*n+k, (band+1)*n+j))
            colors.append(side if isinstance(side, str) else side[band*n+j])
    faces.append(tuple((len(rings) - 1)*n + j for j in range(n)))
    colors.append(caps or colors[-1])
    p.geometry([v for ring in rings for v in ring], faces, colors)


def box(p, center, size, material, cut=.14, bevel=.045):
    """Armor panels have clipped corners in plan and chamfered vertical edges."""
    x, y, z = center
    w, d, h = size
    r = min(w, d) * cut
    bevel = min(bevel, h*.24, w*.09, d*.09)
    rings = []
    for dz, inset in [(-h/2, bevel), (-h/2+bevel, 0), (h/2-bevel, 0), (h/2, bevel)]:
        a, b = w/2 - inset, d/2 - inset
        c = min(r, a*.65, b*.65)
        rings.append([(x+i, y+j, z+dz) for i,j in [
            (-a+c,-b),(a-c,-b),(a,-b+c),(a,b-c),(a-c,b),(-a+c,b),(-a,b-c),(-a,-b+c)]])
    loft(p, rings, material)


def rod(p, start, end, radius, mat, sides=8, top_radius=None):
    a, b = Vector(start), Vector(end)
    direction = (b - a).normalized()
    if direction.length < .001:
        return
    u = direction.cross(Vector((0, 0, 1)) if abs(direction.z) < .9 else Vector((0, 1, 0))).normalized()
    v = direction.cross(u).normalized()
    coords = [u * math.cos(TAU*j/sides) + v * math.sin(TAU*j/sides) for j in range(sides)]
    other_radius = radius if top_radius is None else top_radius
    loft(p, [[a + vec*radius for vec in coords], [b + vec*other_radius for vec in coords]], mat)


def band(p, points, radius, mat, sides=6):
    for a, b in zip(points, points[1:]):
        rod(p, a, b, radius, mat, sides)


def panel(p, outline, y, depth, mat):
    """Extrude an outline drawn in the front elevation (X, Z)."""
    loft(p, [[(x, y + offset, z) for x,z in outline] for offset in (-depth/2, depth/2)], mat)


def digit(p, number, x, y, z, height, material):
    """Small seven-segment painted fleet marking."""
    segments = [((0,1),(.54,1)),((.54,1),(.54,.5)),((.54,.5),(.54,0)),
                ((0,0),(.54,0)),((0,.5),(0,0)),((0,1),(0,.5)),((0,.5),(.54,.5))]
    for index in {"0":(0,1,2,3,4,5),"7":(0,1,2)}[number]:
        a, b = segments[index]
        rod(p, (x+a[0]*height,y,z+a[1]*height), (x+b[0]*height,y,z+b[1]*height), height*.055, material, 4)


def action_track(obj, name, poses):
    original_position = obj.location.copy()
    for frame, pitch, roll, yaw, lift in poses:
        obj.rotation_euler = tuple(math.radians(val) for val in (pitch, roll, yaw))
        obj.location = original_position + Vector((0,0,lift))
        obj.keyframe_insert(data_path="rotation_euler", frame=frame, group="Servos")
        obj.keyframe_insert(data_path="location", frame=frame, group="Servos")
    ad = obj.animation_data
    action = ad.action
    action.name = f"{name} - {obj.name}"
    slot = ad.action_slot
    ad.action = None
    track = ad.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    if slot:
        strip.action_slot = slot
    strip.extrapolation = 'NOTHING'
    obj.rotation_euler = (0,0,0)
    obj.location = original_position


def hero():
    # Field robot KO-07. The inset glass face and twin backpack cells read at chase-camera distance.
    p = Part("KO07 pressure hull")
    box(p,(0,0,1.05),(.70,.49,.69),"Graphite",.22,.07)
    box(p,(0,-.02,1.18),(.86,.56,.53),"Porcelain",.23,.095)
    panel(p,[(-.33,1.28),(.33,1.28),(.25,1.02),(-.25,1.02)],-.304,.025,"Shade")
    box(p,(0,-.337,1.21),(.29,.035,.066),"Graphite",.06,.007)
    box(p,(-.048,-.36,1.21),(.144,.02,.026),"Aqua",.05,.003)
    digit(p,"0",.16,-.329,1.095,.078,"Graphite")
    digit(p,"7",.224,-.329,1.095,.078,"Graphite")
    box(p,(0,.325,1.12),(.64,.28,.59),"Rubber",.12,.045)
    box(p,(0,.472,1.13),(.46,.065,.40),"Shade",.16,.02)
    box(p,(0,.511,1.16),(.34,.03,.18),"Glass",.1,.01)
    for x in [-.105,-.035,.035,.105]:
        box(p,(x,.535,1.16),(.035,.02,.093),"Aqua",.05,.005)
    for s in [-1,1]:
        x = s*.303
        rod(p,(x,.355,.90),(x,.355,1.36),.106,"Orange")
        for z in [.93,1.31]:
            rod(p,(x,.355,z-.025),(x,.355,z+.025),.117,"Graphite")
        box(p,(s*.319,-.26,1.33),(.11,.10,.115),"Orange",.12,.015)
    rod(p,(0,0,1.39),(0,0,1.56),.185,"Rubber",12)
    body = p.finish((0,0,.91))
    h = Part("KO07 optical assembly")
    box(h,(0,.015,1.782),(.995,.745,.555),"Graphite",.24,.09)
    box(h,(0,-.005,1.819),(1.012,.75,.505),"Porcelain",.24,.086)
    box(h,(0,-.348,1.784),(.88,.146,.34),"Rubber",.21,.041)
    panel(h,[(-.397,1.87),(-.329,1.927),(.329,1.927),(.397,1.87),(.366,1.726),(.302,1.663),(-.302,1.663),(-.366,1.726)],-.426,.053,"Glass")
    for s in [-1,1]:
        x = .176*s
        panel(h,[(x-.073,1.815),(x-.052,1.835),(x+.058,1.835),(x+.074,1.819),(x+.062,1.772),(x-.06,1.772)],-.458,.011,"Signal")
        rod(h,(s*.456,.001,1.8),(s*.531,.001,1.8),.133,"Shade",10)
        rod(h,(s*.521,.001,1.8),(s*.543,.001,1.8),.09,"Rubber",10)
        rod(h,(s*.543,.001,1.8),(s*.551,.001,1.8),.043,"Orange",8)
    rod(h,(.32,.22,2.025),(.385,.24,2.24),.021,"Graphite",6,.012)
    rod(h,(.385,.24,2.225),(.393,.245,2.26),.028,"Aqua",6)
    box(h,(0,.376,1.805),(.45,.023,.20),"Shade",.15,.008)
    for k in range(5):
        box(h,(-.14+k*.07,.393,1.807),(.033,.025,.10),"Graphite",.04,.004)
    head = h.finish((0,0,1.54), body)
    action_track(head,"Idle",[(1,0,0,0,0),(33,-2,2,-4,0),(65,0,0,0,0)])
    action_track(body,"Idle",[(1,0,0,0,0),(33,1,0,0,.025),(65,0,0,0,0)])
    action_track(body,"Walk",[(1,4,0,-3,0),(7,4,0,0,.048),(13,4,0,3,0),(19,4,0,0,.048),(25,4,0,-3,0)])
    for s, side in [(-1,"right"),(1,"left")]:
        a = Part(f"KO07 {side} arm")
        rod(a,(s*.36,0,1.35),(s*.595,0,1.35),.123,"Rubber",10)
        box(a,(s*.543,0,1.34),(.255,.387,.26),"Porcelain",.22,.046)
        box(a,(s*.607,0,1.13),(.16,.18,.245),"Iron",.2)
        rod(a,(s*.532,0,1.058),(s*.708,0,1.058),.108,"Rubber")
        box(a,(s*.637,-.045,.942),(.235,.265,.250),"Shade",.18)
        box(a,(s*.641,-.019,.982),(.25,.271,.092),"Orange",.20,.018)
        box(a,(s*.64,-.055,.775),(.172,.208,.145),"Rubber")
        hand = a.finish((s*.451,0,1.35),body)
        action_track(hand,"Walk",[(1,-s*25,0,0,0),(13,s*25,0,0,0),(25,-s*25,0,0,0)])
        l = Part(f"KO07 {side} leg")
        x = s*.228
        rod(l,(x,0,.55),(x,0,.89),.142,"Rubber",9)
        box(l,(x,-.007,.718),(.273,.307,.248),"Porcelain",.21,.038)
        rod(l,(x-.164,-.016,.52),(x+.164,-.016,.52),.117,"Iron",9)
        box(l,(x,-.097,.515),(.253,.212,.153),"Orange",.22,.03)
        box(l,(x,.012,.346),(.251,.263,.256),"Shade",.17)
        rod(l,(x,0,.166),(x,0,.295),.103,"Rubber")
        box(l,(x,-.062,.112),(.328,.48,.18),"Graphite",.18,.03)
        box(l,(x,-.141,.159),(.322,.336,.116),"Porcelain",.19,.031)
        box(l,(x,-.045,.035),(.345,.473,.07),"Rubber",.18,.01)
        leg = l.finish((x,0,.85))
        action_track(leg,"Walk",[(1,s*24,0,0,0),(7,0,0,0,.026 if s<0 else 0),(13,-s*24,0,0,0),(19,0,0,0,.026 if s>0 else 0),(25,s*24,0,0,0)])


def drone():
    p = Part("Sentry M4")
    box(p,(0,0,.64),(.85,.96,.49),"Graphite",.30,.10)
    box(p,(0,-.04,.79),(.89,.91,.257),"Shade",.29,.065)
    box(p,(0,.06,.91),(.57,.51,.075),"Orange",.22,.024)
    box(p,(0,-.435,.627),(.68,.16,.229),"Rubber",.2,.03)
    box(p,(0,-.535,.65),(.46,.054,.073),"Alarm",.08,.015)
    for s in [-1,1]:
        panel(p,[(s*.34,.76),(s*.58,.91),(s*.87,.85),(s*.91,.74),(s*.56,.68)],.075,.44,"Iron")
        rod(p,(s*.729,.08,.48),(s*.729,.08,.80),.219,"Graphite",10)
        rod(p,(s*.729,.08,.78),(s*.729,.08,.834),.229,"Orange",10)
        rod(p,(s*.729,.08,.466),(s*.729,.08,.493),.158,"Alarm",10)
        for y in [-.21,.285]:
            band(p,[(s*.30,y,.56),(s*.456,y+.058,.36),(s*.544,y-.017,.134),(s*.5,y-.105,.065)],.035,"Iron")
            rod(p,(s*.456,y+.058,.36),(s*.535,y,.186),.061,"Shade",6,.042)
    rod(p,(0,.30,.87),(0,.42,1.094),.02,"Iron",6)
    rod(p,(0,.42,1.083),(0,.43,1.11),.035,"Alarm",6)
    p.finish()


def shard(p, center, radius, height, lean, sides=6):
    x,y,z = center
    rings = []
    for f, r in [(0,.25),(.21,.85),(.73,1),(.90,.62),(.999,.015)]:
        rings.append([(x+lean[0]*f+radius*r*math.cos(i*TAU/sides+.28),
                       y+lean[1]*f+radius*r*math.sin(i*TAU/sides+.28),z+height*f)
                      for i in range(sides)])
    shades = ["Crystal","Ice","Aqua","DeepIce","Crystal","DeepIce"]
    loft(p,rings,[shades[(j+k//2)%len(shades)] for k in range(4) for j in range(sides)],"Ice")


def crystal():
    p = Part("Flux lattice")
    shard(p,(0,0,.075),.267,1.42,(.095,.015))
    shard(p,(-.045,.035,.09),.124,.70,(-.281,.085),5)
    shard(p,(.014,.025,.10),.121,.58,(.25,-.12),5)
    p.finish()


def strata(p, center, size, profile, seed, sides):
    """Eroded horizontal sediment beds with vertical seams and a common silhouette."""
    rng = random.Random(seed)
    x, y, z = center
    w, d, h = size
    contour = []
    for j in range(sides):
        angle = TAU * (j + rng.uniform(-.15,.15)) / sides
        radius = rng.uniform(.90,1.06)
        contour.append((math.cos(angle)*radius, math.sin(angle)*radius,
                        rng.uniform(-.07,.07), rng.uniform(-.05,.05)))
    rings = []
    colors = []
    for level, radius, mat in profile:
        rings.append([(x + w * .5 * (a*radius + level*.105), y + d*.5 * (b*radius-level*.11),
                       z + h * (level + tilt*min(level,.5) + fissure*min(level,1-level)))
                      for a,b,tilt,fissure in contour])
        colors.extend([mat] * sides)
    loft(p, rings, colors, profile[-1][-1])


def rock():
    p = Part("Broken sandstone")
    strata(p,(0,0,0),(3.35,2.58,1.63),[(0,.91,"Sienna"),(.20,1,"Rose"),(.25,1.01,"Ochre"),
           (.66,.87,"Sand"),(.86,.65,"Sediment"),(1,.39,"Sandlit")],23,8)
    strata(p,(-.91,-.45,0),(1.52,1.17,.62),[(0,1,"Rose"),(.50,.94,"Sand"),(1,.55,"Sandlit")],4,7)
    p.finish()


def mesa():
    p = Part("Layered escarpment")
    profile = [(0,1,"Wine"),(.105,.91,"Sienna"),(.20,.79,"Rose"),(.25,.82,"Sienna"),
               (.34,.78,"Ochre"),(.39,.69,"Rose"),(.55,.62,"Sienna"),(.595,.68,"Sediment"),
               (.63,.65,"Rose"),(.70,.57,"Ochre"),(.885,.55,"Rose"),(.905,.59,"Sediment"),
               (.96,.57,"Ochre"),(1,.49,"Sandlit")]
    strata(p,(0,0,0),(13.9,10.25,11.8),profile,23,12)
    strata(p,(-4.62,-.28,0),(6.4,8.1,5.8),profile,81,9)
    p.finish()


def spire():
    p = Part("Needle butte")
    strata(p,(0,0,0),(5.7,4.8,13.6),[(0,1,"Wine"),(.13,.81,"Sienna"),(.22,.59,"Rose"),
           (.30,.54,"Sand"),(.33,.57,"Ochre"),(.46,.46,"Sienna"),(.61,.37,"Rose"),(.65,.44,"Sediment"),
           (.69,.43,"Ochre"),(.84,.32,"Sienna"),(.92,.36,"Sand"),(1,.19,"Sandlit")],9,8)
    p.finish()


def terrain():
    p = Part("Alluvial floor")
    rng = random.Random(711)
    n = 9
    points = []
    for j in range(n+1):
        for i in range(n+1):
            edge = i in (0,n) or j in (0,n)
            x = i*30/n-15 + (0 if edge else rng.uniform(-.6,.6))
            y = j*30/n-15 + (0 if edge else rng.uniform(-.6,.6))
            points.append((x,y,0 if edge else rng.uniform(-.037,.032)))
    faces, colors = [], []
    for j in range(n):
        for i in range(n):
            a = j*(n+1) + i
            b,c,d = a+1, a+n+2, a+n+1
            faces.extend([(a,b,c),(a,c,d)] if rng.random()>.5 else [(a,b,d),(b,c,d)])
            colors.extend(rng.choices(["Sand","Sandlit","Ochre"],weights=[.76,.17,.07],k=2))
    p.geometry(points,faces,colors)
    # Side walls below the level surface let the same piece serve as a raised tile.
    for a,b in [((-15,-15),(15,-15)),((15,-15),(15,15)),((15,15),(-15,15)),((-15,15),(-15,-15))]:
        p.geometry([(*a,-1.7),(*b,-1.7),(*b,-.39),(*a,-.39),(*a,0),(*b,0)],
                   [(0,1,2,3),(3,2,5,4)],["Sienna","Rose"])
    p.finish()


def tree():
    p = Part("Saltbrush")
    rng = random.Random(362)
    trunk = [(0,0,0),(.16,.09,.73),(.05,.13,1.40),(.24,.06,2.14),(.14,.13,2.77)]
    for i in range(len(trunk)-1):
        rod(p,trunk[i],trunk[i+1],.24-i*.034,"Bark",7,.207-i*.033)
    for i in range(5):
        angle = TAU*i/5 + .4
        outer = Vector((math.cos(angle),math.sin(angle),0))
        root = Vector(trunk[2+i%2])
        knee = root + outer*.37 + Vector((0,0,.2))
        end = knee + outer*(.39 + rng.random()*.29) + Vector((0,0,.84+i*.065))
        rod(p,root,knee,.126,"Bark",6,.1)
        rod(p,knee,end,.102,"Bark",6,.052)
        for j in range(7):
            theta = j*TAU/7 + angle
            vec = Vector((math.cos(theta),math.sin(theta),0))
            across = Vector((-vec.y,vec.x,0))
            mid = end + vec*.31 + Vector((0,0,.34))
            tip = end + vec*rng.uniform(.49,.73) + Vector((0,0,rng.uniform(.37,.81)))
            p.geometry([end, mid+across*.095, mid+Vector((0,0,.094)),mid-across*.095,tip],
                       [(0,1,2),(0,2,3),(1,4,2),(2,4,3),(0,3,4,1)],
                       ["Patina","Sage","Sage","Needle","Patina"])
    p.finish()


def obstacle():
    p = Part("Survey freight")
    box(p,(0,0,.76),(1.86,1.48,1.37),"Iron",.10,.07)
    for z in [.145,1.38]:
        box(p,(0,0,z),(2.02,1.61,.21),"Graphite",.11,.045)
    for sx in [-1,1]:
        for sy in [-1,1]:
            box(p,(sx*.84,sy*.61,.77),(.256,.32,1.34),"Shade",.13,.045)
        box(p,(sx*.914,0,.79),(.10,.77,.83),"Copper",.14,.04)
        for j in [-1,0,1]:
            box(p,(sx*.974,j*.169,.79),(.045,.064,.63),"Orange",.12,.009)
    for sy in [-1,1]:
        y = sy*.755
        box(p,(0,y,.79),(1.37,.079,.82),"Copper",.1,.025)
        box(p,(0,y+sy*.044,.79),(1.172,.044,.62),"Orange",.1,.015)
        box(p,(0,y+sy*.069,.83),(.55,.025,.224),"Graphite",.13,.01)
        box(p,(.125,y+sy*.085,.836),(.145,.011,.045),"Aqua",.02,.002)
    for x in [-.51,.51]:
        box(p,(x,0,1.496),(.157,1.37,.075),"Shade",.12,.015)
    p.finish()


def platform():
    p = Part("Landing deck")
    box(p,(0,0,.202),(6,4,.40),"Iron",.115,.102)
    box(p,(0,0,.412),(5.91,3.91,.17),"Shade",.112,.04)
    # Cables run in dark recessed seams between replaceable deck panels.
    for x in [-1.66,0,1.66]:
        box(p,(x,0,.493),(1.60,3.16,.034),"Concrete",.07,.006)
    for sy in [-1,1]:
        for x in [-1.7,1.7]:
            box(p,(x,sy*1.74,.509),(.945,.071,.014),"Amber",.05,.003)
    for sx in [-1,1]:
        for sy in [-1,1]:
            box(p,(sx*2.59,sy*1.28,.31),(.48,.83,.30),"Graphite",.14,.04)
            box(p,(sx*2.59,sy*1.29,.47),(.22,.55,.039),"Orange",.07,.009)
    p.finish()


def building():
    p = Part("Kestrel relay station")
    box(p,(0,0,.34),(5.88,4.78,.68),"Concrete",.13,.12)
    box(p,(0,0,1.77),(5.37,4.16,2.76),"Shade",.16,.19)
    box(p,(0,0,2.61),(5.52,4.25,.72),"Graphite",.15,.09)
    box(p,(0,.13,3.16),(5.83,4.38,.51),"Porcelain",.15,.065)
    for s in [-1,1]:
        x = s*2.68
        box(p,(x,-.03,2.61),(.15,2.73,.35),"Glass",.12,.028)
        for j in [-1,0,1]:
            box(p,(x+s*.085,j*.70,2.61),(.045,.064,.33),"Shade",.11,.01)
        for y in [-1.32,1.32]:
            box(p,(x,y,1.21),(.40,.44,1.76),"Concrete",.19,.045)
            box(p,(x+s*.208,y,1.56),(.036,.29,.47),"Orange",.1,.008)
    for s in [-1,1]:
        y = s * 2.10
        box(p,(0,y,2.61),(3.76,.12,.37),"Glass",.12,.025)
        for x in [-1.31,-.72,.31,1.26]:
            box(p,(x,y+s*.067,2.61),(.106,.053,.39),"Iron",.07,.012)
    box(p,(-.75,-2.115,1.36),(1.40,.19,1.69),"Iron",.08,.054)
    box(p,(-.75,-2.226,1.36),(1.13,.064,1.52),"Graphite",.12,.031)
    box(p,(-.76,-2.267,1.87),(.82,.035,.09),"Aqua",.07,.009)
    for i in range(3):
        box(p,(.91+i*.24,-2.142,1.54),(.128,.13,.75),"Copper",.10,.025)
    box(p,(-.86,.39,3.70),(2.61,2.57,.76),"Graphite",.22,.13)
    box(p,(-.86,.39,4.05),(2.86,2.72,.25),"Shade",.22,.055)
    for j in range(6):
        box(p,(-.85,.03+j*.14,4.198),(1.53,.074,.08),"Iron",.08,.01)
    for x in [.81,1.62]:
        rod(p,(x,.69,3.34),(x,.69,4.56),.349,"Graphite",10)
        for z in [3.83,4.38]:
            rod(p,(x,.69,z),(x,.69,z+.10),.361,"Orange",10)
        rod(p,(x,.69,4.51),(x,.69,4.70),.41,"Shade",10)
    rod(p,(-1.65,.78,4.16),(-1.65,.78,5.93),.10,"Iron",8,.064)
    rod(p,(-1.65,.78,5.89),(-1.65,.78,6.67),.045,"Orange",6,.022)
    rod(p,(-1.65,.78,6.60),(-1.65,.78,6.72),.044,"Alarm",6)
    for z,r in [(5.38,.34),(5.58,.25),(5.80,.16)]:
        rod(p,(-1.65,.78,z),(-1.65,.78,z+.052),r,"Shade",10)
    p.finish()


def antenna():
    p = Part("Rangefinder")
    box(p,(0,0,.15),(1.82,1.71,.29),"Concrete",.20,.06)
    rod(p,(0,0,.20),(0,0,5.69),.17,"Iron",8,.096)
    for j in range(3):
        a=TAU*j/3
        x,y=math.cos(a)*.74, math.sin(a)*.74
        rod(p,(x,y,.27),(x*.17,y*.17,3.24),.048,"Shade",6,.034)
        rod(p,(x*.58,y*.58,1.51),(0,0,1.51),.042,"Orange",6)
    box(p,(0,0,3.74),(.49,.44,.88),"Porcelain",.16,.05)
    box(p,(0,-.236,3.73),(.31,.055,.25),"Glass",.08,.015)
    for i,r in enumerate([.65,.53,.36]):
        z=4.98+i*.27
        rod(p,(0,0,z),(0,0,z+.065),r,"Shade",12)
    rod(p,(0,0,5.51),(0,0,6.82),.045,"Orange",7,.021)
    rod(p,(0,0,6.80),(0,0,6.93),.050,"Alarm",8)
    p.finish()


def portal():
    p = Part("Extraction gate")
    # Flanged segmented octagonal arch; the centre stays traversable.
    contour=[(-2.42,.22),(-2.42,2.92),(-1.51,4.77),(0,5.54),(1.51,4.77),(2.42,2.92),(2.42,.22)]
    for i,(a,b) in enumerate(zip(contour,contour[1:])):
        outer_a = Vector(a)
        outer_b = Vector(b)
        along = (outer_b-outer_a).normalized()
        normal = Vector((-along.y,along.x))
        def segment(start,end,width,depth,y,material):
            outline = [start-normal*width, start+normal*width, end+normal*width, end-normal*width]
            panel(p,outline,y,depth,material)
        segment(outer_a,outer_b,.337,1.00,0,"Graphite")
        segment(outer_a+along*.048,outer_b-along*.048,.299,.15,-.51,"Shade")
        segment(outer_a+along*.08,outer_b-along*.08,.083,.042,-.608,"Aqua")
        segment(outer_a+along*.088,outer_b-along*.088,.061,.047,.51,"Aqua")
        middle = outer_a*.47+outer_b*.53
        segment(middle-along*.063,middle+along*.063,.365,1.04,0,"Iron")
        if i in (0,5):
            segment(middle+along*.13,middle+along*.33,.344,1.04,0,"Orange")
    for s in [-1,1]:
        x=2.42*s
        box(p,(x,0,.24),(1.29,1.86,.48),"Iron",.17,.077)
        box(p,(x,0,.71),(.91,1.33,.73),"Concrete",.18,.099)
        box(p,(x,-.694,.73),(.60,.079,.31),"Glass",.13,.026)
        box(p,(x,-.745,.73),(.41,.035,.095),"Signal",.06,.012)
    box(p,(0,0,5.50),(.84,1.19,.51),"Porcelain",.21,.095)
    panel(p,[(-.162,5.61),(.162,5.61),(0,5.38)],-.618,.044,"Orange")
    p.finish()


def generate(generators):
    SOURCES.mkdir(parents=True, exist_ok=True)
    EXPORTS.mkdir(parents=True, exist_ok=True)
    requested = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    available = {builder.__name__: builder for builder in generators}
    for name in requested or available:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.preferences.filepaths.save_version = 0
        bpy.context.preferences.filepaths.file_preview_type = 'NONE'
        scene = bpy.context.scene
        scene.name = f"Robot Odyssey - {name}"
        scene.render.fps = 24
        scene.frame_end = 65
        scene.unit_settings.system = 'METRIC'
        palette()
        available[name]()
        scene.frame_set(0)
        bpy.ops.wm.save_as_mainfile(filepath=str(SOURCES / f"{name}.blend"), compress=True)
        bpy.ops.export_scene.gltf(filepath=str(EXPORTS / f"{name}.glb"), export_format='GLB',
                                  export_animations=(name == "hero"), export_animation_mode='NLA_TRACKS',
                                  export_frame_range=False, export_yup=True, export_texcoords=False,
                                  export_normals=True, export_cameras=False, export_lights=False)


if __name__ == "__main__":
    generate([hero, drone, crystal, building, tree, rock, obstacle, platform, terrain, portal,
              mesa, spire, antenna])
