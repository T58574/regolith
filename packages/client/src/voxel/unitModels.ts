import * as THREE from "three";
import type { ColonistRole } from "@marscolony/shared";

const ROLE_STRIPE_HEX: Record<ColonistRole, number> = {
  engineer: 0xe06c3a,
  botanist: 0x34d399,
  scientist: 0x38bdf8,
  medic: 0xf87171,
  pilot: 0xfacc15,
  worker: 0x94a3b8,
};

export interface ArticulatedColonistRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  head: THREE.Group;
  roleStripeMat: THREE.MeshStandardMaterial;
  walkPhase: number;
}

export interface DetailedRobotRig {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Mesh[];
  cargoBox: THREE.Mesh;
  beaconMat: THREE.MeshStandardMaterial;
  extraRotator?: THREE.Object3D;
  wheelAngle: number;
}

// Shared geometries/materials for articulated EVA astronauts
const sharedSuitWhite = new THREE.MeshStandardMaterial({ color: 0xedf2f7, roughness: 0.55, metalness: 0.08 });
const sharedSuitJoint = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.15 });
const sharedBootMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.1 });
const sharedVisorGold = new THREE.MeshStandardMaterial({
  color: 0xf5b841,
  roughness: 0.14,
  metalness: 0.88,
});
const sharedPackMat = new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.5, metalness: 0.2 });
const sharedTankCyan = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.3 });
const sharedHeadlamp = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xfff3c4,
  emissiveIntensity: 2.2,
});
const sharedChestLed = new THREE.MeshStandardMaterial({
  color: 0x4ade80,
  emissive: 0x4ade80,
  emissiveIntensity: 1.8,
});

/**
 * Creates a detailed, articulated ~1.85m EVA Mars astronaut with arms, legs, boots,
 * PLSS backpack + antenna, gold reflective visor, headlamp, and role-colored stripes.
 */
export function createColonistRig(role: ColonistRole): ArticulatedColonistRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const roleStripeMat = new THREE.MeshStandardMaterial({
    color: ROLE_STRIPE_HEX[role] ?? 0x94a3b8,
    roughness: 0.45,
    metalness: 0.15,
  });

  // Pelvis / belt
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.28), sharedSuitJoint);
  pelvis.position.set(0, 0.74, 0);
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);

  // Upper torso (pressurized hard upper torso)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.32), sharedSuitWhite);
  torso.position.set(0, 1.08, 0);
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Role shoulder stripes + collar ring
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.08, 10), roleStripeMat);
  collar.position.set(0, 1.37, 0);
  bodyPivot.add(collar);

  // Chest DCM telemetry control module + glowing LED
  const chestBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.1), sharedSuitJoint);
  chestBox.position.set(0, 1.12, 0.19);
  bodyPivot.add(chestBox);
  const chestLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.03), sharedChestLed);
  chestLed.position.set(0.05, 1.15, 0.24);
  bodyPivot.add(chestLed);

  // PLSS Life-Support Backpack + twin O2 bottles + whip antenna
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.5, 0.22), sharedPackMat);
  pack.position.set(0, 1.12, -0.25);
  pack.castShadow = true;
  bodyPivot.add(pack);

  const tankGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.36, 8);
  const tankL = new THREE.Mesh(tankGeo, sharedTankCyan);
  tankL.position.set(-0.1, 1.1, -0.37);
  bodyPivot.add(tankL);
  const tankR = new THREE.Mesh(tankGeo, sharedTankCyan);
  tankR.position.set(0.1, 1.1, -0.37);
  bodyPivot.add(tankR);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.45, 5), sharedSuitJoint);
  antenna.position.set(0.14, 1.56, -0.28);
  bodyPivot.add(antenna);

  // Articulated EVA Helmet + Gold Reflective Visor + Headlamp
  const head = new THREE.Group();
  head.position.set(0, 1.4, 0);
  const helmetShell = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), sharedSuitWhite);
  helmetShell.position.set(0, 0.18, 0);
  helmetShell.castShadow = true;
  head.add(helmetShell);

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.25, Math.PI * 0.48), sharedVisorGold);
  visor.position.set(0, 0.18, 0.055);
  visor.rotation.y = Math.PI / 2;
  head.add(visor);

  const visorBox = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.16, 0.12), sharedVisorGold);
  visorBox.position.set(0, 0.19, 0.155);
  head.add(visorBox);

  const headlamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.06), sharedHeadlamp);
  headlamp.position.set(0.14, 0.32, 0.14);
  head.add(headlamp);
  bodyPivot.add(head);

  // Articulated Legs (thigh + knee cuff + shin + ridged Mars boot)
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.13, 0.68, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.32, 0.19), sharedSuitWhite);
    thigh.position.set(0, -0.16, 0);
    thigh.castShadow = true;
    leg.add(thigh);

    const knee = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.2), sharedSuitJoint);
    knee.position.set(0, -0.34, 0);
    leg.add(knee);

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.18), sharedSuitWhite);
    shin.position.set(0, -0.49, 0);
    shin.castShadow = true;
    leg.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.28), sharedBootMat);
    boot.position.set(0, -0.62, 0.04);
    boot.castShadow = true;
    leg.add(boot);
    return leg;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyPivot.add(leftLeg, rightLeg);

  // Articulated Arms (shoulder pad + upper arm + forearm cuff + glove)
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.31, 1.28, 0);
    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.18), roleStripeMat);
    shoulder.position.set(0, -0.04, 0);
    arm.add(shoulder);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.15), sharedSuitWhite);
    upper.position.set(0, -0.22, 0);
    upper.castShadow = true;
    arm.add(upper);

    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.16), sharedSuitJoint);
    cuff.position.set(0, -0.36, 0);
    arm.add(cuff);

    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.18, 0.14), sharedBootMat);
    glove.position.set(0, -0.48, 0.02);
    arm.add(glove);
    return arm;
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  bodyPivot.add(leftArm, rightArm);

  return {
    root,
    bodyPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    head,
    roleStripeMat,
    walkPhase: 0,
  };
}

