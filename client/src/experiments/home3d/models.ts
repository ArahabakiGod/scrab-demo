import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  homeLabData as DATA,
  type LabItem,
  type LabMode,
} from "@scrab/shared/data";

const PALETTE = {
  wood: 0xb57947,
  end: 0xe1b47d,
  dark: 0x68462e,
  rope: 0xe7c792,
  blue: 0x257db0,
  blueLight: 0x68bbcf,
  cream: 0xffecd1,
  gold: 0xcc8c47,
};
const EDGE = 0.32;

export function material(
  color: T.ColorRepresentation,
  roughness = 0.86,
): T.MeshStandardMaterial {
  return new T.MeshStandardMaterial({ color, roughness, metalness: 0 });
}
function mesh(g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0): T.Mesh {
  const obj = new T.Mesh(g, m);
  obj.position.set(x, y, z);
  obj.castShadow = true;
  obj.receiveShadow = true;
  return obj;
}
export function box(
  w: number,
  h: number,
  d: number,
  m: T.Material,
  x = 0,
  y = 0,
  z = 0,
  edge = EDGE,
): T.Mesh {
  return mesh(
    new RoundedBoxGeometry(w, h, d, 2, Math.min(edge, w / 3, h / 3, d / 3)),
    m,
    x,
    y,
    z,
  );
}
function rod(
  a: T.Vector3,
  b: T.Vector3,
  radius: number,
  m: T.Material,
): T.Mesh {
  const obj = mesh(
    new T.CylinderGeometry(radius, radius, a.distanceTo(b), 10),
    m,
  );
  obj.position.copy(a).add(b).multiplyScalar(0.5);
  obj.quaternion.setFromUnitVectors(
    new T.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  return obj;
}
function cord(points: number[][], radius: number, m: T.Material): T.Mesh {
  const curve = new T.CatmullRomCurve3(
    points.map((p) => new T.Vector3(p[0], p[1], p[2])),
  );
  return mesh(new T.TubeGeometry(curve, 32, radius, 5, false), m);
}
function ring(
  radius: number,
  tube: number,
  m: T.Material,
  x: number,
  y: number,
  z: number,
): T.Mesh {
  const obj = mesh(new T.TorusGeometry(radius, tube, 6, 24), m, x, y, z);
  obj.rotation.x = Math.PI / 2;
  return obj;
}

function table(): T.Group {
  const group = new T.Group(),
    wood = material(PALETTE.wood),
    top = material(PALETTE.end),
    dark = material(PALETTE.dark),
    rope = material(PALETTE.rope);
  const def = DATA.items.table,
    size = def.top!;
  for (let i = 0; i < 5; i++) {
    const z = ((i - 2) * size.depth) / 5;
    const board = box(
      size.width,
      2.4,
      size.depth / 5 - 0.13,
      top,
      0,
      size.height - 1.2,
      z,
      0.55,
    );
    group.add(board);
    for (let j = 0; j < 2; j++)
      group.add(
        cord(
          [
            [-14, 18.03, z - 0.9 + j * 1.6],
            [-7, 18.05, z - 0.7 + j * 1.6],
            [1, 18.04, z - 1 + j * 1.6],
            [11, 18.04, z - 0.85 + j * 1.6],
          ],
          0.045,
          wood,
        ),
      );
  }
  for (const body of def.bodies.stand!.slice(1)) {
    const [x, y, z] = body.center;
    group.add(
      mesh(new T.CylinderGeometry(1.65, 1.7, body.size[1], 9), wood, x, y, z),
    );
    group.add(
      mesh(new T.CylinderGeometry(1.65, 1.65, 0.12, 12), top, x, 0.08, z),
    );
    for (let i = 0; i < 3; i++)
      group.add(ring(1.72, 0.13, rope, x, 13 + i * 0.35, z));
    group.add(mesh(new T.SphereGeometry(0.32, 8, 6), dark, x, 18.1, z));
  }
  return group;
}
function bottle(): T.Group {
  const group = new T.Group(),
    blue = material(0x2564a2, 0.24),
    neck = material(0x194775, 0.3),
    shine = material(0x9cdbdb, 0.2);
  const profile = [
    [0, 0],
    [1.45, 0],
    [1.9, 0.45],
    [1.9, 5.8],
    [1.7, 6.5],
    [0.85, 7.4],
    [0.72, 9.1],
    [0.95, 9.25],
    [0.95, 9.8],
    [0.65, 10],
    [0.55, 9.8],
    [0.55, 9.4],
  ];
  group.add(
    mesh(
      new T.LatheGeometry(
        profile.map(([r, y]) => new T.Vector2(r!, y!)),
        24,
      ),
      blue,
    ),
  );
  group.add(ring(0.78, 0.15, neck, 0, 9.55, 0));
  group.add(
    cord(
      [
        [-0.9, 0.9, 1.65],
        [-1.13, 2.6, 1.57],
        [-1.05, 5.3, 1.6],
      ],
      0.17,
      shine,
    ),
  );
  group.add(
    cord(
      [
        [-0.45, 7.6, 0.6],
        [-0.45, 8.8, 0.6],
      ],
      0.085,
      shine,
    ),
  );
  return group;
}
function bucket(): T.Group {
  const group = new T.Group(),
    blue = material(PALETTE.blueLight, 0.55),
    dark = material(0x226d88),
    rope = material(0xe5b44e);
  const profile = [
    [0, 0],
    [3.3, 0],
    [4.5, 9.3],
    [4.45, 10],
    [3.95, 10],
    [3.95, 9.25],
    [2.9, 0.65],
    [0, 0.65],
  ];
  const shell = mesh(
    new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r!, y!)),
      28,
    ),
    blue,
  );
  group.add(shell);
  group.add(ring(4.23, 0.27, blue, 0, 9.65, 0));
  group.add(ring(3.38, 0.16, dark, 0, 0.5, 0));
  group.add(
    cord(
      [
        [-4.05, 7, 0],
        [-4.3, 3.5, 2.6],
        [0, 1.3, 4.1],
        [4.3, 3.5, 2.6],
        [4.05, 7, 0],
      ],
      0.22,
      rope,
    ),
  );
  for (const x of [-4.08, 4.08])
    group.add(mesh(new T.SphereGeometry(0.4, 10, 8), rope, x, 7, 0));
  return group;
}
function rug(): T.Group {
  const group = new T.Group(),
    cream = material(PALETTE.cream),
    blue = material(0x57979e),
    rope = material(PALETTE.rope);
  const [w, d] = DATA.items.rug.support.lay!;
  group.add(box(w, 0.18, d, cream, 0, 0.11, 0, 0.07));
  for (let i = 0; i < 5; i++)
    group.add(box(3.2, 0.055, d - 1.3, blue, -12 + i * 6, 0.23, 0, 0.02));
  for (const z of [-d / 2, d / 2]) {
    group.add(box(w, 0.13, 0.35, rope, 0, 0.26, z, 0.04));
    for (let i = 0; i < 24; i++)
      group.add(
        cord(
          [
            [-w / 2 + 0.8 + i * 1.3, 0.17, z],
            [-w / 2 + 0.5 + i * 1.3, 0.15, z + Math.sign(z) * 0.65],
          ],
          0.075,
          cream,
        ),
      );
  }
  return group;
}
function chair(): T.Group {
  const group = new T.Group(),
    wood = material(PALETTE.end),
    blue = material(PALETTE.blue),
    cream = material(PALETTE.cream),
    cap = material(PALETTE.dark);
  for (const x of [-5.4, 5.4]) {
    group.add(
      rod(new T.Vector3(x, 0.7, 7), new T.Vector3(x, 13.6, -7), 0.6, wood),
    );
    group.add(
      rod(new T.Vector3(x, 0.7, -6), new T.Vector3(x, 6, 6), 0.6, wood),
    );
    group.add(mesh(new T.SphereGeometry(0.75, 10, 8), cap, x, 6, 0));
  }
  group.add(
    rod(new T.Vector3(-5.4, 13.6, -7), new T.Vector3(5.4, 13.6, -7), 0.6, wood),
  );
  group.add(
    rod(new T.Vector3(-5.4, 4.9, 5), new T.Vector3(5.4, 4.9, 5), 0.6, wood),
  );
  const a = new T.Vector3(0, 13.2, -6.6),
    b = new T.Vector3(0, 4.9, 5),
    center = a.clone().add(b).multiplyScalar(0.5);
  for (let i = 0; i < 6; i++) {
    const stripe = box(
      1.6,
      0.2,
      a.distanceTo(b),
      i % 2 ? cream : blue,
      (i - 2.5) * 1.6,
      center.y,
      center.z,
      0.08,
    );
    stripe.rotation.x = Math.atan2(a.y - b.y, b.z - a.z);
    group.add(stripe);
  }
  return group;
}
function picture(): T.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 224;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#e8b687";
  c.fillRect(0, 0, 256, 224);
  c.fillStyle = "#f9e3a3";
  c.beginPath();
  c.arc(158, 76, 34, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#629c9c";
  c.fillRect(0, 117, 256, 107);
  c.fillStyle = "#d4e3be";
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.moveTo(0, 132 + i * 23);
    c.bezierCurveTo(65, 120 + i * 23, 160, 149 + i * 23, 256, 131 + i * 23);
    c.lineWidth = 3;
    c.strokeStyle = "#d4e3be";
    c.stroke();
  }
  c.fillStyle = "#e8cba0";
  c.beginPath();
  c.moveTo(0, 181);
  c.quadraticCurveTo(120, 145, 256, 210);
  c.lineTo(256, 224);
  c.lineTo(0, 224);
  c.fill();
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
function frame(): T.Group {
  const group = new T.Group(),
    gold = material(PALETTE.gold, 0.6),
    edge = material(PALETTE.end),
    back = material(PALETTE.dark);
  group.add(box(12.4, 10.5, 0.55, back, 0, 5.5, -0.5));
  for (const x of [-6, 6]) group.add(box(1, 11, 1.4, gold, x, 5.5, 0, 0.3));
  for (const y of [0.5, 10.5]) group.add(box(13, 1, 1.4, gold, 0, y, 0, 0.3));
  for (const x of [-5.4, 5.4])
    group.add(box(0.16, 9.2, 0.2, edge, x, 5.5, 0.8, 0.04));
  const art = new T.MeshBasicMaterial({ map: picture() });
  group.add(mesh(new T.PlaneGeometry(10.7, 8.9), art, 0, 5.5, 0.36));
  return group;
}

