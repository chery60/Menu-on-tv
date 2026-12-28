import * as THREE from 'three';
import { CASE, COFFEE_JAR, FAN, TILES } from './layout';

/** Turns of the fan a second: slow, as on a cool evening. */
const FAN_TURNS = 0.9;
const BLADES = 3;
/** The angle a blade sweeps while a film camera's shutter is open. */
const SHUTTER = FAN_TURNS * Math.PI * 2 * (1 / 30);

/** A repeatable spread of numbers from 0 to 1, so every visit shows the same café. */
function spread(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const EDGE = 0.004;

const TILE = { width: 0.028, height: 0.12, gap: 0.003, depth: 0.006, edge: 0.0035 } as const;

/** One glazed tile: a flat face with rolled edges, its normals leaning out a little so the glaze looks poured. */
function tileGeometry(): THREE.BufferGeometry {
  const [w, h] = [TILE.width / 2, TILE.height / 2];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  const outer = corners.map(([x, y]) => ({ at: [x * w, y * h, 0], n: [x, y, 0.5] }));
  const inner = corners.map(([x, y]) => ({ at: [x * (w - TILE.edge), y * (h - TILE.edge), TILE.depth], n: [x * 0.09, y * 0.05, 1] }));
  const points = [...outer, ...inner];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((point) => point.at), 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap((point) => new THREE.Vector3(...(point.n as [number, number, number])).normalize().toArray()), 3));
  geometry.setIndex([4, 5, 6, 4, 6, 7, ...[0, 1, 2, 3].flatMap((i) => [i, (i + 1) % 4, 4 + ((i + 1) % 4), i, 4 + ((i + 1) % 4), 4 + i])]);
  return geometry;
}

/** The tiled band behind the counter, laid by hand: each tile its own shade of cream, none of them quite flat. */
export function createTiles(material: THREE.Material): THREE.InstancedMesh {
  const pitch = { x: TILE.width + TILE.gap, y: TILE.height + TILE.gap };
  const columns = Math.floor((TILES.halfWidth * 2) / pitch.x);
  const rows = Math.floor((TILES.height - TILES.from) / pitch.y);
  const mesh = new THREE.InstancedMesh(tileGeometry(), material, columns * rows);
  const next = spread(7);
  const place = new THREE.Object3D();
  const shade = new THREE.Color();
  for (let i = 0; i < columns * rows; i += 1) {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    place.position.set((column - (columns - 1) / 2) * pitch.x, TILES.from + (row + 0.5) * pitch.y, TILES.z + 0.001 + next() * 0.0012);
    place.rotation.set((next() - 0.5) * 0.035, (next() - 0.5) * 0.05, (next() - 0.5) * 0.008);
    place.updateMatrix();
    mesh.setMatrixAt(i, place.matrix);
    mesh.setColorAt(i, shade.setHSL(0.105 + next() * 0.02, 0.3 + next() * 0.14, 0.6 + next() * 0.13));
  }
  mesh.receiveShadow = true;
  return mesh;
}

/** Roasted beans filling the middle jar. */
export function createBeans(): THREE.InstancedMesh {
  const bean = new THREE.SphereGeometry(1, 7, 5).scale(0.0062, 0.0036, 0.0044);
  const count = 1000;
  const mesh = new THREE.InstancedMesh(bean, new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0 }), count);
  const next = spread(23);
  const place = new THREE.Object3D();
  const shade = new THREE.Color();
  for (let i = 0; i < count; i += 1) {
    const onTop = i % 4 === 0;
    const angle = next() * Math.PI * 2;
    const reach = COFFEE_JAR.radius * (onTop ? Math.sqrt(next()) : 0.8 + next() * 0.2);
    place.position.set(COFFEE_JAR.x + Math.cos(angle) * reach, COFFEE_JAR.y + COFFEE_JAR.height * (onTop ? 1 + next() * 0.05 : next()), COFFEE_JAR.z + Math.sin(angle) * reach);
    place.rotation.set(next() * 6, next() * 6, next() * 6);
    place.updateMatrix();
    mesh.setMatrixAt(i, place.matrix);
    mesh.setColorAt(i, shade.setHSL(0.055, 0.55, 0.05 + next() * 0.06));
  }
  return mesh;
}

