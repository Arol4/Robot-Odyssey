import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CRYSTAL_SITES = [
  [0, 0, 7], [-4.8, 0, -1.5], [3.8, 0, -9.5],
  [8, 0.5, -18.5], [-4.8, 0, -28.5], [1.8, 0, -38],
];
export const EXIT = [0, 0, -48];
export const PATROLS = [[-7, -6], [6.1, -17], [-3.8, -32], [4.3, -42]];

export const SECTOR_CONFIGS = [
  {
    id: 1,
    name: 'Avant-poste',
    crystals: CRYSTAL_SITES,
    patrols: PATROLS,
  },
  {
    id: 2,
    name: 'Gorge gelée',
    crystals: [[-8, 0, 8], [7.3, 0, -2], [-2, 0, -14], [10.1, 0, -27], [-10.3, 0, -39], [2, 0, -43]],
    patrols: [[-10, 2], [9, -8], [-8, -20], [7, -32], [0, -43]],
  },
  {
    id: 3,
    name: 'Coeur du complexe',
    crystals: [[0, 0, 1], [11.8, 0, -11.1], [-12, 0, -20], [8, 0, -31], [-7.1, 0, -42.2], [.7, 0, -43.5]],
    patrols: [[-10, 5], [10, -5], [-5, -17], [9, -25], [-11, -36], [3, -44]],
  },
];

function randomGenerator(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Collapse each static Blender asset by material before instancing its placements.
// The animated robot keeps its original hierarchy and animation targets.
export function makeTemplates(models) {
  const result = {};
  for (const [name, gltf] of Object.entries(models)) {
    if (name === 'hero') continue;
    const parts = new Map();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      const material = mesh.material;
      if (!Array.isArray(material)) {
        for (const attr of Object.keys(geometry.attributes)) {
          if (!['position', 'normal', 'uv', 'color'].includes(attr)) geometry.deleteAttribute(attr);
        }
        const key = material.uuid + Object.keys(geometry.attributes).sort().join(',');
        if (!parts.has(key)) parts.set(key, { material, geometries: [] });
        parts.get(key).geometries.push(geometry);
      }
    });
    result[name] = [];
    for (const { material, geometries } of parts.values()) {
      const merged = mergeGeometries(geometries);
      result[name].push({ geometry: merged, material });
      for (const g of geometries) g.dispose();
    }
  }
  return result;
}

export function movable(templates, name) {
  const root = new THREE.Group();
  for (const { geometry, material } of templates[name]) {
    const part = new THREE.Mesh(geometry, material);
    part.castShadow = true;
    part.receiveShadow = true;
    root.add(part);
  }
  return root;
}