export function makeItem(id: LabItem, mode: LabMode): T.Group {
  const group = { table, chair, bottle, bucket, rug, frame }[id]();
  if (mode === "lay" && (id === "bottle" || id === "bucket")) {
    const holder = new T.Group();
    holder.add(group);
    group.rotation.z = -Math.PI / 2;
    const bounds = new T.Box3().setFromObject(group),
      center = bounds.getCenter(new T.Vector3());
    group.position.set(-center.x, -bounds.min.y, -center.z);
    return batchModel(holder);
  }
  if (mode === "hang") group.position.y = -5.5;
  const holder = new T.Group();
  holder.add(group);
  return batchModel(holder);
}

export function makeRoom(): T.Group {
  const group = new T.Group(),
    r = DATA.room;
  const floor = material(0xd6b185),
    wall = material(0xe6c69b),
    edge = material(0xbb9067),
    wood = material(PALETTE.wood),
    root = material(0x9d704f);
  group.add(box(r.width + 4, 3, r.depth + 4, floor, 0, -1.6, 0, 1.2));
  group.add(
    box(
      r.width + 4,
      r.height,
      2.5,
      wall,
      0,
      r.height / 2,
      -r.depth / 2 - 1.3,
      0.8,
    ),
  );
  group.add(
    box(2.4, 25, 19, wall, -r.width / 2 - 1.1, 12.5, -r.depth / 2 + 8, 1),
  );
  group.add(
    box(r.width + 5, 2.2, 3.5, edge, 0, r.height, -r.depth / 2 - 1, 0.8),
  );
  for (const x of [-34, 34]) {
    group.add(
      cord(
        [
          [x, 0, -29.8],
          [x - 1, 11, -30],
          [x + 1, 24, -30],
          [x - 3, 42, -30],
        ],
        1.15,
        root,
      ),
    );
    group.add(
      cord(
        [
          [x, 20, -30],
          [x - 5, 29, -30],
          [x - 10, 35, -30],
        ],
        0.6,
        wood,
      ),
    );
  }
  const s = DATA.shelf;
  group.add(box(s.width, 2.2, s.depth, wood, s.x, s.y - 1.1, s.z, 0.65));
  for (const x of [s.x - 9, s.x + 9])
    group.add(
      rod(
        new T.Vector3(x, s.y - 8, -30),
        new T.Vector3(x, s.y - 1, -24.5),
        0.65,
        root,
      ),
    );
  const pebble = material(0xbe9b77);
  for (let i = 0; i < 24; i++) {
    const x = Math.sin(i * 7.3) * 34,
      z = Math.cos(i * 3.7) * 27;
    const stone = mesh(
      new T.SphereGeometry(0.16 + (i % 3) * 0.07, 6, 4),
      pebble,
      x,
      0.03,
      z,
    );
    stone.scale.y = 0.25;
    group.add(stone);
  }
  return batchModel(group);
}

