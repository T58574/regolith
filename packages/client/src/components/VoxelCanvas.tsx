import { useEffect, useRef, type ReactElement } from "react";
import * as THREE from "three";
import { useColonyStore } from "../store.js";

/**
 * M0 Voxel Diorama Preview: verifies WebGL2 + Three.js directional shadows,
 * Mars ochre palette, and 60 FPS loop decoupled from React HUD state.
 */
export function VoxelCanvas(): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#2b1c15");
    scene.fog = new THREE.FogExp2("#382319", 0.018);

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 200);
    camera.position.set(16, 14, 16);
    camera.lookAt(0, 1.5, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const ambient = new THREE.HemisphereLight("#d8a378", "#3a2218", 0.65);
    scene.add(ambient);

    const sun = new THREE.DirectionalLight("#ffd9b3", 1.8);
    sun.position.set(22, 18, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    // Voxel Mars pad (instanced 0.5m voxels)
    const voxelGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const palette = [
      new THREE.Color("#cc9165"),
      new THREE.Color("#b4764f"),
      new THREE.Color("#996042"),
      new THREE.Color("#523021"),
      new THREE.Color("#b3d4e6"),
    ];

    const gridRadius = 18;
    const count = (gridRadius * 2 + 1) ** 2;
    const terrainMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.04 });
    const terrainMesh = new THREE.InstancedMesh(voxelGeo, terrainMat, count);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = true;

    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let gx = -gridRadius; gx <= gridRadius; gx++) {
      for (let gz = -gridRadius; gz <= gridRadius; gz++) {
        const dist = Math.hypot(gx, gz);
        const rim = Math.abs(dist - 12) < 2.2 ? 0.5 : 0;
        const height = dist < 5 ? 0 : rim + (((gx * 37 + gz * 17) & 3) === 0 ? 0.25 : 0);
        dummy.position.set(gx * 0.5, height * 0.5, gz * 0.5);
        dummy.scale.set(1, 1 + height, 1);
        dummy.updateMatrix();
        terrainMesh.setMatrixAt(idx, dummy.matrix);

        const isIce = gx > 8 && gz < -6 && dist < 15;
        const color = isIce ? palette[4]! : palette[Math.abs(gx * 7 + gz * 13) % 4]!;
        terrainMesh.setColorAt(idx, color);
        idx++;
      }
    }
    terrainMesh.instanceMatrix.needsUpdate = true;
    if (terrainMesh.instanceColor) terrainMesh.instanceColor.needsUpdate = true;
    scene.add(terrainMesh);

    // Voxel silhouette for Shuttle Hope at origin
    const hopeGroup = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: "#d7dce2", roughness: 0.45, metalness: 0.35 });
    const trimMat = new THREE.MeshStandardMaterial({ color: "#e07a5f", roughness: 0.6 });
    const legMat = new THREE.MeshStandardMaterial({ color: "#3d3f44", roughness: 0.8 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.0, 2.5), hullMat);
    body.position.y = 1.75;
    body.castShadow = true;
    hopeGroup.add(body);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.5), trimMat);
    nose.position.y = 3.25;
    nose.castShadow = true;
    hopeGroup.add(nose);

    for (const [lx, lz] of [
      [-1.3, -1.3],
      [1.3, -1.3],
      [-1.3, 1.3],
      [1.3, 1.3],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.0, 0.4), legMat);
      leg.position.set(lx!, 0.75, lz!);
      leg.castShadow = true;
      hopeGroup.add(leg);
    }
    scene.add(hopeGroup);

    const onResize = () => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener("resize", onResize);

    let rafId = 0;
    let angle = 0;
    let frames = 0;
    let lastFpsAt = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      angle += 0.0025;
      camera.position.x = Math.cos(angle) * 20;
      camera.position.z = Math.sin(angle) * 20;
      camera.lookAt(0, 1.5, 0);
      renderer.render(scene, camera);

      frames++;
      if (now - lastFpsAt >= 500) {
        const fps = Math.round((frames * 1000) / (now - lastFpsAt));
        useColonyStore.getState().setClientFps(fps);
        frames = 0;
        lastFpsAt = now;
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      voxelGeo.dispose();
      terrainMat.dispose();
      hullMat.dispose();
      trimMat.dispose();
      legMat.dispose();
      if (renderer.domElement.parentNode === el) {
        el.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} className="canvas-stage" />;
}
