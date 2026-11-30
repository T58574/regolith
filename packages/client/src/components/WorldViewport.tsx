import { useEffect, useRef, type ReactElement } from "react";
import * as THREE from "three";
import {
  CELL_SIZE_METERS,
  CHUNK_SIZE_CELLS,
  CHUNKS_PER_AXIS,
  FOOTPRINT_MAP_SIZE,
  GRID_SIZE_CELLS,
  VOXEL_SIZE_METERS,
  WORLD_SIZE_METERS,
  chunkKey,
  generateMarsTerrain,
  getBiomeAt,
  getHeightAt,
  isFootprintInBounds,
  type BuildingSnapshot,
  type MarsTerrain,
  type PlayerColor,
  type ResourceId,
} from "@marscolony/shared";
import { BUILDINGS_BY_ID, RESOURCES_BY_ID } from "../gameData.js";
import { useColonyStore } from "../store.js";
import type {
  ChunkBuildingInput,
  MeshChunkRequest,
  MeshChunkResponse,
} from "../voxel/mesher.worker.js";

const PLAYER_HEX: Record<PlayerColor, number> = {
  red: 0xe05d5d,
  blue: 0x4da3ff,
  green: 0x4ade80,
  yellow: 0xfacc15,
};

interface RobotVisual {
  group: THREE.Group;
  cargoBox: THREE.Mesh;
  curX: number;
  curZ: number;
  curY: number;
  targetX: number;
  targetZ: number;
  targetY: number;
  heading: number;
}

interface ColonistVisual {
  group: THREE.Group;
  curX: number;
  curY: number;
  curZ: number;
}

/**
 * Interactive WebGL2 Voxel World Viewport:
 * - 8x8 greedy-meshed voxel chunks remeshed asynchronously in a Web Worker.
 * - Dynamic Mars day/night sun with hourly shadow map refresh.
 * - 1024x1024 persistent rover & colonist footprint texture.
 * - 60 FPS interpolated courier rovers, EVA-suited colonists, power cables, and build ghost.
 */
