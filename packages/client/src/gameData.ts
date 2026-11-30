import buildingsRaw from "../../../data/buildings.json";
import resourcesRaw from "../../../data/resources.json";
import robotsRaw from "../../../data/robots.json";
import type { BuildingDef, ResourceDef, RobotDef } from "@marscolony/shared";

export const BUILDINGS = buildingsRaw as BuildingDef[];
export const RESOURCES = resourcesRaw as ResourceDef[];
export const ROBOTS = robotsRaw as RobotDef[];

export const BUILDINGS_BY_ID = new Map<string, BuildingDef>(BUILDINGS.map((b) => [b.id, b]));
export const RESOURCES_BY_ID = new Map<string, ResourceDef>(RESOURCES.map((r) => [r.id, r]));
export const ROBOTS_BY_ID = new Map<string, RobotDef>(ROBOTS.map((r) => [r.id, r]));
