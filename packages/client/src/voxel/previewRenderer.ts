import * as THREE from "three";
import type { BuildingDef } from "@marscolony/shared";
import { createVoxelMicroTexture, getHighResBuildingGeos } from "./highResBuildings.js";

const THUMB_CACHE = new Map<string, string>();
let renderedAll = false;

/**
 * Renders crisp isometric 3D thumbnails of every building's real 0.25m high-res voxel model
 * using a single short-lived offscreen WebGLRenderer (disposed right after batch render).
 */
export function renderAllBuildingThumbnails(buildings: readonly BuildingDef[]): Map<string, string> {
  if (renderedAll && THUMB_CACHE.size > 0) return THUMB_CACHE;

  try {
    const width = 160;
    const height = 112;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xffdfb8, 0x263244, 0.95);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe6cc, 1.9);
    key.position.set(12, 18, 14);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x5eead4, 0.65);
    rim.position.set(-12, 8, -10);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.2, 120);
    const microTex = createVoxelMicroTexture();
    const solidMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: microTex,
      roughness: 0.72,
      metalness: 0.14,
    });
    const emissiveMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });

    const holder = new THREE.Group();
    scene.add(holder);

    for (const def of buildings) {
      if (THUMB_CACHE.has(def.id)) continue;
      holder.clear();

      const geos = getHighResBuildingGeos(def.id, def.footprint, 1);
      const solidMesh = new THREE.Mesh(geos.solid, solidMat);
      holder.add(solidMesh);
      if (geos.emissive) {
        const emMesh = new THREE.Mesh(geos.emissive, emissiveMat);
        holder.add(emMesh);
      }

      const box = new THREE.Box3().setFromObject(holder);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 2.2);
      const dist = maxDim * 1.95;
      camera.position.set(
        center.x + dist * 0.76,
        center.y + dist * 0.62,
        center.z + dist * 0.82,
      );
      camera.lookAt(center.x, center.y - size.y * 0.05, center.z);

      renderer.clear();
      renderer.render(scene, camera);
      THUMB_CACHE.set(def.id, renderer.domElement.toDataURL("image/png"));
    }

    solidMat.dispose();
    emissiveMat.dispose();
    microTex.dispose();
    renderer.dispose();
    renderedAll = true;
  } catch {
    // Headless/non-WebGL environment fallback
  }

  return THUMB_CACHE;
}

export function getBuildingThumbnail(defId: string): string | undefined {
  return THUMB_CACHE.get(defId);
}
