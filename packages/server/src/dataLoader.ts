import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  AchievementDefSchema,
  ArtifactDefSchema,
  BuildingDefSchema,
  ResourceDefSchema,
  RobotDefSchema,
  TechNodeSchema,
  WeatherDefSchema,
  type AchievementDef,
  type ArtifactDef,
  type BuildingDef,
  type ResourceDef,
  type RobotDef,
  type TechNode,
  type WeatherDef,
} from "@marscolony/shared";

export interface GameDataBundle {
  resources: ResourceDef[];
  buildings: BuildingDef[];
  robots: RobotDef[];
  weather: WeatherDef[];
  artifacts: ArtifactDef[];
  tech: TechNode[];
  achievements: AchievementDef[];
  locales: {
    en: Record<string, string>;
    ru: Record<string, string>;
  };
  buildingsById: Map<string, BuildingDef>;
  techById: Map<string, TechNode>;
  robotsById: Map<string, RobotDef>;
}

const LocaleSchema = z.record(z.string(), z.string().min(1));

export function resolveRepoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // packages/server/src or packages/server/dist -> ../../..
  return path.resolve(here, "..", "..", "..");
}

function readJson<T>(filePath: string, schema: z.ZodType<T>): T {
  const raw = fs.readFileSync(filePath, "utf8");
  return schema.parse(JSON.parse(raw));
}

export function loadGameData(dataDir = path.join(resolveRepoRoot(), "data")): GameDataBundle {
  const resources = readJson(path.join(dataDir, "resources.json"), z.array(ResourceDefSchema));
  const buildings = readJson(path.join(dataDir, "buildings.json"), z.array(BuildingDefSchema));
  const robots = readJson(path.join(dataDir, "robots.json"), z.array(RobotDefSchema));
  const weather = readJson(path.join(dataDir, "weather.json"), z.array(WeatherDefSchema));
  const artifacts = readJson(path.join(dataDir, "artifacts.json"), z.array(ArtifactDefSchema));
  const tech = readJson(path.join(dataDir, "tech.json"), z.array(TechNodeSchema));
  const achievements = readJson(
    path.join(dataDir, "achievements.json"),
    z.array(AchievementDefSchema),
  );
  const en = readJson(path.join(dataDir, "locales", "en.json"), LocaleSchema);
  const ru = readJson(path.join(dataDir, "locales", "ru.json"), LocaleSchema);

  const buildingsById = new Map(buildings.map((b) => [b.id, b]));
  const techById = new Map(tech.map((t) => [t.id, t]));
  const robotsById = new Map(robots.map((r) => [r.id, r]));

  validateCrossReferences({
    resources,
    buildings,
    robots,
    weather,
    artifacts,
    tech,
    achievements,
    locales: { en, ru },
    buildingsById,
    techById,
    robotsById,
  });

  return {
    resources,
    buildings,
    robots,
    weather,
    artifacts,
    tech,
    achievements,
    locales: { en, ru },
    buildingsById,
    techById,
    robotsById,
  };
}

function validateCrossReferences(bundle: GameDataBundle): void {
  // Check unique IDs
  if (bundle.buildingsById.size !== bundle.buildings.length) {
    throw new Error("Duplicate building ID in data/buildings.json");
  }
  if (bundle.techById.size !== bundle.tech.length) {
    throw new Error("Duplicate tech ID in data/tech.json");
  }
  if (bundle.robotsById.size !== bundle.robots.length) {
    throw new Error("Duplicate robot ID in data/robots.json");
  }

  // Validate building -> tech references
  for (const b of bundle.buildings) {
    if (b.requiredTech && !bundle.techById.has(b.requiredTech)) {
      throw new Error(`Building "${b.id}" references unknown tech "${b.requiredTech}"`);
    }
  }

  // Validate tech prereqs, unlocks, and DAG acyclicity
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const dfs = (id: string) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Cycle detected in tech tree at "${id}"`);
    }
    visiting.add(id);
    const node = bundle.techById.get(id);
    if (!node) throw new Error(`Unknown tech node "${id}"`);
    for (const prereq of node.prereqs) {
      if (!bundle.techById.has(prereq)) {
        throw new Error(`Tech "${id}" references unknown prerequisite "${prereq}"`);
      }
      dfs(prereq);
    }
    visiting.delete(id);
    visited.add(id);
  };

  for (const node of bundle.tech) {
    dfs(node.id);
    if (node.effect.unlockBuilding && !bundle.buildingsById.has(node.effect.unlockBuilding)) {
      throw new Error(
        `Tech "${node.id}" unlocks unknown building "${node.effect.unlockBuilding}"`,
      );
    }
    if (node.effect.unlockRobot && !bundle.robotsById.has(node.effect.unlockRobot)) {
      throw new Error(`Tech "${node.id}" unlocks unknown robot "${node.effect.unlockRobot}"`);
    }
  }

  // Validate locale parity
  const enKeys = new Set(Object.keys(bundle.locales.en));
  const ruKeys = new Set(Object.keys(bundle.locales.ru));
  for (const key of enKeys) {
    if (!ruKeys.has(key)) {
      throw new Error(`Locale key "${key}" missing in ru.json`);
    }
  }
  for (const key of ruKeys) {
    if (!enKeys.has(key)) {
      throw new Error(`Locale key "${key}" missing in en.json`);
    }
  }
}