function paintRoute(group, segments) {
  const positions = [];
  const colors = [];
  const warm = new THREE.Color('#cf926f');
  const dark = new THREE.Color('#98674f');
  for (const [from, to, width] of segments) {
    const dx = to[0] - from[0], dz = to[1] - from[1];
    const len = Math.hypot(dx, dz);
    const nx = -dz / len, nz = dx / len;
    for (const off of [-width * .39, width * .39]) {
      for (let d = 0; d < len - .25; d += .83) {
        const end = Math.min(d + .33, len);
        for (const [at, side] of [[d,-.14],[end,-.14],[end,.14],[d,-.14],[end,.14],[d,.14]]) {
          positions.push(from[0]+dx*at/len+nx*(off+side), .085, from[1]+dz*at/len+nz*(off+side));
          const tint = d % 2 > 1 ? warm : dark;
          colors.push(tint.r,tint.g,tint.b);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({vertexColors:true, side:THREE.DoubleSide, transparent:true, opacity:.46, depthWrite:false}));
  group.add(mesh);
}

export function createLevel(templates, menu = false) {
  const group = new THREE.Group();
  const colliders = [];
  const placements = new Map();
  const random = randomGenerator(menu ? 781 : 8213);
  const temp = new THREE.Object3D();
  function place(name, x, y, z, scale = 1, yaw = 0) {
    temp.position.set(x,y,z);
    temp.rotation.set(0,yaw,0);
    if (Array.isArray(scale)) temp.scale.set(...scale);
    else temp.scale.setScalar(scale);
    temp.updateMatrix();
    if (!placements.has(name)) placements.set(name,[]);
    placements.get(name).push(temp.matrix.clone());
  }
  function box(name,x,y,z,dimensions,scale = 1,yaw = 0) {
    place(name,x,y,z,scale,yaw);
    const [w,h,d] = dimensions;
    const [sx,sy,sz] = Array.isArray(scale) ? scale : [scale,scale,scale];
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    colliders.push({x,z,rx:(w*sx*c+d*sz*s)*.5,rz:(d*sz*c+w*sx*s)*.5,top:y+h*sy});
  }
  // The walkable floor consists of the level terrain exported from Blender.
  for (let i=-1; i<=1; i++) for (let j=-4; j<=1; j++) place('terrain',i*59.4,-.035,j*59.4,[2,1,2],0);

  if (menu) {
    // A receding line of escarpments, a working colony on the valley floor,
    // and a close rocky ledge give the cover shot three distinct depth layers.
    const backdrop = [
      [-65,-74,2.0,1.05],[-39,-71,1.9,1.25],[-16,-81,2.1,.77],[6,-77,1.6,.55],
      [24,-73,1.55,.8],[41,-57,1.7,1.05],[63,-63,1.9,1.4],
      [-26,-29,1.25,.78],[-14,-35,.88,.69],[16,-38,.82,.67],[25,-27,1.15,.74],
    ];
    for (const [x,z,s,h] of backdrop) place('mesa',x,-.8,z,[s,h,s], random()*6);
    for (const [x,z,s] of [[-18,-44,.85],[-10,-39,.71],[-8.2,-41,.42],[10,-49,.64],[14,-42,.8],[18,-34,.55],[31,-39,1.04]])
      place('spire',x,-.5,z,[s,s*(.8+random()*.46),s],random()*6);
    for (const [x,z,s] of [[-.8,-25,.42],[3.1,-29,.5],[4.5,-22,.33],[-5.8,-23,.33]])
      place('building',x,0,z,s,random()*.8);
    place('antenna',1.2,0,-23,.62,.25);
    place('antenna',-4.8,0,-27,.48,1.8);
    place('portal',5.95,0,-31,.54,-.16);
    place('tree',-8.3,0,-6,.69,.6);
    place('tree',8.6,0,-5,.72,-.6);
    for (let i=0;i<44;i++) {
      const x=(random()-.5)*59, z= -random()*37-3, s=.16+random()*.62;
      place('rock',x,-s*.23,z,[s*1.2,s*.65,s],random()*6.28);
    }
    // Foundation under the protagonist. Crystal seams and moss-free stones pick
    // out the edges of the foreground without concealing the robot's silhouette.
    place('platform',2,.02,1.9,[1.54,.76,1.34],-.17);
    place('rock',5.2,-.18,3.85,[1.15,.51,1],-.4);
    place('rock',.06,-.1,3.98,[.81,.41,.88],.75);
    place('rock',-.84,-.12,4.66,[1.15,.45,.82],1.2);
    place('crystal',4.93,.35,3.09,.52,.12);
    place('crystal',4.61,.30,3.26,.33,.75);
    place('crystal',.02,.24,3.14,.33,.5);
    paintRoute(group,[[[-13,1],[.7,-22],2.9],[[.7,-22],[8,-38],2.9]]);
  } else {
    for (const side of [-1,1]) {
      for (let i=0;i<9;i++) {
        const z = 25 - i*12 + random()*4;
        const x = side*(28+random()*9);
        const s = 1+random()*.9;
        place('mesa',x,-1,z,[s*.92,s*.68,s],random()*6);
        if (i%2 === 0) place('spire',x-side*(2+random()*6),-.6,z-6,s*.68,random()*6);
      }
      for (let i=0;i<23;i++) {
        const z=23-i*3.9;
        const x=side*(16+random()*4);
        const s=.5+random()*.86;
        box('rock',x,-s*.2,z,[2.9,1.3,2.4],s,random()*6);
        if (i%5===1) box('tree',x-side*.6,.01,z+1.8,[.42,4,.48],.64+random()*.35,random()*6);
      }
    }
    for (let i=-3;i<=3;i++) place('mesa',i*11,-2,-77-random()*10,[1.4,1+random()*.6,1.4],random()*6);
    for (const [x,z,s,yaw] of [[-13,1,.93,.14],[11.5,-3,.72,-.28],[14.7,-28,.86,.2],[-13,-28,.65,-.3],[-11,-45,.78,.16],[10.2,-52,.57,.35]])
      box('building',x,0,z,[5.7,6.7,4.8],s,yaw);
    for (const [x,z] of [[-9,4],[12,-14],[-10,-26],[8.5,-42],[-5.4,-51]])
      box('antenna',x,0,z,[.75,6,.75],.78,.6);
    for (const [x,z,s,a] of [[3.1,1.3,.82,.1],[-2.8,-8,.94,.12],[.4,-17,1.05,-.2],[5.2,-24,.82,.06],[-6.2,-36,1,.16],[4.7,-45,.83,-.1]])
      box('obstacle',x,0,z,[2,1.5,1.6],s,a);
    for (const [x,z,scale] of [[-9,-13,1.1],[8,-6,.72],[-.8,-24,.73],[11,-35,1.1],[-7.5,-40,.82]])
      box('rock',x,-.15,z,[2.8,1.4,2.3],scale,0);
    box('platform',8,0,-18.5,[6,.5,4],1,0);
    place('portal',...EXIT);
    colliders.push({x:-2.6,z:EXIT[2],rx:.5,rz:.85,top:5.8},{x:2.6,z:EXIT[2],rx:.5,rz:.85,top:5.8});
    for(let i=0;i<90;i++) {
      const side=random()>.5?1:-1;
      const x=side*(10+random()*16), z=18-random()*75, s=.06+random()*.22;
      place('rock',x,-s*.14,z,[s*1.5,s*.66,s],random()*6);
    }
    paintRoute(group,[[[0,20],[0,7],2.6],[[0,7],[-2,-4],2.6],[[-2,-4],[2.5,-14],2.6],[[2.5,-14],[3,-22],2.6],[[3,-22],[-2,-32],2.6],[[-2,-32],[0,-48],2.6]]);
  }
  for (const [name, matrices] of placements) {
    for (const { geometry, material } of templates[name]) {
      const mesh = new THREE.InstancedMesh(geometry,material,matrices.length);
      matrices.forEach((m,i)=>mesh.setMatrixAt(i,m));
      mesh.castShadow = !['terrain','mesa','spire'].includes(name);
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
  return {group,colliders};
}