/** The polished edges of the display case's glass, where the light collects: without them clear panes read as nothing. */
export function createCaseEdges(): THREE.InstancedMesh {
  const { left, right, front, back, floor, lid } = CASE;
  const middle = { x: (left + right) / 2, y: (floor + lid) / 2, z: (front + back) / 2 };
  const upright = { x: 1, y: (lid - floor) / EDGE, z: 1 };
  const across = { x: (right - left) / EDGE, y: 1, z: 1 };
  const deep = { x: 1, y: 1, z: (front - back) / EDGE };
  const bars = [
    ...[left, right].flatMap((x) => [front, back].map((z) => ({ at: [x, middle.y, z], size: upright }))),
    ...[front, back].map((z) => ({ at: [middle.x, lid, z], size: across })),
    ...[left, right].map((x) => ({ at: [x, lid, middle.z], size: deep })),
  ];
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(EDGE, EDGE, EDGE), new THREE.MeshStandardMaterial({ color: '#1d3a2c', roughness: 0.12, metalness: 0.2 }), bars.length);
  const place = new THREE.Object3D();
  bars.forEach(({ at, size }, i) => {
    place.position.set(at[0], at[1], at[2]);
    place.scale.set(size.x, size.y, size.z);
    place.updateMatrix();
    mesh.setMatrixAt(i, place.matrix);
  });
  return mesh;
}

export interface Fan {
  readonly root: THREE.Group;
  turn(seconds: number): void;
}

function bladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.1, -0.028);
  shape.lineTo(FAN.blade - 0.03, -0.062);
  shape.quadraticCurveTo(FAN.blade, -0.06, FAN.blade, -0.03);
  shape.lineTo(FAN.blade, 0.034);
  shape.quadraticCurveTo(FAN.blade, 0.05, FAN.blade - 0.03, 0.05);
  shape.lineTo(0.1, 0.028);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false }).rotateX(-Math.PI / 2 + 0.2);
}

/**
 * A ceiling fan, modelled from curves. Its motion blur is drawn, not filtered: each blade is `ghosts` thin copies
 * spread over the angle it sweeps in one exposure. A solid, unseen set of blades casts the shadow.
 */
export function createFan(ghosts: number): Fan {
  const root = new THREE.Group();
  root.position.set(FAN.x, FAN.y, FAN.z);
  const metal = new THREE.MeshStandardMaterial({ color: '#3b2a1c', roughness: 0.36, metalness: 0.85 });
  const profile = [[0, -0.055], [0.05, -0.05], [0.088, -0.02], [0.095, 0.012], [0.08, 0.045], [0.04, 0.07], [0.016, 0.085], [0.011, 0.1]].map(([x, y]) => new THREE.Vector2(x, y));
  root.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 40), metal));
  const rod = FAN.ceiling - FAN.y - 0.08;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rod, 12), metal);
  stem.position.y = 0.08 + rod / 2;
  root.add(stem);

  const spinning = new THREE.Group();
  const blade = bladeGeometry();
  const place = new THREE.Object3D();
  const lay = (mesh: THREE.InstancedMesh, copies: number): void => {
    for (let i = 0; i < BLADES * copies; i += 1) {
      place.rotation.y = (Math.floor(i / copies) / BLADES) * Math.PI * 2 + (copies > 1 ? ((i % copies) / (copies - 1) - 0.5) * SHUTTER : 0);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    }
  };
  const seen = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ color: '#5a3b22', roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide, transparent: ghosts > 1, opacity: ghosts > 1 ? 1 - 0.06 ** (1 / ghosts) : 1, depthWrite: ghosts === 1 }), BLADES * ghosts);
  lay(seen, ghosts);
  const shadow = new THREE.InstancedMesh(blade, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }), BLADES);
  lay(shadow, 1);
  shadow.castShadow = true;
  for (const mesh of [seen, shadow]) mesh.frustumCulled = false;
  spinning.add(seen, shadow);
  root.add(spinning);
  return {
    root,
    turn(seconds) {
      spinning.rotation.y = -seconds * FAN_TURNS * Math.PI * 2;
    },
  };
}
