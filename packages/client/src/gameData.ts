import achievementsRaw from "../../../data/achievements.json";
import artifactsRaw from "../../../data/artifacts.json";
import buildingsRaw from "../../../data/buildings.json";
import resourcesRaw from "../../../data/resources.json";
import robotsRaw from "../../../data/robots.json";
import techRaw from "../../../data/tech.json";
import weatherRaw from "../../../data/weather.json";
import type {
  AchievementDef,
  ArtifactDef,
  BuildingDef,
  ResourceDef,
  RobotDef,
  TechNode,
  WeatherDef,
} from "@marscolony/shared";

export const BUILDINGS = buildingsRaw as BuildingDef[];
export const RESOURCES = resourcesRaw as ResourceDef[];
export const ROBOTS = robotsRaw as RobotDef[];
export const TECH_NODES = techRaw as TechNode[];
export const WEATHER_DEFS = weatherRaw as WeatherDef[];
export const ARTIFACTS = artifactsRaw as ArtifactDef[];
export const ACHIEVEMENTS = achievementsRaw as AchievementDef[];

export const BUILDINGS_BY_ID = new Map<string, BuildingDef>(BUILDINGS.map((b) => [b.id, b]));
export const RESOURCES_BY_ID = new Map<string, ResourceDef>(RESOURCES.map((r) => [r.id, r]));
export const ROBOTS_BY_ID = new Map<string, RobotDef>(ROBOTS.map((r) => [r.id, r]));
export const TECH_BY_ID = new Map<string, TechNode>(TECH_NODES.map((t) => [t.id, t]));
export const WEATHER_BY_ID = new Map<string, WeatherDef>(WEATHER_DEFS.map((w) => [w.id, w]));
export const ARTIFACTS_BY_ID = new Map<string, ArtifactDef>(ARTIFACTS.map((a) => [a.id, a]));
export const ACHIEVEMENTS_BY_ID = new Map<string, AchievementDef>(ACHIEVEMENTS.map((a) => [a.id, a]));