export function updateColonistRoleColor(rig: ArticulatedColonistRig, role: ColonistRole): void {
  rig.roleStripeMat.color.setHex(ROLE_STRIPE_HEX[role] ?? 0x94a3b8);
}

export function animateColonistRig(
  rig: ArticulatedColonistRig,
  isMoving: boolean,
  isWorking: boolean,
  dt: number,
  timeSec: number,
): void {
  if (isMoving) {
    rig.walkPhase += dt * 9.5;
    const swing = Math.sin(rig.walkPhase) * 0.65;
    rig.leftLeg.rotation.x = swing;
    rig.rightLeg.rotation.x = -swing;
    rig.leftArm.rotation.x = -swing * 0.85;
    rig.rightArm.rotation.x = swing * 0.85;
    rig.bodyPivot.position.y = Math.abs(Math.sin(rig.walkPhase)) * 0.08;
    rig.head.rotation.y = Math.sin(rig.walkPhase * 0.5) * 0.12;
  } else if (isWorking) {
    rig.leftLeg.rotation.x *= 0.85;
    rig.rightLeg.rotation.x *= 0.85;
    rig.leftArm.rotation.x = -0.65 + Math.sin(timeSec * 4.2) * 0.18;
    rig.rightArm.rotation.x = -0.75 + Math.cos(timeSec * 4.2) * 0.18;
    rig.bodyPivot.position.y = 0;
    rig.head.rotation.y = Math.sin(timeSec * 1.6) * 0.25;
  } else {
    rig.leftLeg.rotation.x *= 0.85;
    rig.rightLeg.rotation.x *= 0.85;
    rig.leftArm.rotation.x *= 0.85;
    rig.rightArm.rotation.x *= 0.85;
    rig.bodyPivot.position.y = 0;
    rig.head.rotation.y = Math.sin(timeSec * 0.9) * 0.1;
  }
}

// Shared materials for NASA-style 6-wheel Mars rovers
const roverHullWhite = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.42, metalness: 0.28 });
const roverHullOrange = new THREE.MeshStandardMaterial({ color: 0xe06c3a, roughness: 0.48, metalness: 0.2 });
const roverFoilGold = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.26, metalness: 0.78 });
const roverFrameDark = new THREE.MeshStandardMaterial({ color: 0x2a313c, roughness: 0.65, metalness: 0.45 });
const roverTireMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.9, metalness: 0.12 });
const roverHubMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 });
const roverHeadlightMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xe0f7ff,
  emissiveIntensity: 2.5,
});
const roverCyanMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x38bdf8,
  emissiveIntensity: 2.0,
});

/**
 * Builds a detailed 6-wheel NASA/Perseverance-style Mars rover or specialized robot
 * (oriented facing +Z in local space so heading aligns smoothly along surface tangent).
 */