function batchModel(group: T.Group): T.Group {
  group.updateMatrixWorld(true);
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  const original = new Set<T.BufferGeometry>();
  group.traverse((node) => {
    if (!(node instanceof T.Mesh) || Array.isArray(node.material)) return;
    const geometry = node.geometry.index
      ? node.geometry.toNonIndexed()
      : node.geometry.clone();
    geometry.applyMatrix4(node.matrixWorld);
    const batch = batches.get(node.material) ?? [];
    batch.push(geometry);
    batches.set(node.material, batch);
    original.add(node.geometry);
  });
  const result = new T.Group();
  for (const [mat, parts] of batches) {
    const geometry = mergeGeometries(parts);
    if (!geometry) throw new Error("Home model geometry could not be merged");
    result.add(mesh(geometry, mat));
    parts.forEach((p) => p.dispose());
  }
  original.forEach((g) => g.dispose());
  return result;
}

export function disposeObject(object: T.Object3D): void {
  const geometries = new Set<T.BufferGeometry>(),
    materials = new Set<T.Material>(),
    textures = new Set<T.Texture>();
  object.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    geometries.add(node.geometry);
    for (const m of Array.isArray(node.material)
      ? node.material
      : [node.material]) {
      materials.add(m);
      for (const value of Object.values(m))
        if (value instanceof T.Texture && !value.userData.homeSkin) textures.add(value);
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}
