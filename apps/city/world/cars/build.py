# python3 build.py CarConcept.glb -> concept.bin. The player's car. Source: "Car Concept" by Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH, CC BY 4.0 (made from a public-domain
# model by Unity Fan), https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept . Changed: no logos, no textures, no cabin (the windows are dark), parts coded for our shader.
# Layout: "CAR1", then for body and wheel: u32 vertices, u32 indices, i16 xyz[] (body 1/12000 m.. see S), i8 normal[3], u8 part, u8 rgb[3] + pad, u32 index[]
import sys, struct, json, numpy as np
b = open(sys.argv[1], 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n]); B = b[28 + n:]; A = J['accessors']; V = J['bufferViews']; TY = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
def acc(i):
    a = A[i]; v = V[a['bufferView']]; k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]; t = np.dtype(TY[a['componentType']]); o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride', 0) or t.itemsize * k
    r = np.ndarray((a['count'], k), t, B, o, (st, t.itemsize)).copy(); return r.astype(np.float64) / np.iinfo(t).max if a.get('normalized') else r
def mat(nd):
    if 'matrix' in nd: return np.array(nd['matrix']).reshape(4, 4).T
    x, y, z, w = nd.get('rotation', [0, 0, 0, 1]); s = nd.get('scale', [1, 1, 1]); m = np.eye(4); m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * s; m[:3, 3] = nd.get('translation', [0, 0, 0]); return m
MATTE, PAINT, GLASS, HEAD, TAIL, REV, INDL, INDR, CHROME, RUBBER, RIM = 0, 1, 2, 3, 4, 5, 6, 7, 8, 13, 14
CODE = {'Paint 1': (PAINT, (255, 255, 255)), 'Paint 2': (MATTE, (14, 15, 17)), 'Glass': (GLASS, (10, 15, 18)), 'Headlight': (HEAD, (255, 244, 220)), 'Brakelight': (TAIL, (255, 26, 16)), 'Signallight': (INDL, (255, 154, 32)), 'Mirror': (CHROME, (138, 146, 152)), 'License': (MATTE, (242, 239, 228)), 'Mechanical': (MATTE, (18, 19, 21)), 'Rim1': (RIM, (150, 154, 160)), 'Rim2': (MATTE, (20, 21, 23)), 'Brake': (MATTE, (150, 20, 14)), 'Disc': (CHROME, (120, 124, 128)), 'Tireside': (RUBBER, (12, 12, 13)), 'Tiretread': (RUBBER, (12, 12, 13))}
parts = {'body': [], 'wheel': []}; hubs = {}
def walk(i, M, wheel=None):
    nd = J['nodes'][i]; name = nd.get('name', ''); M = M @ mat(nd)
    if name in ('WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'): hubs[name] = M[:3, 3].copy(); wheel = (name, np.linalg.inv(M))
    if (name.startswith('Interior') and 'InteriorPillar' not in name) or 'Wiper' in name or name == 'Engine': pass
    elif 'mesh' in nd and (not wheel or wheel[0] == 'WheelRearL' and 'BrakePad' not in name):
        for p in J['meshes'][nd['mesh']]['primitives']:
            m = J['materials'][p['material']].get('name', ''); c = next((v for k, v in CODE.items() if m.startswith(k)), (MATTE, (14, 15, 17))); W = np.linalg.inv(hubM(M, wheel)) @ M if wheel else M
            P = acc(p['attributes']['POSITION']); N = acc(p['attributes']['NORMAL']); P = (W[:3, :3] @ P.T).T + W[:3, 3]; N = (np.linalg.inv(W[:3, :3]).T @ N.T).T; I = acc(p['indices'])[:, 0].reshape(-1, 3); 
            if np.linalg.det(W[:3, :3]) < 0: I = I[:, ::-1]
            parts['wheel' if wheel else 'body'].append((P, N, I, c))
    for c in nd.get('children', []): walk(c, M, wheel)
def hubM(M, wheel): h = np.eye(4); h[:3, 3] = hubs[wheel[0]]; return h
for r in J['scenes'][0]['nodes']: walk(r, np.eye(4))
print('hubs', {k: v.round(3).tolist() for k, v in hubs.items()}); allP = np.vstack([p[0] for p in parts['body']]); print('body box', allP.min(0).round(3), allP.max(0).round(3)); wp = np.vstack([p[0] for p in parts['wheel']]); print('wheel box', wp.min(0).round(3), wp.max(0).round(3))
def pack(L, S, up, off=(0, 0, 0)):
    off = np.array(off)
    out = []; P = []; N = []; C = []; I = []; n = 0
    for p, q, i, (code, rgb) in L:
        if up == 'y': p2 = p * [-1, 1, -1] - off; q2 = q * [-1, 1, -1]
        else: p2 = np.stack([-p[:, 0], p[:, 2], p[:, 1]], 1); q2 = np.stack([-q[:, 0], q[:, 2], q[:, 1]], 1)
        code = np.full(len(p), code); code[(code == INDL) & (p2[:, 0] > 0)] = INDR; P.append(p2); N.append(q2); C.append(np.column_stack([code, np.tile(rgb, (len(p), 1))])); I.append(i + n); n += len(p)
    P = np.vstack(P); N = np.vstack(N); N /= np.maximum(1e-9, np.linalg.norm(N, axis=1))[:, None]; C = np.vstack(C); I = np.vstack(I); key = np.column_stack([(P * S).round(), (N * 127).round(), C]).astype(np.int32); u, inv = np.unique(key, axis=0, return_inverse=True); I = inv.ravel()[I]; I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]
    # in the order of use: the file packs better and the card draws faster
    f = np.full(len(u), -1); order = []; 
    for v in I.ravel():
        if f[v] < 0: f[v] = len(order); order.append(v)
    u = u[order]; I = f[I]; print(len(u), 'vertices', len(I), 'triangles'); return struct.pack('<II', len(u), I.size) + u[:, :3].astype('<i2').tobytes() + u[:, 3:6].astype(np.int8).tobytes() + u[:, 6:10].astype(np.uint8).tobytes() + b'\0' * (-(len(u) * 13) % 4) + I.astype('<u4').tobytes()
zc = -(allP[:, 2].max() + allP[:, 2].min()) / 2; up = 'y'; R = np.abs(wp[:, 1]).max(); T = np.abs(wp[:, 0]).max() * 2; parts['wheel'] = [(p / [T, R, R], n * [T, R, R], i, c) for p, n, i, c in parts['wheel']]
H = [[-hubs[k][0], hubs[k][1], -hubs[k][2] - zc] for k in ('WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR')]; size = [np.ptp(allP[:, 0]), np.ptp(allP[:, 2]), R, T]
open(sys.argv[2], 'wb').write(b'CAR1' + struct.pack('<16f', *size, *[v for h in H for v in h]) + pack(parts['body'], 10000, up, (0, 0, zc)) + pack(parts['wheel'], 30000, up)); print('size', size, 'wheels', H)