export function createRobotRig(defId: string): DetailedRobotRig {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const wheels: THREE.Mesh[] = [];
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
  });

  if (defId === "humanoid_ai") {
    // Sleek titanium bipedal AI android
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, 0.36), roverHullWhite);
    body.position.set(0, 1.12, 0);
    body.castShadow = true;
    chassis.add(body);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.34), roverFrameDark);
    head.position.set(0, 1.66, 0);
    chassis.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), roverCyanMat);
    visor.position.set(0, 1.68, 0.16);
    chassis.add(visor);

    for (const sx of [-0.16, 0.16]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.76, 0.18), roverFrameDark);
      leg.position.set(sx, 0.38, 0);
      leg.castShadow = true;
      chassis.add(leg);
    }

    const cargoBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.42, 0.42),
      new THREE.MeshStandardMaterial({ color: 0xe07a5f, roughness: 0.65 }),
    );
    cargoBox.position.set(0, 1.12, -0.4);
    cargoBox.visible = false;
    chassis.add(cargoBox);

    return { root, chassis, wheels, cargoBox, beaconMat, wheelAngle: 0 };
  }

  const isHeavy = defId === "heavy_transporter";
  const isMining = defId === "mining_rover";
  const isEngineer = defId === "engineer_bot";
  const isMk2 = defId === "rover_mk2";

  const scale = isHeavy ? 1.28 : isMk2 ? 1.08 : 1.0;
  chassis.scale.setScalar(scale);

  // Rocker-bogie 6-wheel suspension (3 axles x 2 sides)
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.2, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.23, 8);
  hubGeo.rotateZ(Math.PI / 2);

  const zOffsets = [-0.66, 0, 0.66];
  for (const side of [-1, 1] as const) {
    // Rocker-bogie horizontal suspension strut
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.44), roverFrameDark);
    strut.position.set(side * 0.54, 0.34, 0);
    chassis.add(strut);

    for (const zo of zOffsets) {
      const wheel = new THREE.Mesh(wheelGeo, roverTireMat);
      wheel.position.set(side * 0.64, 0.24, zo);
      wheel.castShadow = true;
      const hub = new THREE.Mesh(hubGeo, roverHubMat);
      wheel.add(hub);
      chassis.add(wheel);
      wheels.push(wheel);
    }
  }

  // Lower armored skid frame
  const underFrame = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.18, 1.62), roverFrameDark);
  underFrame.position.set(0, 0.36, 0);
  underFrame.castShadow = true;
  chassis.add(underFrame);

  // Sloped aerospace body shell + gold thermal foil side panels
  const primaryMat = isMining ? roverHullOrange : isEngineer ? roverFoilGold : roverHullWhite;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.32, 1.15), primaryMat);
  body.position.set(0, 0.6, 0.14);
  body.castShadow = true;
  chassis.add(body);

  const foilL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.9), roverFoilGold);
  foilL.position.set(-0.47, 0.58, 0.14);
  const foilR = foilL.clone();
  foilR.position.x = 0.47;
  chassis.add(foilL, foilR);

  // Rear RTG nuclear battery fins
  const rtg = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.28, 0.42), roverFrameDark);
  rtg.position.set(0, 0.64, -0.62);
  rtg.rotation.x = 0.25;
  chassis.add(rtg);

  // Front bumper + twin glowing LED headlights
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 0.14), roverFrameDark);
  bumper.position.set(0, 0.42, 0.84);
  chassis.add(bumper);

  for (const hx of [-0.34, 0.34]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.06), roverHeadlightMat);
    light.position.set(hx, 0.56, 0.74);
    chassis.add(light);
  }

  // Mast stereo NavCam head + High-gain dish + Amber warning beacon
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.58, 6), roverHubMat);
  mast.position.set(0.24, 1.02, 0.46);
  chassis.add(mast);

  const camHead = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.16), roverHullWhite);
  camHead.position.set(0.24, 1.32, 0.48);
  chassis.add(camHead);

  const camLens = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.05), roverCyanMat);
  camLens.position.set(0.24, 1.32, 0.57);
  chassis.add(camLens);

  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.04, 0.08, 10), roverHullWhite);
  dish.position.set(-0.28, 0.96, 0.34);
  dish.rotation.x = 0.45;
  chassis.add(dish);

  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), beaconMat);
  beacon.position.set(0, 0.82, 0.52);
  chassis.add(beacon);

  // Specialized front attachment for mining_rover or engineer_bot
  let extraRotator: THREE.Object3D | undefined;
  if (isMining) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.96, 8), roverHullOrange);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, 0.36, 1.05);
    chassis.add(drum);
    extraRotator = drum;
  } else if (isEngineer) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.65), roverFrameDark);
    arm.position.set(-0.25, 0.75, 0.92);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), roverCyanMat);
    tip.position.set(0, 0, 0.34);
    arm.add(tip);
    chassis.add(arm);
  }

  // Rear flatbed cargo crate
  const cargoBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.44, 0.58),
    new THREE.MeshStandardMaterial({ color: 0xe07a5f, roughness: 0.62 }),
  );
  cargoBox.position.set(0, 0.98, -0.2);
  cargoBox.castShadow = true;
  cargoBox.visible = false;
  chassis.add(cargoBox);

  return {
    root,
    chassis,
    wheels,
    cargoBox,
    beaconMat,
    extraRotator,
    wheelAngle: 0,
  };
}

export function animateRobotRig(
  rig: DetailedRobotRig,
  moveSpeed: number,
  timeSec: number,
): void {
  if (moveSpeed > 0.01) {
    rig.wheelAngle += moveSpeed * 0.65;
    for (const w of rig.wheels) {
      w.rotation.x = rig.wheelAngle;
    }
    if (rig.extraRotator) {
      rig.extraRotator.rotation.x = rig.wheelAngle * 1.4;
    }
  }
  const blink = Math.sin(timeSec * 5.2) > 0.25 ? 2.4 : 0.35;
  rig.beaconMat.emissiveIntensity = blink;
}
