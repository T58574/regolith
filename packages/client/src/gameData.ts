import buildingsRaw from "../../../data/buildings.json";
import resourcesRaw from "../../../data/resources.json";
import type { BuildingDef, ResourceDef } from "@marscolony/shared";

export const BUILDINGS = buildingsRaw as BuildingDef[];
export const RESOURCES = resourcesRaw as ResourceDef[];

export const BUILDINGS_BY_ID = new Map<string, BuildingDef>(BUILDINGS.map((b) => [b.id, b]));
export const RESOURCES_BY_ID = new Map<string, ResourceDef>(RESOURCES.map((r) => [r.id, r]));