export function WorldViewport(): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    const dayBg = new THREE.Color("#42281c");
    const nightBg = new THREE.Color("#0e1320");
    scene.background = dayBg.clone();
    scene.fog = new THREE.FogExp2("#42281c", 0.0055);

    const camera = new THREE.PerspectiveCamera(
      46,
      el.clientWidth / Math.max(1, el.clientHeight),
      0.5,
      420,
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    el.appendChild(renderer.domElement);

    // Expose compact 240x135 JPEG thumbnail capture for save slots
    useColonyStore.getState().setCaptureThumbnail(() => {
      try {
        renderer.render(scene, camera);
        const thumb = document.createElement("canvas");
        thumb.width = 240;
        thumb.height = 135;
        const ctx = thumb.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(renderer.domElement, 0, 0, thumb.width, thumb.height);
        return thumb.toDataURL("image/jpeg", 0.55);
      } catch {
        return null;
      }
    });

    const hemi = new THREE.HemisphereLight("#e8b690", "#2f1b13", 0.72);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight("#ffd9b3", 1.75);
    sun.position.set(145, 78, 120);
    sun.target.position.set(WORLD_SIZE_METERS / 2, 0, WORLD_SIZE_METERS / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -110;
    sun.shadow.camera.right = 110;
    sun.shadow.camera.top = 110;
    sun.shadow.camera.bottom = -110;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 320;
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    scene.add(sun.target);

    // Chunk mesh group
    const chunkGroup = new THREE.Group();
    scene.add(chunkGroup);
    const chunkMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.06,
    });
    const chunkMeshes = new Map<number, THREE.Mesh>();
    const chunkTriangles = new Map<number, number>();
    const chunkSignatures = new Map<number, string>();

    // Persistent 1024x1024 footprint overlay canvas draped on Mars surface
    const fpCanvas = document.createElement("canvas");
    fpCanvas.width = FOOTPRINT_MAP_SIZE;
    fpCanvas.height = FOOTPRINT_MAP_SIZE;
    const fpCtx = fpCanvas.getContext("2d");
    const fpTexture = new THREE.CanvasTexture(fpCanvas);
    fpTexture.colorSpace = THREE.SRGBColorSpace;
    const fpPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SIZE_METERS, WORLD_SIZE_METERS),
      new THREE.MeshBasicMaterial({
        map: fpTexture,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    fpPlane.rotation.x = -Math.PI / 2;
    fpPlane.position.set(WORLD_SIZE_METERS / 2, 2.55, WORLD_SIZE_METERS / 2);
    scene.add(fpPlane);

    const gridHelper = new THREE.GridHelper(
      WORLD_SIZE_METERS,
      GRID_SIZE_CELLS,
      0xc77d52,
      0x5e3b2a,
    );
    gridHelper.position.set(WORLD_SIZE_METERS / 2, 2.58, WORLD_SIZE_METERS / 2);
    (gridHelper.material as THREE.Material).transparent = true;
    (gridHelper.material as THREE.Material).opacity = 0.22;
    scene.add(gridHelper);

    const cableGroup = new THREE.Group();
    scene.add(cableGroup);
    let lastCableSig = "";

    // Rovers group
    const roverGroup = new THREE.Group();
    scene.add(roverGroup);
    const roverVisuals = new Map<number, RobotVisual>();
    const roverBodyGeo = new THREE.BoxGeometry(1.4, 0.55, 1.0);
    const roverWheelGeo = new THREE.BoxGeometry(0.42, 0.36, 1.24);
    const roverCargoGeo = new THREE.BoxGeometry(0.65, 0.55, 0.65);
    const roverBodyMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5, metalness: 0.3 });
    const roverWheelMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.85 });

    // Colonists group (EVA white suit + gold visor helmet)
    const colonistGroup = new THREE.Group();
    scene.add(colonistGroup);
    const colonistVisuals = new Map<number, ColonistVisual>();
    const suitBodyGeo = new THREE.BoxGeometry(0.42, 0.72, 0.36);
    const suitHeadGeo = new THREE.BoxGeometry(0.38, 0.38, 0.38);
    const suitPackGeo = new THREE.BoxGeometry(0.32, 0.45, 0.2);
    const suitMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.2, metalness: 0.75 });
    const packMat = new THREE.MeshStandardMaterial({ color: 0xdf6f44, roughness: 0.7 });

    const cursorGroup = new THREE.Group();
    scene.add(cursorGroup);
    const pingGroup = new THREE.Group();
    scene.add(pingGroup);

    const ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    ghostMesh.visible = false;
    scene.add(ghostMesh);

    const selectRing = new THREE.Mesh(
      new THREE.RingGeometry(1.7, 2.05, 4),
      new THREE.MeshBasicMaterial({
        color: 0x5eead4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    selectRing.rotation.x = -Math.PI / 2;
    selectRing.rotation.z = Math.PI / 4;
    selectRing.visible = false;
    scene.add(selectRing);

    const worker = new Worker(new URL("../voxel/mesher.worker.ts", import.meta.url), {
      type: "module",
    });
    let nextReqId = 1;
    let terrain: MarsTerrain | null = null;

    worker.onmessage = (evt: MessageEvent<MeshChunkResponse>) => {
      const msg = evt.data;
      if (msg.type !== "chunk_meshed") return;
      const key = chunkKey(msg.cx, msg.cy);

      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(msg.positions, 3));
      geom.setAttribute("normal", new THREE.BufferAttribute(msg.normals, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(msg.colors, 3));
      geom.setIndex(new THREE.BufferAttribute(msg.indices, 1));
      geom.computeBoundingSphere();

      const existing = chunkMeshes.get(key);
      if (existing) {
        existing.geometry.dispose();
        existing.geometry = geom;
      } else {
        const mesh = new THREE.Mesh(geom, chunkMat);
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

    const queueChunkMesh = (cx: number, cy: number, buildings: BuildingSnapshot[]) => {
      if (!terrain) return;
      const minCellX = cx * CHUNK_SIZE_CELLS;
      const maxCellX = minCellX + CHUNK_SIZE_CELLS;
      const minCellY = cy * CHUNK_SIZE_CELLS;
      const maxCellY = minCellY + CHUNK_SIZE_CELLS;

      const overlapping: ChunkBuildingInput[] = [];
      for (const b of buildings) {
        const def = BUILDINGS_BY_ID.get(b.defId);
        if (!def) continue;
        const [fw, fh] = def.footprint;
        if (b.x + fw > minCellX && b.x < maxCellX && b.y + fh > minCellY && b.y < maxCellY) {
          overlapping.push({
            defId: b.defId,
            x: b.x,
            y: b.y,
            footprint: def.footprint,
            level: b.level,
          });
        }
      }

      const sig = overlapping.map((b) => `${b.defId}@${b.x},${b.y}L${b.level}`).join("|");
      const key = chunkKey(cx, cy);
      if (chunkSignatures.get(key) === sig) return;
      chunkSignatures.set(key, sig);

      const req: MeshChunkRequest = {
        type: "mesh_chunk",
        requestId: nextReqId++,
        cx,
        cy,
        heights: terrain.heights,
        biomes: terrain.biomes,
        buildings: overlapping,
      };
      worker.postMessage(req);
    };

    const syncChunksFromSnapshot = (seed: number, buildings: BuildingSnapshot[]) => {
      if (!terrain || terrain.seed !== seed) {
        terrain = generateMarsTerrain(seed);
        chunkSignatures.clear();
        const centerChunk = CHUNKS_PER_AXIS / 2 - 0.5;
        const coords: Array<{ cx: number; cy: number; d: number }> = [];
        for (let cy = 0; cy < CHUNKS_PER_AXIS; cy++) {
          for (let cx = 0; cx < CHUNKS_PER_AXIS; cx++) {
            coords.push({ cx, cy, d: Math.hypot(cx - centerChunk, cy - centerChunk) });
          }
        }
        coords.sort((a, b) => a.d - b.d);
        for (const c of coords) {
          queueChunkMesh(c.cx, c.cy, buildings);
        }
        return;
      }

      for (let cy = 0; cy < CHUNKS_PER_AXIS; cy++) {
        for (let cx = 0; cx < CHUNKS_PER_AXIS; cx++) {
          queueChunkMesh(cx, cy, buildings);
        }
      }
    };

    const stampFootprint = (cellX: number, cellY: number, size = 2.2) => {
      if (!fpCtx) return;
      const px = (cellX / GRID_SIZE_CELLS) * FOOTPRINT_MAP_SIZE;
      const py = (cellY / GRID_SIZE_CELLS) * FOOTPRINT_MAP_SIZE;
      fpCtx.fillStyle = "rgba(38, 20, 12, 0.55)";
      fpCtx.fillRect(px - size / 2, py - size / 2, size, size);
      fpTexture.needsUpdate = true;
    };

    const target = new THREE.Vector3(WORLD_SIZE_METERS / 2, 2.5, WORLD_SIZE_METERS / 2);
    let yaw = Math.PI / 4;
    const pitch = 0.74;
    let zoom = 46;

    const keys = new Set<string>();
    let isDragging = false;
    let dragButton = -1;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let lastCursorSentAt = 0;

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -2.5);
    const hitPoint = new THREE.Vector3();

    const pickCellFromMouse = (clientX: number, clientY: number): { x: number; y: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return null;
      const gx = Math.floor(hitPoint.x / CELL_SIZE_METERS);
      const gy = Math.floor(hitPoint.z / CELL_SIZE_METERS);
      if (gx < 0 || gy < 0 || gx >= GRID_SIZE_CELLS || gy >= GRID_SIZE_CELLS) return null;
      return { x: gx, y: gy };
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "SELECT") {
        return;
      }
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom = Math.max(14, Math.min(125, zoom * (e.deltaY > 0 ? 1.1 : 0.91)));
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
        const cell = pickCellFromMouse(e.clientX, e.clientY);
        if (!cell) return;
        const st = useColonyStore.getState();

        if (e.altKey) {
          st.sendIntent?.({ type: "ping_world", x: cell.x, y: cell.y });
          return;
        }

        if (st.buildModeDefId) {
          st.sendIntent?.({
            type: "build",
            buildingId: st.buildModeDefId,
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
        const panScale = zoom * 0.0022;
        const forwardX = -Math.sin(yaw);
        const forwardZ = -Math.cos(yaw);
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);
        target.x = Math.max(0, Math.min(WORLD_SIZE_METERS, target.x - (rightX * dx - forwardX * dy) * panScale));
        target.z = Math.max(0, Math.min(WORLD_SIZE_METERS, target.z - (rightZ * dx - forwardZ * dy) * panScale));
        return;
      }

      const cell = pickCellFromMouse(e.clientX, e.clientY);
      const st = useColonyStore.getState();
      if (cell?.x !== st.hoverCell?.x || cell?.y !== st.hoverCell?.y) {
        st.setHoverCell(cell);
      }
      const now = performance.now();
      if (cell && now - lastCursorSentAt > 120) {
        lastCursorSentAt = now;
        st.sendIntent?.({ type: "cursor", x: cell.x, y: cell.y });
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
    let lastShadowHour = -1;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastFrameAt) / 1000);
      lastFrameAt = now;

      const panSpeed = zoom * 0.85 * dt;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      if (keys.has("KeyW") || keys.has("ArrowUp")) {
        target.x += fwdX * panSpeed;
        target.z += fwdZ * panSpeed;
      }
      if (keys.has("KeyS") || keys.has("ArrowDown")) {
        target.x -= fwdX * panSpeed;
        target.z -= fwdZ * panSpeed;
      }
      if (keys.has("KeyA") || keys.has("ArrowLeft")) {
        target.x -= rightX * panSpeed;
        target.z -= rightZ * panSpeed;
      }
      if (keys.has("KeyD") || keys.has("ArrowRight")) {
        target.x += rightX * panSpeed;
        target.z += rightZ * panSpeed;
      }
      if (keys.has("KeyQ")) yaw -= 1.35 * dt;
      if (keys.has("KeyE")) yaw += 1.35 * dt;

      target.x = Math.max(0, Math.min(WORLD_SIZE_METERS, target.x));
      target.z = Math.max(0, Math.min(WORLD_SIZE_METERS, target.z));

      camera.position.set(
        target.x + Math.sin(yaw) * Math.cos(pitch) * zoom,
        target.y + Math.sin(pitch) * zoom,
        target.z + Math.cos(yaw) * Math.cos(pitch) * zoom,
      );
      camera.lookAt(target);

      const st = useColonyStore.getState();
      const snap = st.snapshot;

      if (snap) {
        syncChunksFromSnapshot(snap.seed, snap.buildings);

        const sunAngle = snap.solProgress * Math.PI * 2;
        const sunElev = Math.sin(sunAngle);
        const dayFactor = Math.max(0, Math.min(1, sunElev * 2.2 + 0.35));
        (scene.background as THREE.Color).copy(nightBg).lerp(dayBg, dayFactor);
        (scene.fog as THREE.FogExp2).color.copy(scene.background as THREE.Color);
        sun.intensity = 0.28 + dayFactor * 1.65;
        hemi.intensity = 0.3 + dayFactor * 0.5;

        const gameHour = Math.floor(snap.solProgress * 24);
        if (gameHour !== lastShadowHour) {
          lastShadowHour = gameHour;
          sun.position.set(
            WORLD_SIZE_METERS / 2 + Math.cos(sunAngle) * 115,
            Math.max(18, Math.abs(Math.sin(sunAngle)) * 95 + 24),
            WORLD_SIZE_METERS / 2 + Math.sin(sunAngle * 0.7) * 80,
          );
          renderer.shadowMap.needsUpdate = true;
        }

        gridHelper.visible = st.showGridOverlay || Boolean(st.buildModeDefId);
        const cableSig =
          (st.showGridOverlay ? "1:" : "0:") +
          snap.cables.map((c) => `${c.fromX},${c.fromY}-${c.toX},${c.toY}`).join(";");
        if (cableSig !== lastCableSig) {
          lastCableSig = cableSig;
          while (cableGroup.children.length > 0) {
            const child = cableGroup.children.pop() as THREE.LineSegments;
            child.geometry.dispose();
            (child.material as THREE.Material).dispose();
          }
          if (snap.cables.length > 0) {
            const pts: number[] = [];
            const cols: number[] = [];
            for (const c of snap.cables) {
              const h1 = terrain ? getHeightAt(terrain, Math.floor(c.fromX), Math.floor(c.fromY)) : 5;
              const h2 = terrain ? getHeightAt(terrain, Math.floor(c.toX), Math.floor(c.toY)) : 5;
              const y1 = h1 * VOXEL_SIZE_METERS + 0.55;
              const y2 = h2 * VOXEL_SIZE_METERS + 0.55;
              pts.push(c.fromX * CELL_SIZE_METERS, y1, c.fromY * CELL_SIZE_METERS);
              pts.push(c.toX * CELL_SIZE_METERS, y2, c.toY * CELL_SIZE_METERS);
              const col = c.lossPct > 18 ? [0.95, 0.55, 0.25] : [0.37, 0.92, 0.83];
              cols.push(col[0]!, col[1]!, col[2]!, col[0]!, col[1]!, col[2]!);
            }
            const g = new THREE.BufferGeometry();
            g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
            g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
            const mat = new THREE.LineBasicMaterial({
              vertexColors: true,
              transparent: true,
              opacity: st.showGridOverlay ? 0.88 : 0.32,
            });
            cableGroup.add(new THREE.LineSegments(g, mat));
          }
        }

        // Interpolated courier rovers + footprint stamping
        const seenRobots = new Set<number>();
        for (const r of snap.robots) {
          seenRobots.add(r.id);
          const wx = (r.x + 0.5) * CELL_SIZE_METERS;
          const wz = (r.y + 0.5) * CELL_SIZE_METERS;
          const h = terrain ? getHeightAt(terrain, Math.round(r.x), Math.round(r.y)) : 5;
          const wy = h * VOXEL_SIZE_METERS + 0.35;

          let vis = roverVisuals.get(r.id);
          if (!vis) {
            const g = new THREE.Group();
            const body = new THREE.Mesh(roverBodyGeo, roverBodyMat);
            body.position.y = 0.25;
            body.castShadow = true;
            g.add(body);
            for (const wxOff of [-0.45, 0.45]) {
              const axle = new THREE.Mesh(roverWheelGeo, roverWheelMat);
              axle.position.set(wxOff, 0, 0);
              g.add(axle);
            }
            const cargoMat = new THREE.MeshStandardMaterial({ color: 0xe07a5f, roughness: 0.7 });
            const cargoBox = new THREE.Mesh(roverCargoGeo, cargoMat);
            cargoBox.position.set(0, 0.72, 0);
            cargoBox.visible = false;
            g.add(cargoBox);
            g.position.set(wx, wy, wz);
            roverGroup.add(g);
            vis = {
              group: g,
              cargoBox,
              curX: wx,
              curY: wy,
              curZ: wz,
              targetX: wx,
              targetY: wy,
              targetZ: wz,
              heading: r.heading,
            };
            roverVisuals.set(r.id, vis);
          }

          vis.targetX = wx;
          vis.targetY = wy;
          vis.targetZ = wz;
          vis.heading = r.heading;

          const lerpAlpha = Math.min(1, dt * 10);
          const prevX = vis.curX;
          const prevZ = vis.curZ;
          vis.curX += (vis.targetX - vis.curX) * lerpAlpha;
          vis.curY += (vis.targetY - vis.curY) * lerpAlpha;
          vis.curZ += (vis.targetZ - vis.curZ) * lerpAlpha;
          vis.group.position.set(vis.curX, vis.curY, vis.curZ);
          vis.group.rotation.y = -vis.heading;

          if (Math.hypot(vis.curX - prevX, vis.curZ - prevZ) > 0.04) {
            stampFootprint(vis.curX / CELL_SIZE_METERS, vis.curZ / CELL_SIZE_METERS, 2.2);
          }

          if (r.cargoResource && r.cargoAmount > 0) {
            vis.cargoBox.visible = true;
            const resDef = RESOURCES_BY_ID.get(r.cargoResource);
            if (resDef) {
              (vis.cargoBox.material as THREE.MeshStandardMaterial).color.set(resDef.color);
            }
          } else {
            vis.cargoBox.visible = false;
          }
        }

        for (const [id, vis] of roverVisuals.entries()) {
          if (!seenRobots.has(id)) {
            roverGroup.remove(vis.group);
            (vis.cargoBox.material as THREE.Material).dispose();
            roverVisuals.delete(id);
          }
        }

        // Interpolated outdoor EVA colonists
        const seenColonists = new Set<number>();
        for (const c of snap.colonists) {
          if (!c.alive || c.inShelterId !== null) continue;
          seenColonists.add(c.id);
          const wx = c.x * CELL_SIZE_METERS;
          const wz = c.y * CELL_SIZE_METERS;
          const h = terrain ? getHeightAt(terrain, Math.floor(c.x), Math.floor(c.y)) : 5;
          const wy = h * VOXEL_SIZE_METERS;

          let vis = colonistVisuals.get(c.id);
          if (!vis) {
            const g = new THREE.Group();
            const body = new THREE.Mesh(suitBodyGeo, suitMat);
            body.position.y = 0.42;
            body.castShadow = true;
            g.add(body);
            const head = new THREE.Mesh(suitHeadGeo, visorMat);
            head.position.y = 0.96;
            head.castShadow = true;
            g.add(head);
            const pack = new THREE.Mesh(suitPackGeo, packMat);
            pack.position.set(0, 0.5, -0.25);
            g.add(pack);
            g.position.set(wx, wy, wz);
            colonistGroup.add(g);
            vis = { group: g, curX: wx, curY: wy, curZ: wz };
            colonistVisuals.set(c.id, vis);
          }

          const lerpAlpha = Math.min(1, dt * 8);
          const prevX = vis.curX;
          const prevZ = vis.curZ;
          vis.curX += (wx - vis.curX) * lerpAlpha;
          vis.curY += (wy - vis.curY) * lerpAlpha;
          vis.curZ += (wz - vis.curZ) * lerpAlpha;
          const bob = Math.sin(now * 0.012 + c.id) * 0.05;
          vis.group.position.set(vis.curX, vis.curY + bob, vis.curZ);

          if (Math.hypot(vis.curX - prevX, vis.curZ - prevZ) > 0.03) {
            stampFootprint(vis.curX / CELL_SIZE_METERS, vis.curZ / CELL_SIZE_METERS, 1.4);
          }
        }

        for (const [id, vis] of colonistVisuals.entries()) {
          if (!seenColonists.has(id)) {
            colonistGroup.remove(vis.group);
            colonistVisuals.delete(id);
          }
        }

        // Build Ghost update
        if (st.buildModeDefId && st.hoverCell && terrain) {
          const def = BUILDINGS_BY_ID.get(st.buildModeDefId);
          if (def) {
            const [fw, fh] = def.footprint;
            const { x, y } = st.hoverCell;
            let valid = isFootprintInBounds(x, y, fw, fh);

            if (valid) {
              for (const b of snap.buildings) {
                const bDef = BUILDINGS_BY_ID.get(b.defId);
                const [bw, bh] = bDef?.footprint ?? [1, 1];
                if (x < b.x + bw && x + fw > b.x && y < b.y + bh && y + fh > b.y) {
                  valid = false;
                  break;
                }
              }
            }
            if (valid && def.requiredBiomes) {
              for (let dy = 0; dy < fh && valid; dy++) {
                for (let dx = 0; dx < fw; dx++) {
                  if (!def.requiredBiomes.includes(getBiomeAt(terrain, x + dx, y + dy))) {
                    valid = false;
                    break;
                  }
                }
              }
            }
            if (valid) {
              for (const [rk, amt] of Object.entries(def.cost)) {
                if ((snap.resources[rk as ResourceId] ?? 0) < (amt ?? 0)) {
                  valid = false;
                  break;
                }
              }
            }

            const baseH = getHeightAt(terrain, x, y) * VOXEL_SIZE_METERS;
            ghostMesh.scale.set(fw * CELL_SIZE_METERS, 2.2, fh * CELL_SIZE_METERS);
            ghostMesh.position.set(
              (x + fw / 2) * CELL_SIZE_METERS,
              baseH + 1.1,
              (y + fh / 2) * CELL_SIZE_METERS,
            );
            (ghostMesh.material as THREE.MeshBasicMaterial).color.setHex(valid ? 0x4ade80 : 0xf87171);
            ghostMesh.visible = true;
          }
        } else {
          ghostMesh.visible = false;
        }

        if (st.selectedBuildingId && terrain) {
          const sel = snap.buildings.find((b) => b.id === st.selectedBuildingId);
          if (sel) {
            const def = BUILDINGS_BY_ID.get(sel.defId);
            const [fw, fh] = def?.footprint ?? [1, 1];
            const baseH = getHeightAt(terrain, sel.x, sel.y) * VOXEL_SIZE_METERS;
            selectRing.scale.set(fw, fh, 1);
            selectRing.position.set(
              (sel.x + fw / 2) * CELL_SIZE_METERS,
              baseH + 0.12,
              (sel.y + fh / 2) * CELL_SIZE_METERS,
            );
            selectRing.visible = true;
          } else {
            selectRing.visible = false;
          }
        } else {
          selectRing.visible = false;
        }

        while (cursorGroup.children.length > 0) {
          const c = cursorGroup.children.pop() as THREE.Mesh;
          c.geometry.dispose();
          (c.material as THREE.Material).dispose();
        }
        for (const p of st.players) {
          if (p.id === st.playerId || p.cursorX === null || p.cursorY === null || !terrain) continue;
          const h = getHeightAt(terrain, p.cursorX, p.cursorY) * VOXEL_SIZE_METERS;
          const marker = new THREE.Mesh(
            new THREE.BoxGeometry(CELL_SIZE_METERS * 0.9, 0.25, CELL_SIZE_METERS * 0.9),
            new THREE.MeshBasicMaterial({
              color: PLAYER_HEX[p.color],
              transparent: true,
              opacity: 0.45,
            }),
          );
          marker.position.set(
            (p.cursorX + 0.5) * CELL_SIZE_METERS,
            h + 0.15,
            (p.cursorY + 0.5) * CELL_SIZE_METERS,
          );
          cursorGroup.add(marker);
        }

        while (pingGroup.children.length > 0) {
          const c = pingGroup.children.pop() as THREE.Mesh;
          c.geometry.dispose();
          (c.material as THREE.Material).dispose();
        }
        for (const ping of st.worldPings) {
          const age = (now - ping.createdAt) / 1000;
          if (age > 4 || !terrain) continue;
          const h = getHeightAt(terrain, ping.x, ping.y) * VOXEL_SIZE_METERS;
          const beacon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.55, 8, 8),
            new THREE.MeshBasicMaterial({
              color: PLAYER_HEX[ping.color],
              transparent: true,
              opacity: Math.max(0, 1 - age / 4) * 0.7,
            }),
          );
          beacon.position.set(
            (ping.x + 0.5) * CELL_SIZE_METERS,
            h + 4,
            (ping.y + 0.5) * CELL_SIZE_METERS,
          );
          pingGroup.add(beacon);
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
      worker.terminate();
      useColonyStore.getState().setCaptureThumbnail(null);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      for (const m of chunkMeshes.values()) m.geometry.dispose();
      chunkMat.dispose();
      fpTexture.dispose();
      roverBodyGeo.dispose();
      roverWheelGeo.dispose();
      roverCargoGeo.dispose();
      roverBodyMat.dispose();
      roverWheelMat.dispose();
      suitBodyGeo.dispose();
      suitHeadGeo.dispose();
      suitPackGeo.dispose();
      suitMat.dispose();
      visorMat.dispose();
      packMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) {
        el.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} className="canvas-stage" />;
}
