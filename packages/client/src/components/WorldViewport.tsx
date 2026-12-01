import { useEffect, useRef, type ReactElement } from "react";
import * as THREE from "three";
import {
  CHUNKS_PER_AXIS,
  PLANET_FACES,
  PLANET_FACE_SIZE,
  PLANET_RADIUS_METERS,
  VOXEL_SIZE_METERS,
  faceCoordToSpherePoint,
  faceCoordToUnitDir,
  generateMarsTerrain,
  getBiomeAt,
  getCellTangentFrame,
  getHeightAt,
  isPlanetFootprintInBounds,
  planetChunkKey,
  unitDirToFaceCoord,
  unitDirToLatLon,
  unitDirToPlanetCell,
  type BuildingSnapshot,
  type MarsTerrain,
  type PlanetFace,
  type PlayerColor,
  type PowerCableSegment,
  type ResourceId,
} from "@marscolony/shared";
import { BUILDINGS_BY_ID, RESOURCES_BY_ID } from "../gameData.js";
import { useColonyStore } from "../store.js";
import { createVoxelMicroTexture, getHighResBuildingGeos } from "../voxel/highResBuildings.js";
import type {
  MeshPlanetChunkRequest,
  MeshPlanetChunkResponse,
} from "../voxel/mesher.worker.js";
import {
  animateColonistRig,
  animateRobotRig,
  createColonistRig,
  createRobotRig,
  updateColonistRoleColor,
  type ArticulatedColonistRig,
  type DetailedRobotRig,
} from "../voxel/unitModels.js";

const PLAYER_HEX: Record<PlayerColor, number> = {
  red: 0xe05d5d,
  blue: 0x4da3ff,
  green: 0x4ade80,
  yellow: 0xfacc15,
};

interface BuildingVisual {
  group: THREE.Group;
  solidMesh: THREE.Mesh;
  sig: string;
}

interface RobotInstance {
  rig: DetailedRobotRig;
  defId: string;
  curDir: THREE.Vector3;
  targetDir: THREE.Vector3;
  curElev: number;
  targetElev: number;
  heading: number;
}

interface ColonistInstance {
  rig: ArticulatedColonistRig;
  curDir: THREE.Vector3;
  targetDir: THREE.Vector3;
  curElev: number;
  targetElev: number;
  heading: number;
  lastRole: string;
}

/**
 * Builds a right-handed quaternion aligning local +Y with surface `normal`,
 * local +X with `tangentU`, and local +Z with `-tangentV` (det = +1),
 * then rotates by `headingRad` around local +Y.
 */
function buildSurfaceBasis(
  face: PlanetFace,
  fx: number,
  fy: number,
  elevMeters: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion,
  headingRad = 0,
): void {
  const frame = getCellTangentFrame(face, fx, fy, elevMeters);
  outPos.set(frame.position.x, frame.position.y, frame.position.z);
  const xAxis = new THREE.Vector3(frame.tangentU.x, frame.tangentU.y, frame.tangentU.z);
  const yAxis = new THREE.Vector3(frame.normal.x, frame.normal.y, frame.normal.z);
  const zAxis = new THREE.Vector3(-frame.tangentV.x, -frame.tangentV.y, -frame.tangentV.z);
  const mat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  outQuat.setFromRotationMatrix(mat);
  if (headingRad !== 0) {
    const rotY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingRad);
    outQuat.multiply(rotY);
  }
}

/**
 * Generates a lightweight procedural Mars sky/horizon PMREM environment map
 * so metallic rovers, gold visors, solar cells, and aluminum hull struts have crisp reflections.
 */
function buildMarsEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 zenith = vec3(0.18, 0.24, 0.38);
        vec3 horizon = vec3(0.88, 0.56, 0.36);
        vec3 ground = vec3(0.32, 0.16, 0.10);
        vec3 col = h >= 0.0
          ? mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.65))
          : mix(horizon * 0.7, ground, pow(clamp(-h, 0.0, 1.0), 0.5));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Bright sun disc reflection highlight
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff2dc }),
  );
  sunDisc.position.set(12, 10, 10);
  envScene.add(sunDisc);

  const rt = pmrem.fromScene(envScene, 0.04);
  domeGeo.dispose();
  domeMat.dispose();
  sunDisc.geometry.dispose();
  (sunDisc.material as THREE.Material).dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Interactive WebGL2 Spherical Mars Planet Viewport:
 * - Full 3D cubed-sphere planet Mars (6 faces x 48x48 = 13,824 buildable cells, 216 terrain chunks).
 * - ACESFilmicToneMapping + PMREM Mars sky reflections + Fresnel atmosphere halo + starfield & Phobos.
 * - High-res 0.25m micro-voxel buildings with glowing emissive windows/LEDs.
 * - 1-micro-voxel 3D ground cables hugging the curved Martian terrain.
 * - Articulated animated EVA astronauts & 6-wheel NASA-style Mars rovers.
 * - Seamless ground-to-orbit spherical camera (no gimbal lock across poles).
 */
