# Tente du cartographe en voyage (Arbestra) : reconstruit le modele de zero.
# Utilisation : Blender 5.2+, espace Scripting, ouvrir ce fichier puis "Executer".
# Ajoute deux collections, TENTE et REPERES, sans rien supprimer dans la scene.
import bpy, bmesh, math
from mathutils import Vector
def get_mat(n,c):
    m=bpy.data.materials.get(n) or bpy.data.materials.new(n)
    m.use_nodes=True; b=next(x for x in m.node_tree.nodes if x.type=='BSDF_PRINCIPLED')
    b.inputs["Base Color"].default_value=(*c,1); b.inputs["Roughness"].default_value=.95; b.inputs["Metallic"].default_value=0
    m.diffuse_color=(*c,1); m.use_backface_culling=True; return m
def vcol(m):
    # couleurs unies par facette, portees par le maillage (pas de texture)
    nt=m.node_tree; b=next(x for x in nt.nodes if x.type=='BSDF_PRINCIPLED')
    if not b.inputs["Base Color"].is_linked:
        a=nt.nodes.new("ShaderNodeVertexColor"); a.layer_name="Couleur"; nt.links.new(a.outputs["Color"],b.inputs["Base Color"])
PARCH=(.80,.65,.36); RIV=(.07,.27,.50); ENCRE=(.13,.05,.02); ROUGE=(.60,.025,.015); PIECE=(.68,.125,.0)
def details(bm,mark):
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import delaunay_2d_cdt
    # --- piece recousue, de biais, sur le pan droit
    bv=BVHTree.FromPolygons([q.co.copy() for q in bm.verts],[[x.index for x in f.verts] for f in bm.faces if f.material_index==0])
    def onto(y,z,off):
        h,n,_,_=bv.ray_cast(Vector((2,y,z)),Vector((-1,0,0)))
        return h+n*off
    cy,cz,a=.21,.535,math.radians(17)
    def P(u,w,off): return onto(cy+u*math.cos(a)-w*math.sin(a),cz+(u*math.sin(a)+w*math.cos(a))*.80,off)
    C=[(-.145,-.15),(.15,-.135),(.14,.15),(-.15,.14)]
    top=[bm.verts.new(P(u,w,.018)) for u,w in C]; bot=[bm.verts.new(P(u*1.03,w*1.03,-.004)) for u,w in C]
    mark(bm.faces.new(top),PIECE)
    for i in range(4): mark(bm.faces.new((bot[i],bot[(i+1)%4],top[(i+1)%4],top[i])),PIECE)
    for u,w,du,dw in[(-.07,-.142,0,1),(.07,-.138,0,1),(.145,-.05,1,0),(.142,.06,1,0),(.06,.147,0,1),(-.07,.143,0,1),(-.148,.05,1,0),(-.146,-.06,1,0)]:
        l,t=.038,.010; q=[(u-du*l-dw*t,w-dw*l-du*t),(u+du*l-dw*t,w+dw*l-du*t),(u+du*l+dw*t,w+dw*l+du*t),(u-du*l+dw*t,w-dw*l+du*t)]
        f=bm.faces.new([bm.verts.new(P(x,y,.027)) for x,y in q]); mark(f,PARCH)
        f.normal_update()
        if f.normal.x<0: f.normal_flip()
    # --- carte deroulee : le dessin est decoupe dans la feuille, rien n'est superpose
    W,H=.27,.17; polys=[]; cols=[]
    def add(p,c): polys.append(p); cols.append(c)
    add([(-W,-H),(W,-H),(W,H),(-W,H)],PARCH)
    mid=[(-.10,-H),(-.03,-.075),(-.085,.02),(.02,.095),(.0,H)]; w=.021
    add([(x+w,y) for x,y in mid]+[(x-w,y) for x,y in mid[::-1]],RIV)
    def cross(x,y,r,t):
        k=t; c=[(k,0),(r,r-k),(r-k,r),(0,k),(-r+k,r),(-r,r-k),(-k,0),(-r,-r+k),(-r+k,-r),(0,-k),(r-k,-r),(r,-r+k)]
        add([(x+p,y+q) for p,q in c],ROUGE)
    cross(.165,.085,.046,.021); cross(-.185,.075,.034,.016); cross(.10,-.10,.034,.016)
    def dash(x0,y0,x1,y1,t=.008):
        d=Vector((x1-x0,y1-y0)).normalized(); n=Vector((-d.y,d.x))*t
        add([(x0-n.x,y0-n.y),(x1-n.x,y1-n.y),(x1+n.x,y1+n.y),(x0+n.x,y0+n.y)],ENCRE)
    dash(.115,-.045,.128,-.008); dash(.137,.010,.150,.035); dash(-.165,.02,-.145,-.015); dash(.06,-.02,.10,.02)
    vv=[];ff=[]
    for p in polys: ff.append(list(range(len(vv),len(vv)+len(p)))); vv+=[Vector(q) for q in p]
    V,_,F,_,_,OF=delaunay_2d_cdt(vv,[],ff,1,1e-6)
    ang=math.radians(-11); O=Vector((.17,-1.0))
    def M(x,y,z): return (O.x+x*math.cos(ang)-y*math.sin(ang),O.y+x*math.sin(ang)+y*math.cos(ang),z)
    Z=.024; bvv=[bm.verts.new(M(p.x,p.y,Z)) for p in V]
    for f,o in zip(F,OF):
        q=bm.faces.new([bvv[i] for i in f]); q.normal_update()
        if q.normal.z<0: q.normal_flip()
        mark(q,cols[max(o)])
    for y,sg in((-H,1),(H,-1)):
        q=bm.faces.new([bm.verts.new(M(*p)) for p in((-W*sg,y,0),(W*sg,y,0),(W*sg,y,Z),(-W*sg,y,Z))]); mark(q,PARCH)
    for x in(-W,W):
        k=5; L=.185; R=[[bm.verts.new(M(x+.036*math.cos(2*math.pi*i/k+.3),yy,.034+.034*math.sin(2*math.pi*i/k+.3))) for i in range(k)] for yy in(-L,L)]
        fs=[bm.faces.new((R[0][(i+1)%k],R[0][i],R[1][i],R[1][(i+1)%k])) for i in range(k)]+[bm.faces.new(R[0]),bm.faces.new(R[1][::-1])]
        for q in fs: mark(q,tuple(c*.86 for c in PARCH))
def build(coll, orange=(1,.24,0), bois=(.20,.095,.04)):
    mt=get_mat("Tente_Toile",orange); mb=get_mat("Tente_Details",bois); vcol(mb)
    # --- toile : sections y, demi-largeur, faitage z, decalage x, ourlet z
    sec=[(-.74,.73,.93,.00,0),(-.38,.66,.835,.0,.05),(.0,.72,.75,.01,0),(.38,.61,.735,.01,.05),(.76,.63,.755,-.0,0)]
    v=[];f=[]
    for y,w,h,o,z in sec:
        v+=[(-w,y,z),(-w*.50+o*.6,y,h*.42+z*.4),(o,y,h),(w*.50+o*.6,y,h*.42+z*.4),(w,y,z)]
    for s in range(len(sec)-1):
        for i in range(4): a=s*5+i; f.append((a,a+1,a+6,a+5))
    L=(len(sec)-1)*5
    n=len(v); v.append((-.01,.84,.0)); v.append((-.01,.815,.30))       # fond legerement bombe
    f+=[(L,L+1,n+1,n),(L+1,L+2,n+1),(L+2,L+3,n+1),(L+3,L+4,n,n+1)]
    n=len(v); v+=[(-.10,-.80,0),(-.13,-.80,.40)]                         # pan gauche, presque ferme
    f+=[(0,1,n+1,n),(1,2,n+1)]
    n=len(v); v+=[(.80,-1.02,.03),(.50,-.98,.36)]                        # pan droit, rabattu dehors
    f+=[(4,3,n+1,n),(3,2,n+1)]
    bm=bmesh.new(); vs=[bm.verts.new(p) for p in v]
    for q in f: bm.faces.new([vs[i] for i in q])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    # orientation : le pan (section 2, droite) doit regarder vers +X
    bm.faces.ensure_lookup_table()
    if bm.faces[7].normal.x<0: bmesh.ops.reverse_faces(bm,faces=bm.faces)
    me=bpy.data.meshes.new("tmp"); bm.to_mesh(me); bm.free()
    o=bpy.data.objects.new("tmp",me); coll.objects.link(o)
    k=o.modifiers.new("s",'SOLIDIFY'); k.thickness=.03; k.offset=-1; k.use_even_offset=False
    dg=bpy.context.evaluated_depsgraph_get(); dg.update()
    bm=bmesh.new(); bm.from_mesh(bpy.data.meshes.new_from_object(o.evaluated_get(dg)))
    bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    for q in bm.verts:
        if q.co.z<.012: q.co.z=0
    hid=[q for q in bm.faces if all(x.co.z<.001 for x in q.verts)]       # tranche posee au sol
    bmesh.ops.delete(bm,geom=hid,context='FACES')
    for q in bm.faces: q.material_index=0
    def prism(a,b,r,k=4,r2=None,capb=True,capa=False,rot=.4):
        a,b=Vector(a),Vector(b); d=(b-a).normalized(); u=d.cross(Vector((0,1,0)) if abs(d.y)<.9 else Vector((0,0,1))).normalized(); w=d.cross(u); r2=r if r2 is None else r2
        R=[[bm.verts.new(p+q*(math.cos(2*math.pi*i/k+rot)*u+math.sin(2*math.pi*i/k+rot)*w)) for i in range(k)] for p,q in((a,r),(b,r2))]
        fs=[bm.faces.new((R[0][i],R[0][(i+1)%k],R[1][(i+1)%k],R[1][i])) for i in range(k)]
        if capb: fs.append(bm.faces.new(R[1]))
        if capa: fs.append(bm.faces.new(R[0][::-1]))
        for q in fs: q.material_index=1
    # mats croises, de travers
    prism((-.66,-.82,0),(.13,-.775,1.05),.032,r2=.026); prism((.69,-.85,0),(-.10,-.83,1.01),.032,r2=.026)
    prism((-.52,.90,0),(.08,.835,.86),.028,r2=.022); prism((.54,.93,0),(-.13,.875,.88),.028,r2=.022)
    prism((.018,-.875,.905),(.012,-.725,.925),.062,k=5,capa=True)          # ligature
    # poutre faitiere : branche un peu tordue, posee sur la toile
    prism((.0,-.95,.985),(.01,.0,.775),.03,capa=True,capb=False,rot=.785); prism((.01,.0,.775),(-.0,.99,.80),.03,r2=.026,rot=.785)
    prism((.01,-.05,.782),(.01,.05,.775),.05,k=5,capa=True)                # noeud des cordes du milieu
    # cordes + piquets
    def peg(x,y,dx,dy,h=.15): prism((x,y,0),(x+dx,y+dy,h),.022,r2=.03)
    ropes=[((.0,-.80,.93),(-1.0,-1.10,.10)),((.02,-.80,.93),(1.03,-1.13,.10)),((.0,.93,.795),(.04,1.17,.09)),
           ((-.03,.0,.785),(-1.03,.04,.09)),((.05,.0,.785),(1.04,-.03,.09))]
    for a,b in ropes:
        prism(a,b,.011,k=3,capb=False)
        d=(Vector(b)-Vector(a)); d.z=0; d.normalize(); peg(b[0]-d.x*.02,b[1]-d.y*.02,d.x*.045,d.y*.045)
    for q in bm.verts:
        if q.co.z<.02 and q.co.z!=0: q.co.z=0
    cl=bm.loops.layers.color.new("Couleur")
    from mathutils import Color
    def srgb(c): return tuple(Color(c).from_scene_linear_to_srgb())+(1,)
    def mark(f,c):
        f.material_index=1
        for l in f.loops: l[cl]=srgb(c)
    for q in bm.faces:
        for l in q.loops: l[cl]=srgb(bois) if q.material_index else (1,1,1,1)
    bm.verts.index_update(); bm.normal_update(); details(bm,mark)
    me=bpy.data.meshes.new("Tente"); me.materials.append(mt); me.materials.append(mb)
    bmesh.ops.triangulate(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth=False
    t=bpy.data.objects.new("Tente",me); coll.objects.link(t); return t
def stats(t):
    me=t.data; me.calc_loop_triangles(); c=[t.matrix_world@v.co for v in me.vertices]
    tri=[0,0]
    for q in me.loop_triangles: tri[q.material_index]+=1
    can={i for p in me.polygons if p.material_index==0 for i in p.vertices}
    B=lambda s:[(round(min(p[i] for p in s),3),round(max(p[i] for p in s),3)) for i in range(3)]
    return {"tris":len(me.loop_triangles),"toile/bois":tri,"bbox":B(c),"bbox_toile":B([c[i] for i in can])}
def repere(coll):
    def m(n,v,f,c):
        me=bpy.data.meshes.new(n); me.from_pydata(v,[],f); me.materials.append(get_mat(n+"_mat",c)); o=bpy.data.objects.new(n,me); coll.objects.link(o); return o
    m("REP_case_2m50",[(-1.25,-1.25,.002),(1.25,-1.25,.002),(1.25,1.25,.002),(-1.25,1.25,.002)],[(0,1,2,3)],(.06,.14,.065))
    v=[(a*.1,b*.075,h) for h in(0,.7) for a,b in((-1,-1),(1,-1),(1,1),(-1,1))]
    o=m("REP_villageois_0m70",v,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],(.10,.16,.45)); o.location=(-.42,-1.10,0)

if __name__=="__main__":
    def _c(n):
        c=bpy.data.collections.new(n); bpy.context.scene.collection.children.link(c); return c
    print(stats(build(_c("TENTE")))); repere(_c("REPERES"))