export function WorldViewport(): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#050810");

    const camera = new THREE.PerspectiveCamera(
      46,
      el.clientWidth / Math.max(1, el.clientHeight),
      0.4,
      1400,
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    el.appendChild(renderer.domElement);

    const envTex = buildMarsEnvironmentMap(renderer);
    scene.environment = envTex;

    // Thumbnail capture for save slots
    useColonyStore.getState().setCaptureThumbnail(() => {
      try {
        renderer.render(scene, camera);
        const thumb = document.createElement("canvas");
        thumb.width = 240;
        thumb.height = 135;
        const ctx = thumb.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(renderer.domElement, 0, 0, thumb.width, thumb.height);
        return thumb.toDataURL("image/jpeg", 0.58);
      } catch {
        return null;
      }
    });

    // Lighting: warm Mars sun + cool space/atmosphere bounce
    const hemi = new THREE.HemisphereLight("#ffd8b5", "#1c283d", 0.58);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight("#ffe4c4", 2.15);
    sun.position.set(120, 95, 220);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -85;
    sun.shadow.camera.right = 85;
    sun.shadow.camera.top = 85;
    sun.shadow.camera.bottom = -85;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 420;
    sun.shadow.bias = -0.00045;
    scene.add(sun);
    scene.add(sun.target);

    // Subtle cool rim light on nightside so dark silhouettes remain readable in orbit
    const rimLight = new THREE.DirectionalLight("#5c7fa8", 0.35);
    rimLight.position.set(-140, -60, -180);
    scene.add(rimLight);

    // 1. Deep space starfield (2,400 stars)
    const starCount = 2400;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    let starSeed = 42069;
    const randStar = () => {
      starSeed = (Math.imul(starSeed, 1664525) + 1013904223) >>> 0;
      return starSeed / 4294967296;
    };
    for (let i = 0; i < starCount; i++) {
      const z = randStar() * 2 - 1;
      const th = randStar() * Math.PI * 2;
      const r2 = Math.sqrt(Math.max(0, 1 - z * z));
      const dist = 680 + randStar() * 260;
      starPos[i * 3] = r2 * Math.cos(th) * dist;
      starPos[i * 3 + 1] = z * dist;
      starPos[i * 3 + 2] = r2 * Math.sin(th) * dist;
      const tint = randStar();
      const bright = 0.45 + randStar() * 0.55;
      starCol[i * 3] = bright * (tint > 0.7 ? 1.0 : tint < 0.25 ? 0.78 : 0.94);
      starCol[i * 3 + 1] = bright * (tint > 0.7 ? 0.9 : 0.93);
      starCol[i * 3 + 2] = bright * (tint < 0.25 ? 1.0 : tint > 0.7 ? 0.72 : 0.98);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 2.1,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      sizeAttenuation: true,
      depthWrite: false,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // 2. Orbiting Phobos Moon
    const phobosGeo = new THREE.DodecahedronGeometry(6.8, 1);
    const pPosAttr = phobosGeo.attributes.position!;
    for (let i = 0; i < pPosAttr.count; i++) {
      const px = pPosAttr.getX(i);
      const py = pPosAttr.getY(i);
      const pz = pPosAttr.getZ(i);
      const bump = 1 + Math.sin(px * 0.7) * 0.14 + Math.cos(py * 0.9 + pz * 0.6) * 0.12;
      pPosAttr.setXYZ(i, px * bump, py * bump * 0.84, pz * bump * 1.15);
    }
    phobosGeo.computeVertexNormals();
    const phobosMesh = new THREE.Mesh(
      phobosGeo,
      new THREE.MeshStandardMaterial({ color: 0x7c7068, roughness: 0.94, metalness: 0.05 }),
    );
    scene.add(phobosMesh);

    // 3. Solid bedrock inner Mars core (prevents seeing stars through gaps during initial chunk stream)
    const coreMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PLANET_RADIUS_METERS + 0.6, 48, 32),
      new THREE.MeshStandardMaterial({ color: 0x6b3a24, roughness: 0.95, metalness: 0.02 }),
    );
    scene.add(coreMesh);

    // 4. Mars Atmospheric Fresnel Rim Halo
    const atmoUniforms = {
      uSunDir: { value: new THREE.Vector3(0.4, 0.35, 0.85).normalize() },
    };
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: atmoUniforms,
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float rim = pow(clamp(1.0 + dot(viewDir, vNormalWorld), 0.0, 1.0), 3.4);
          float sunSide = clamp(dot(vNormalWorld, uSunDir) * 0.7 + 0.45, 0.1, 1.0);
          vec3 dayGlow = vec3(0.95, 0.48, 0.24);
          vec3 nightGlow = vec3(0.24, 0.42, 0.68);
          vec3 col = mix(nightGlow, dayGlow, sunSide);
          gl_FragColor = vec4(col, rim * (0.28 + sunSide * 0.55));
        }
      `,
    });
    const atmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PLANET_RADIUS_METERS + 11.5, 48, 32),
      atmoMat,
    );
    scene.add(atmoMesh);

    // Shared procedural micro-grain material for terrain & high-res buildings
    const microTex = createVoxelMicroTexture();
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: microTex,
      roughness: 0.9,
      metalness: 0.04,
    });
    const buildingSolidMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: microTex,
      roughness: 0.62,
      metalness: 0.22,
    });
    const buildingEmissiveMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });
    const buildingConstructMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.25,
      transparent: true,
      opacity: 0.62,
    });
    const buildingScaffoldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
    });
    const buildingDeconstructMat = new THREE.MeshBasicMaterial({
      color: 0xe06c3a,
      wireframe: true,
      transparent: true,
      opacity: 0.5,
    });

    // Planet terrain chunk group (216 curved chunks)
    const chunkGroup = new THREE.Group();
    scene.add(chunkGroup);
    const chunkMeshes = new Map<number, THREE.Mesh>();
    const chunkTriangles = new Map<number, number>();

    // Buildings group (0.25m high-res models)
    const buildingsGroup = new THREE.Group();
    scene.add(buildingsGroup);
    const buildingVisuals = new Map<number, BuildingVisual>();

    // 1-Micro-Voxel 3D Ground Cables group
    const cableGroup = new THREE.Group();
    scene.add(cableGroup);
    let lastCableSig = "";
    const cableSheathGeo = new THREE.BoxGeometry(0.24, 0.16, 0.52);
    const cableCoreGeo = new THREE.BoxGeometry(0.11, 0.2, 0.52);
    const cableSheathMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.68,
      metalness: 0.52,
    });
    const cableCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });

    // Rovers & Colonists groups
    const roverGroup = new THREE.Group();
    scene.add(roverGroup);
    const roverInstances = new Map<number, RobotInstance>();

    const colonistGroup = new THREE.Group();
    scene.add(colonistGroup);
    const colonistInstances = new Map<number, ColonistInstance>();

    // Tactical curved local grid overlay (around hovered cell when building or grid overlay ON)
    const hoverGridLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
      }),
    );
    hoverGridLines.visible = false;
    scene.add(hoverGridLines);
    let lastHoverGridKey = "";

    // Build ghost (uses actual 0.25m high-res building mesh!)
    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    scene.add(ghostGroup);
    const ghostValidMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const ghostInvalidMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    let ghostDefIdCached: string | null = null;
    let ghostMeshRef: THREE.Mesh | null = null;

    // Selection ring on curved surface
    const selectRing = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 2.15, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      }),
    );
    selectRing.rotation.x = -Math.PI / 2;
    const selectAnchor = new THREE.Group();
    selectAnchor.add(selectRing);
    selectAnchor.visible = false;
    scene.add(selectAnchor);

    const cursorGroup = new THREE.Group();
    scene.add(cursorGroup);
    const pingGroup = new THREE.Group();
    scene.add(pingGroup);

    // Web Worker for 216 planetary terrain chunks
    const worker = new Worker(new URL("../voxel/mesher.worker.ts", import.meta.url), {
      type: "module",
    });
    let nextReqId = 1;
    let terrain: MarsTerrain | null = null;
    let terrainSeedMeshed = -1;

    worker.onmessage = (evt: MessageEvent<MeshPlanetChunkResponse>) => {
      const msg = evt.data;
      if (msg.type !== "planet_chunk_meshed") return;
      const key = planetChunkKey(msg.face, msg.cx, msg.cy);

      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(msg.positions, 3));
      geom.setAttribute("normal", new THREE.BufferAttribute(msg.normals, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(msg.colors, 3));
      geom.setAttribute("uv", new THREE.BufferAttribute(msg.uvs, 2));
      geom.setIndex(new THREE.BufferAttribute(msg.indices, 1));
      geom.computeBoundingSphere();

      const existing = chunkMeshes.get(key);
      if (existing) {
        existing.geometry.dispose();
        existing.geometry = geom;
      } else {
        const mesh = new THREE.Mesh(geom, terrainMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        chunkGroup.add(mesh);
        chunkMeshes.set(key, mesh);
      }

      chunkTriangles.set(key, msg.triangles);
      let totalTris = 0;
      for (const t of chunkTriangles.values()) totalTris += t;
      useColonyStore.getState().setRenderStats(chunkMeshes.size, totalTris);
      renderer.shadowMap.needsUpdate = true;
    };

    const initPlanetChunks = (seed: number) => {
      if (terrain && terrainSeedMeshed === seed) return;
      terrain = generateMarsTerrain(seed);
      terrainSeedMeshed = seed;

      const landingDir = faceCoordToUnitDir(0, PLANET_FACE_SIZE / 2, PLANET_FACE_SIZE / 2);
      const jobs: Array<{ face: PlanetFace; cx: number; cy: number; dot: number }> = [];

      for (let f = 0; f < PLANET_FACES; f++) {
        const face = f as PlanetFace;
        for (let cy = 0; cy < CHUNKS_PER_AXIS; cy++) {
          for (let cx = 0; cx < CHUNKS_PER_AXIS; cx++) {
            const d = faceCoordToUnitDir(face, (cx + 0.5) * 8, (cy + 0.5) * 8);
            const dot = d.x * landingDir.x + d.y * landingDir.y + d.z * landingDir.z;
            jobs.push({ face, cx, cy, dot });
          }
        }
      }

      // Stream chunks nearest to landing site first so center renders instantaneously
      jobs.sort((a, b) => b.dot - a.dot);
      for (const job of jobs) {
        const req: MeshPlanetChunkRequest = {
          type: "mesh_planet_chunk",
          requestId: nextReqId++,
          face: job.face,
          cx: job.cx,
          cy: job.cy,
          heights: terrain.heights,
          biomes: terrain.biomes,
        };
        worker.postMessage(req);
      }
    };

    // Rebuild 1-micro-voxel 3D ground cables hugging Mars terrain
    const rebuildGroundCables = (cables: PowerCableSegment[], highlightBright: boolean) => {
      while (cableGroup.children.length > 0) {
        const ch = cableGroup.children.pop()!;
        cableGroup.remove(ch);
      }
      if (!terrain || cables.length === 0) return;

      const matrices: THREE.Matrix4[] = [];
      const coreColors: THREE.Color[] = [];
      const cyanCol = new THREE.Color(highlightBright ? "#5eead4" : "#2aa89c");
      const warnCol = new THREE.Color(highlightBright ? "#fb923c" : "#d97706");

      const tmpPos = new THREE.Vector3();
      const tmpNextPos = new THREE.Vector3();
      const tmpUp = new THREE.Vector3();
      const tmpFwd = new THREE.Vector3();
      const tmpRight = new THREE.Vector3();
      const tmpMat = new THREE.Matrix4();

      for (const seg of cables) {
        const dA = faceCoordToUnitDir(seg.fromFace, seg.fromX, seg.fromY);
        const dB = faceCoordToUnitDir(seg.toFace, seg.toX, seg.toY);
        const vA = new THREE.Vector3(dA.x, dA.y, dA.z);
        const vB = new THREE.Vector3(dB.x, dB.y, dB.z);
        const angle = vA.angleTo(vB);
        const arcMeters = PLANET_RADIUS_METERS * angle;
        const steps = Math.max(2, Math.ceil(arcMeters / 0.48));
        const col = seg.lossPct > 18 ? warnCol : cyanCol;

        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const dir = new THREE.Vector3().copy(vA).lerp(vB, t).normalize();
          const fc = unitDirToFaceCoord(dir.x, dir.y, dir.z);
          const h = getHeightAt(terrain, fc.face, Math.floor(fc.x), Math.floor(fc.y));
          const r = PLANET_RADIUS_METERS + h * VOXEL_SIZE_METERS + 0.08;
          pts.push(dir.multiplyScalar(r));
        }

        for (let i = 0; i < steps; i++) {
          tmpPos.copy(pts[i]!).add(pts[i + 1]!).multiplyScalar(0.5);
          tmpNextPos.copy(pts[i + 1]!);
          tmpUp.copy(tmpPos).normalize();
          tmpFwd.copy(tmpNextPos).sub(pts[i]!);
          const segLen = tmpFwd.length();
          if (segLen < 0.01) continue;
          tmpFwd.divideScalar(segLen);
          tmpRight.crossVectors(tmpUp, tmpFwd).normalize();
          tmpUp.crossVectors(tmpFwd, tmpRight).normalize();

          tmpMat.makeBasis(tmpRight, tmpUp, tmpFwd);
          tmpMat.setPosition(tmpPos);
          // Scale Z slightly to match exact segment length for seamless ground conduit
          tmpMat.scale(new THREE.Vector3(1, 1, Math.max(0.6, segLen / 0.48)));
          matrices.push(tmpMat.clone());
          coreColors.push(col);
        }
      }

      if (matrices.length === 0) return;

      const sheathInst = new THREE.InstancedMesh(cableSheathGeo, cableSheathMat, matrices.length);
      sheathInst.castShadow = true;
      sheathInst.receiveShadow = true;

      const coreInst = new THREE.InstancedMesh(cableCoreGeo, cableCoreMat, matrices.length);

      for (let i = 0; i < matrices.length; i++) {
        sheathInst.setMatrixAt(i, matrices[i]!);
        coreInst.setMatrixAt(i, matrices[i]!);
        coreInst.setColorAt(i, coreColors[i]!);
      }
      sheathInst.instanceMatrix.needsUpdate = true;
      coreInst.instanceMatrix.needsUpdate = true;
      if (coreInst.instanceColor) coreInst.instanceColor.needsUpdate = true;

      cableGroup.add(sheathInst, coreInst);
    };

    // Update curved local 9x9 tactical grid lines around hovered cell
    const updateHoverGrid = (face: PlanetFace, cx: number, cy: number) => {
      if (!terrain) return;
      const gKey = `${face}:${cx},${cy}`;
      if (gKey === lastHoverGridKey) return;
      lastHoverGridKey = gKey;

      const pts: number[] = [];
      const minX = Math.max(0, cx - 4);
      const maxX = Math.min(PLANET_FACE_SIZE, cx + 5);
      const minY = Math.max(0, cy - 4);
      const maxY = Math.min(PLANET_FACE_SIZE, cy + 5);

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x < maxX; x++) {
          const h = getHeightAt(terrain, face, x, Math.min(PLANET_FACE_SIZE - 1, y));
          const elev = h * VOXEL_SIZE_METERS + 0.06;
          const a = faceCoordToSpherePoint(face, x, y, elev);
          const b = faceCoordToSpherePoint(face, x + 1, y, elev);
          pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y < maxY; y++) {
          const h = getHeightAt(terrain, face, Math.min(PLANET_FACE_SIZE - 1, x), y);
          const elev = h * VOXEL_SIZE_METERS + 0.06;
          const a = faceCoordToSpherePoint(face, x, y, elev);
          const b = faceCoordToSpherePoint(face, x, y + 1, elev);
          pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
      hoverGridLines.geometry.dispose();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      hoverGridLines.geometry = geo;
    };

    // Spherical Orbit + Ground Camera state (gimbal-lock free!)
    const focusDir = new THREE.Vector3(0, 0, 1); // Starts on Face 0 equatorial landing site
    const northVec = new THREE.Vector3(0, 1, 0); // Tangent camera "up" direction on surface
    let altitude = 34; // 13m ground close-up -> 275m full-planet space orbit!

    const resetCameraToLanding = () => {
      focusDir.set(0, 0, 1).normalize();
      northVec.set(0, 1, 0);
      altitude = 34;
    };
    useColonyStore.getState().setJumpToLanding(resetCameraToLanding);

    const keys = new Set<string>();
    let isDragging = false;
    let dragButton = -1;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let lastCursorSentAt = 0;

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const hitSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), PLANET_RADIUS_METERS + 2.5);
    const rayHit = new THREE.Vector3();

    const pickPlanetCell = (
      clientX: number,
      clientY: number,
    ): { face: PlanetFace; x: number; y: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      if (!raycaster.ray.intersectSphere(hitSphere, rayHit)) return null;

      // 1-pass elevation refinement for crisp picking on mountains and craters
      const roughDir = rayHit.clone().normalize();
      const roughCell = unitDirToPlanetCell(roughDir.x, roughDir.y, roughDir.z);
      if (terrain) {
        const h = getHeightAt(terrain, roughCell.face, roughCell.x, roughCell.y);
        const exactSphere = new THREE.Sphere(
          new THREE.Vector3(0, 0, 0),
          PLANET_RADIUS_METERS + h * VOXEL_SIZE_METERS,
        );
        if (raycaster.ray.intersectSphere(exactSphere, rayHit)) {
          const exactDir = rayHit.clone().normalize();
          return unitDirToPlanetCell(exactDir.x, exactDir.y, exactDir.z);
        }
      }
      return roughCell;
    };

    const panOnSphere = (rightRad: number, forwardRad: number) => {
      const east = new THREE.Vector3().crossVectors(northVec, focusDir).normalize();
      // Move focusDir along east and northVec tangent directions, keeping northVec orthogonal
      const qRight = new THREE.Quaternion().setFromAxisAngle(northVec, rightRad);
      const qFwd = new THREE.Quaternion().setFromAxisAngle(east, -forwardRad);
      const combined = qFwd.multiply(qRight);
      focusDir.applyQuaternion(combined).normalize();
      northVec.applyQuaternion(combined);
      // Gram-Schmidt re-orthonormalize northVec perpendicular to focusDir
      northVec.addScaledVector(focusDir, -northVec.dot(focusDir)).normalize();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "SELECT") {
        return;
      }
      if (e.code === "Home") {
        resetCameraToLanding();
        return;
      }
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      altitude = Math.max(13, Math.min(275, altitude * (e.deltaY > 0 ? 1.12 : 0.89)));
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 1 || (e.button === 2 && e.shiftKey)) {
        isDragging = true;
        dragButton = e.button;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        return;
      }

      if (e.button === 2) {
        const st = useColonyStore.getState();
        if (st.buildModeDefId) {
          st.setBuildModeDefId(null);
        } else {
          st.setSelectedBuildingId(null);
        }
        return;
      }

      if (e.button === 0) {
        const cell = pickPlanetCell(e.clientX, e.clientY);
        if (!cell) return;
        const st = useColonyStore.getState();

        if (e.altKey) {
          st.sendIntent?.({ type: "ping_world", face: cell.face, x: cell.x, y: cell.y });
          return;
        }

        if (st.buildModeDefId) {
          st.sendIntent?.({
            type: "build",
            buildingId: st.buildModeDefId,
            face: cell.face,
            x: cell.x,
            y: cell.y,
          });
          if (!e.shiftKey) {
            st.setBuildModeDefId(null);
          }
          return;
        }

        const snap = st.snapshot;
        if (snap) {
          const hit = snap.buildings.find((b) => {
            if (b.face !== cell.face) return false;
            const def = BUILDINGS_BY_ID.get(b.defId);
            const [fw, fh] = def?.footprint ?? [1, 1];
            return cell.x >= b.x && cell.x < b.x + fw && cell.y >= b.y && cell.y < b.y + fh;
          });
          st.setSelectedBuildingId(hit ? hit.id : null);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - lastMouseX;
        const dy = e.clientY - lastMouseY;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        const angScale = (altitude / PLANET_RADIUS_METERS) * 0.0024;
        panOnSphere(-dx * angScale, dy * angScale);
        return;
      }

      const cell = pickPlanetCell(e.clientX, e.clientY);
      const st = useColonyStore.getState();
      if (
        cell?.face !== st.hoverCell?.face ||
        cell?.x !== st.hoverCell?.x ||
        cell?.y !== st.hoverCell?.y
      ) {
        st.setHoverCell(cell);
      }
      const now = performance.now();
      if (cell && now - lastCursorSentAt > 120) {
        lastCursorSentAt = now;
        st.sendIntent?.({ type: "cursor", face: cell.face, x: cell.x, y: cell.y });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === dragButton) {
        isDragging = false;
        dragButton = -1;
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onResize = () => {
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", onResize);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("contextmenu", onContextMenu);

    let rafId = 0;
    let lastFrameAt = performance.now();
    let fpsFrames = 0;
    let lastFpsAt = performance.now();
    let lastShadowRefreshAt = 0;
    let lastGeoEmitAt = 0;

    const tmpPos = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();

    const syncBuildings = (buildings: BuildingSnapshot[]) => {
      if (!terrain) return;
      const seen = new Set<number>();
      let changed = false;

      for (const b of buildings) {
        seen.add(b.id);
        const def = BUILDINGS_BY_ID.get(b.defId);
        if (!def) continue;
        const prog = b.constructionProgress ?? 1;
        const isDeconstructing = Boolean(b.deconstructing);
        const isConstructing = !isDeconstructing && prog < 1;
        const isInProgress = isConstructing || isDeconstructing;
        const sig = `${b.defId}@${b.face}:${b.x},${b.y}:L${b.level}:C${isConstructing ? 1 : isDeconstructing ? 2 : 0}`;
        const existing = buildingVisuals.get(b.id);
        if (existing && existing.sig === sig) {
          if (isInProgress) {
            existing.solidMesh.scale.y = 0.15 + 0.85 * prog;
          }
          continue;
        }

        if (existing) {
          buildingsGroup.remove(existing.group);
          buildingVisuals.delete(b.id);
        }

        const [fw, fh] = def.footprint;
        const geos = getHighResBuildingGeos(b.defId, def.footprint, b.level);
        const grp = new THREE.Group();
        const solidMesh = new THREE.Mesh(
          geos.solid,
          isInProgress ? buildingConstructMat : buildingSolidMat,
        );
        solidMesh.castShadow = !isInProgress;
        solidMesh.receiveShadow = true;
        if (isInProgress) {
          solidMesh.scale.y = 0.15 + 0.85 * prog;
        }
        grp.add(solidMesh);
        if (isInProgress) {
          const scaffoldMesh = new THREE.Mesh(
            geos.solid,
            isDeconstructing ? buildingDeconstructMat : buildingScaffoldMat,
          );
          grp.add(scaffoldMesh);
        } else if (geos.emissive) {
          const emMesh = new THREE.Mesh(geos.emissive, buildingEmissiveMat);
          grp.add(emMesh);
        }

        // Sit flush on the terrain height at the footprint center
        const centerX = b.x + fw / 2;
        const centerY = b.y + fh / 2;
        const h = getHeightAt(terrain, b.face, Math.floor(centerX), Math.floor(centerY));
        buildSurfaceBasis(b.face, centerX, centerY, h * VOXEL_SIZE_METERS, tmpPos, tmpQuat, 0);
        grp.position.copy(tmpPos);
        grp.quaternion.copy(tmpQuat);

        buildingsGroup.add(grp);
        buildingVisuals.set(b.id, { group: grp, solidMesh, sig });
        changed = true;
      }

      for (const [id, vis] of buildingVisuals.entries()) {
        if (!seen.has(id)) {
          buildingsGroup.remove(vis.group);
          buildingVisuals.delete(id);
          changed = true;
        }
      }

      if (changed) {
        renderer.shadowMap.needsUpdate = true;
      }
    };

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastFrameAt) / 1000);
      const timeSec = now * 0.001;
      lastFrameAt = now;

      // Spherical camera navigation
      const panRate = (altitude / PLANET_RADIUS_METERS) * 0.88 * dt;
      let moveRight = 0;
      let moveFwd = 0;
      if (keys.has("KeyW") || keys.has("ArrowUp")) moveFwd += panRate;
      if (keys.has("KeyS") || keys.has("ArrowDown")) moveFwd -= panRate;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) moveRight -= panRate;
      if (keys.has("KeyD") || keys.has("ArrowRight")) moveRight += panRate;
      if (moveRight !== 0 || moveFwd !== 0) {
        panOnSphere(moveRight, moveFwd);
      }
      if (keys.has("KeyQ")) {
        northVec.applyAxisAngle(focusDir, 1.45 * dt).normalize();
      }
      if (keys.has("KeyE")) {
        northVec.applyAxisAngle(focusDir, -1.45 * dt).normalize();
      }

      // Smooth ground-to-orbit camera positioning
      const orbitBlend = Math.max(0, Math.min(1, (altitude - 55) / 140));
      const tiltBack = (1 - orbitBlend) * altitude * 0.72;
      const surfaceTarget = focusDir.clone().multiplyScalar(PLANET_RADIUS_METERS + 2.5);
      const camPos = focusDir
        .clone()
        .multiplyScalar(PLANET_RADIUS_METERS + 2.5 + altitude)
        .addScaledVector(northVec, -tiltBack);

      camera.position.copy(camPos);
      camera.up.copy(northVec);
      const lookTarget = surfaceTarget.clone().lerp(new THREE.Vector3(0, 0, 0), orbitBlend * 0.85);
      camera.lookAt(lookTarget);

      // Orbit Phobos gently
      const phobosAngle = timeSec * 0.035;
      phobosMesh.position.set(
        Math.cos(phobosAngle) * 290,
        Math.sin(phobosAngle * 0.6) * 58,
        Math.sin(phobosAngle) * 290,
      );
      phobosMesh.rotation.y = timeSec * 0.12;

      const st = useColonyStore.getState();
      const snap = st.snapshot;

      if (now - lastGeoEmitAt > 250) {
        lastGeoEmitAt = now;
        const geo = unitDirToLatLon(focusDir.x, focusDir.y, focusDir.z);
        const fc = unitDirToPlanetCell(focusDir.x, focusDir.y, focusDir.z);
        st.setCameraGeo({
          latDeg: geo.latDeg,
          lonDeg: geo.lonDeg,
          face: fc.face,
          altitudeM: Math.round(altitude),
        });
      }

      if (snap) {
        initPlanetChunks(snap.seed);
        syncBuildings(snap.buildings);

        // Orbiting Mars sun around the planet (1 sol = 1 full day/night revolution)
        const sunAngle = snap.solProgress * Math.PI * 2 + 0.45;
        const sunDir = new THREE.Vector3(
          Math.cos(sunAngle),
          0.32 * Math.sin(sunAngle * 0.5) + 0.28,
          Math.sin(sunAngle),
        ).normalize();
        atmoUniforms.uSunDir.value.copy(sunDir);

        // Focus shadows around current camera surface point for razor-sharp close-up shadows anywhere on Mars
        sun.target.position.copy(surfaceTarget);
        sun.position.copy(surfaceTarget).addScaledVector(sunDir, 220);

        const localDayDot = focusDir.dot(sunDir);
        const dayFactor = Math.max(0, Math.min(1, localDayDot * 1.8 + 0.35));
        let sunIntensity = 1.85 + dayFactor * 0.55;
        const hemiIntensity = 0.32 + dayFactor * 0.42;

        if (snap.weather.phase === "active") {
          if (snap.weather.type === "dust_storm") {
            sunIntensity *= 0.65;
            sun.color.set("#e59b6b");
            hemi.color.set("#d98b5f");
          } else if (snap.weather.type === "sand_storm") {
            sunIntensity *= 0.42;
            sun.color.set("#c96b3b");
            hemi.color.set("#b35a30");
          } else if (snap.weather.type === "magnetic_storm") {
            sun.color.set("#b8d4ff");
            hemi.color.set("#7dd3fc");
          } else if (snap.weather.type === "solar_flare") {
            sunIntensity *= 1.35;
            sun.color.set("#fff0b3");
            hemi.color.set("#ffd180");
          }
        } else {
          sun.color.set("#ffe4c4");
          hemi.color.set("#ffd8b5");
        }
        sun.intensity = sunIntensity;
        hemi.intensity = hemiIntensity;

        if (now - lastShadowRefreshAt > 450) {
          lastShadowRefreshAt = now;
          renderer.shadowMap.needsUpdate = true;
        }

        // 1-Micro-Voxel 3D Ground Cables
        const cableSig =
          (st.showGridOverlay ? "1:" : "0:") +
          snap.cables
            .map((c) => `${c.fromFace}:${c.fromX},${c.fromY}-${c.toFace}:${c.toX},${c.toY}:${c.lossPct > 18 ? 1 : 0}`)
            .join(";");
        if (cableSig !== lastCableSig && terrain) {
          lastCableSig = cableSig;
          rebuildGroundCables(snap.cables, st.showGridOverlay);
          renderer.shadowMap.needsUpdate = true;
        }

        // Detailed 6-wheel Mars Rovers on curved sphere
        const seenRobots = new Set<number>();
        for (const r of snap.robots) {
          seenRobots.add(r.id);
          const d = faceCoordToUnitDir(r.face, r.x + 0.5, r.y + 0.5);
          const h = terrain ? getHeightAt(terrain, r.face, Math.floor(r.x), Math.floor(r.y)) : 5;
          const elev = h * VOXEL_SIZE_METERS + 0.04;

          let inst = roverInstances.get(r.id);
          if (!inst || inst.defId !== r.defId) {
            if (inst) roverGroup.remove(inst.rig.root);
            const rig = createRobotRig(r.defId);
            roverGroup.add(rig.root);
            inst = {
              rig,
              defId: r.defId,
              curDir: new THREE.Vector3(d.x, d.y, d.z),
              targetDir: new THREE.Vector3(d.x, d.y, d.z),
              curElev: elev,
              targetElev: elev,
              heading: r.heading,
            };
            roverInstances.set(r.id, inst);
          }

          inst.targetDir.set(d.x, d.y, d.z);
          inst.targetElev = elev;
          inst.heading = r.heading;

          const moveDelta = inst.curDir.distanceTo(inst.targetDir) * PLANET_RADIUS_METERS;
          inst.curDir.lerp(inst.targetDir, Math.min(1, dt * 11)).normalize();
          inst.curElev += (inst.targetElev - inst.curElev) * Math.min(1, dt * 10);

          const fc = unitDirToFaceCoord(inst.curDir.x, inst.curDir.y, inst.curDir.z);
          buildSurfaceBasis(fc.face, fc.x, fc.y, inst.curElev, tmpPos, tmpQuat, inst.heading + Math.PI / 2);
          inst.rig.root.position.copy(tmpPos);
          inst.rig.root.quaternion.copy(tmpQuat);

          animateRobotRig(inst.rig, moveDelta, timeSec);

          if (r.cargoResource && r.cargoAmount > 0.2) {
            inst.rig.cargoBox.visible = true;
            const resDef = RESOURCES_BY_ID.get(r.cargoResource as ResourceId);
            if (resDef) {
              (inst.rig.cargoBox.material as THREE.MeshStandardMaterial).color.set(resDef.color);
            }
          } else {
            inst.rig.cargoBox.visible = false;
          }
        }

        for (const [id, inst] of roverInstances.entries()) {
          if (!seenRobots.has(id)) {
            roverGroup.remove(inst.rig.root);
            roverInstances.delete(id);
          }
        }

        // Articulated animated 3D EVA Astronauts on curved sphere
        const seenColonists = new Set<number>();
        for (const c of snap.colonists) {
          if (!c.alive || c.inShelterId !== null || c.state === "working") continue;
          seenColonists.add(c.id);
          const d = faceCoordToUnitDir(c.face, c.x + 0.5, c.y + 0.5);
          const h = terrain ? getHeightAt(terrain, c.face, Math.floor(c.x), Math.floor(c.y)) : 5;
          const elev = h * VOXEL_SIZE_METERS + 0.02;

          let inst = colonistInstances.get(c.id);
          if (!inst) {
            const rig = createColonistRig(c.role);
            colonistGroup.add(rig.root);
            inst = {
              rig,
              curDir: new THREE.Vector3(d.x, d.y, d.z),
              targetDir: new THREE.Vector3(d.x, d.y, d.z),
              curElev: elev,
              targetElev: elev,
              heading: c.heading,
              lastRole: c.role,
            };
            colonistInstances.set(c.id, inst);
          }

          if (inst.lastRole !== c.role) {
            updateColonistRoleColor(inst.rig, c.role);
            inst.lastRole = c.role;
          }

          inst.targetDir.set(d.x, d.y, d.z);
          inst.targetElev = elev;
          inst.heading = c.heading;

          const moveDist = inst.curDir.distanceTo(inst.targetDir) * PLANET_RADIUS_METERS;
          inst.curDir.lerp(inst.targetDir, Math.min(1, dt * 10)).normalize();
          inst.curElev += (inst.targetElev - inst.curElev) * Math.min(1, dt * 10);

          const fc = unitDirToFaceCoord(inst.curDir.x, inst.curDir.y, inst.curDir.z);
          buildSurfaceBasis(fc.face, fc.x, fc.y, inst.curElev, tmpPos, tmpQuat, inst.heading + Math.PI / 2);
          inst.rig.root.position.copy(tmpPos);
          inst.rig.root.quaternion.copy(tmpQuat);

          animateColonistRig(inst.rig, moveDist > 0.015 || c.state === "commuting", false, dt, timeSec);
        }

        for (const [id, inst] of colonistInstances.entries()) {
          if (!seenColonists.has(id)) {
            colonistGroup.remove(inst.rig.root);
            colonistInstances.delete(id);
          }
        }

        // Hover tactical grid & actual 3D high-res build ghost
        const hover = st.hoverCell;
        if (hover && (st.buildModeDefId || (st.showGridOverlay && altitude < 110))) {
          hoverGridLines.visible = true;
          updateHoverGrid(hover.face, hover.x, hover.y);
        } else {
          hoverGridLines.visible = false;
        }

        if (st.buildModeDefId && hover && terrain) {
          const def = BUILDINGS_BY_ID.get(st.buildModeDefId);
          if (def) {
            const [fw, fh] = def.footprint;
            let valid = isPlanetFootprintInBounds(hover.face, hover.x, hover.y, fw, fh);
            if (valid) {
              for (const b of snap.buildings) {
                if (b.face !== hover.face) continue;
                const bDef = BUILDINGS_BY_ID.get(b.defId);
                const [bw, bh] = bDef?.footprint ?? [1, 1];
                if (hover.x < b.x + bw && hover.x + fw > b.x && hover.y < b.y + bh && hover.y + fh > b.y) {
                  valid = false;
                  break;
                }
              }
            }
            if (valid && def.requiredBiomes) {
              for (let dy = 0; dy < fh && valid; dy++) {
                for (let dx = 0; dx < fw; dx++) {
                  if (!def.requiredBiomes.includes(getBiomeAt(terrain, hover.face, hover.x + dx, hover.y + dy))) {
                    valid = false;
                    break;
                  }
                }
              }
            }

            if (ghostDefIdCached !== def.id) {
              ghostDefIdCached = def.id;
              ghostGroup.clear();
              const geos = getHighResBuildingGeos(def.id, def.footprint, 1);
              ghostMeshRef = new THREE.Mesh(geos.solid, valid ? ghostValidMat : ghostInvalidMat);
              ghostGroup.add(ghostMeshRef);
            }
            if (ghostMeshRef) {
              ghostMeshRef.material = valid ? ghostValidMat : ghostInvalidMat;
            }
            const cx = hover.x + fw / 2;
            const cy = hover.y + fh / 2;
            const h = getHeightAt(terrain, hover.face, Math.floor(cx), Math.floor(cy));
            buildSurfaceBasis(hover.face, cx, cy, h * VOXEL_SIZE_METERS + 0.08, tmpPos, tmpQuat, 0);
            ghostGroup.position.copy(tmpPos);
            ghostGroup.quaternion.copy(tmpQuat);
            ghostGroup.visible = true;
          }
        } else {
          ghostGroup.visible = false;
        }

        // Selection ring on curved planet
        if (st.selectedBuildingId && terrain) {
          const b = snap.buildings.find((item) => item.id === st.selectedBuildingId);
          if (b) {
            const def = BUILDINGS_BY_ID.get(b.defId);
            const [fw, fh] = def?.footprint ?? [1, 1];
            const cx = b.x + fw / 2;
            const cy = b.y + fh / 2;
            const h = getHeightAt(terrain, b.face, Math.floor(cx), Math.floor(cy));
            buildSurfaceBasis(b.face, cx, cy, h * VOXEL_SIZE_METERS + 0.22, tmpPos, tmpQuat, 0);
            selectAnchor.position.copy(tmpPos);
            selectAnchor.quaternion.copy(tmpQuat);
            const s = Math.max(fw, fh) * 0.92 + Math.sin(timeSec * 4) * 0.04;
            selectAnchor.scale.setScalar(s);
            selectAnchor.visible = true;
          } else {
            selectAnchor.visible = false;
          }
        } else {
          selectAnchor.visible = false;
        }

        // Co-op peer cursors
        while (cursorGroup.children.length > 0) {
          const ch = cursorGroup.children.pop()!;
          ch.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
              if (Array.isArray(obj.material)) {
                for (const m of obj.material) m.dispose();
              } else {
                (obj.material as THREE.Material).dispose();
              }
            }
          });
          cursorGroup.remove(ch);
        }
        if (terrain) {
          for (const p of st.players) {
            if (p.id === st.playerId || p.cursorFace === null || p.cursorX === null || p.cursorY === null) {
              continue;
            }
            const h = getHeightAt(terrain, p.cursorFace, p.cursorX, p.cursorY);
            buildSurfaceBasis(
              p.cursorFace,
              p.cursorX + 0.5,
              p.cursorY + 0.5,
              h * VOXEL_SIZE_METERS + 0.25,
              tmpPos,
              tmpQuat,
              0,
            );
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(1.1, 1.4, 4),
              new THREE.MeshBasicMaterial({ color: PLAYER_HEX[p.color], side: THREE.DoubleSide }),
            );
            ring.rotation.x = -Math.PI / 2;
            const wrap = new THREE.Group();
            wrap.add(ring);
            wrap.position.copy(tmpPos);
            wrap.quaternion.copy(tmpQuat);
            cursorGroup.add(wrap);
          }
        }

        // World pings on sphere
        while (pingGroup.children.length > 0) {
          const ch = pingGroup.children.pop()!;
          ch.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
              if (Array.isArray(obj.material)) {
                for (const m of obj.material) m.dispose();
              } else {
                (obj.material as THREE.Material).dispose();
              }
            }
          });
          pingGroup.remove(ch);
        }
        if (terrain) {
          for (const ping of st.worldPings) {
            const age = (now - ping.createdAt) / 1000;
            if (age > 4) continue;
            const h = getHeightAt(terrain, ping.face, ping.x, ping.y);
            buildSurfaceBasis(
              ping.face,
              ping.x + 0.5,
              ping.y + 0.5,
              h * VOXEL_SIZE_METERS + 0.3,
              tmpPos,
              tmpQuat,
              0,
            );
            const pulse = 1 + (age % 1) * 2.4;
            const mesh = new THREE.Mesh(
              new THREE.RingGeometry(0.6 * pulse, 0.9 * pulse, 20),
              new THREE.MeshBasicMaterial({
                color: PLAYER_HEX[ping.color],
                side: THREE.DoubleSide,
                transparent: true,
                opacity: Math.max(0, 1 - age / 4),
              }),
            );
            mesh.rotation.x = -Math.PI / 2;
            const wrap = new THREE.Group();
            wrap.add(mesh);
            wrap.position.copy(tmpPos);
            wrap.quaternion.copy(tmpQuat);
            pingGroup.add(wrap);
          }
        }
      }

      renderer.render(scene, camera);

      fpsFrames++;
      if (now - lastFpsAt >= 500) {
        const fps = Math.round((fpsFrames * 1000) / (now - lastFpsAt));
        useColonyStore.getState().setClientFps(fps);
        fpsFrames = 0;
        lastFpsAt = now;
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      useColonyStore.getState().setCaptureThumbnail(null);
      useColonyStore.getState().setJumpToLanding(null);
      worker.terminate();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      envTex.dispose();
      microTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === el) {
        el.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} className="world-viewport" />;
}
