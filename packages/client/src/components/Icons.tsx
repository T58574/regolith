import type { ReactElement } from "react";
import type { ResourceId } from "@marscolony/shared";

interface IconProps {
  size?: number;
}

export const RESOURCE_COLORS: Record<ResourceId, string> = {
  oxygen: "#38bdf8",
  water: "#60a5fa",
  food: "#4ade80",
  regolith: "#e07b4a",
  ice: "#bae6fd",
  iron: "#94a3b8",
  silicon: "#a78bfa",
  aluminum: "#cbd5e1",
  rare_ore: "#f472b6",
  rare_metals: "#fb7185",
  electronics: "#facc15",
  fuel: "#fb923c",
  nitrogen: "#818cf8",
};

export function IconSun({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
    </svg>
  );
}

export function IconMoon({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </svg>
  );
}

export function IconNetwork({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <circle cx="12" cy="5" r="2.5" />
      <circle cx="5" cy="18" r="2.5" />
      <circle cx="19" cy="18" r="2.5" />
      <path d="M12 7.5v4.5M12 12l-5.2 4M12 12l5.2 4" />
    </svg>
  );
}

export function IconPulse({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />
    </svg>
  );
}

export function IconBolt({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M13 2L4 14h7l-1 8 10-12h-7l0-8Z" />
    </svg>
  );
}

export function IconHammer({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M14 4l6 6-2 2-6-6 2-2ZM4 20l9-9" />
    </svg>
  );
}

export function IconUsers({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <circle cx="16.5" cy="9" r="2.5" />
      <path d="M15.5 14.5a4.5 4.5 0 0 1 5 4.5" />
    </svg>
  );
}

export function IconRobot({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <rect x="5" y="7" width="14" height="10" rx="2" />
      <path d="M12 3v4M9 12h.01M15 12h.01M7 20h10" />
    </svg>
  );
}

export function IconSave({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M5 4h11l3 3v13H5V4Z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </svg>
  );
}

export function IconUndo({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

export function IconTrash({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />
    </svg>
  );
}

export function IconArrowUp({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

export function IconGlobe({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3.5 9h17M3.5 15h17" />
    </svg>
  );
}

export function IconHome({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M3 11l9-7 9 7" />
      <path d="M6 10v10h12V10" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

export function IconChevronDown({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function IconChevronUp({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

export function IconClose({ size = 16 }: IconProps): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.6">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

interface ResourceIconProps {
  id: ResourceId;
  size?: number;
}

export function ResourceIcon({ id, size = 14 }: ResourceIconProps): ReactElement {
  const color = RESOURCE_COLORS[id] ?? "#94a3b8";
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    stroke: "currentColor",
    fill: "none",
    strokeWidth: "1.6",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    style: { color, flexShrink: 0 },
  };

  switch (id) {
    case "oxygen":
      return (
        <svg {...common}>
          <circle cx="8.5" cy="12" r="4.5" />
          <circle cx="16.5" cy="12" r="4.5" />
          <path d="M12.5 10.5h.1M12.5 13.5h.1" />
        </svg>
      );
    case "water":
      return (
        <svg {...common}>
          <path d="M12 3.2C12 3.2 6 10.2 6 14.5a6 6 0 0 0 12 0C18 10.2 12 3.2 12 3.2Z" />
          <path d="M9.5 15.2a2.5 2.5 0 0 0 2.5 2.3" />
        </svg>
      );
    case "food":
      return (
        <svg {...common}>
          <path d="M12 20v-8" />
          <path d="M12 12C12 7.5 15.5 4.5 20 4.5c0 4.5-3 7.5-8 7.5Z" />
          <path d="M12 14C12 10.2 8.8 7.5 4.5 7.5c0 4 2.8 6.5 7.5 6.5Z" />
        </svg>
      );
    case "regolith":
      return (
        <svg {...common}>
          <path d="M3 18l5-8 4 5 3-4 6 7H3Z" />
          <path d="M7 18h10" />
        </svg>
      );
    case "ice":
      return (
        <svg {...common}>
          <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
          <path d="M10 5l2 2 2-2M10 19l2-2 2 2" />
        </svg>
      );
    case "iron":
      return (
        <svg {...common}>
          <path d="M4 17l2.5-9h11L20 17H4Z" />
          <path d="M8.5 8l-1 9M15.5 8l1 9" />
        </svg>
      );
    case "silicon":
      return (
        <svg {...common}>
          <polygon points="12 3 20 7.5 20 16.5 12 21 4 16.5 4 7.5" />
          <path d="M12 3v18M4 7.5l16 9M20 7.5l-16 9" />
        </svg>
      );
    case "aluminum":
      return (
        <svg {...common}>
          <path d="M5 6h14M5 18h14M8 6v12M16 6v12M8 12h8" />
        </svg>
      );
    case "rare_ore":
      return (
        <svg {...common}>
          <polygon points="12 3 19 9 16 20 8 20 5 9" />
          <path d="M12 3l-2 8 2 9M12 3l2 8-2 9M5 9h14" />
        </svg>
      );
    case "rare_metals":
      return (
        <svg {...common}>
          <polygon points="12 3 21 12 12 21 3 12" />
          <polygon points="12 7.5 16.5 12 12 16.5 7.5 12" />
        </svg>
      );
    case "electronics":
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="1" />
          <rect x="10" y="10" width="4" height="4" />
          <path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" />
        </svg>
      );
    case "fuel":
      return (
        <svg {...common}>
          <path d="M7 6h10v14H7V6Z" />
          <path d="M9 6V4h6v2" />
          <path d="M12 10.5c1.5 1.8 2.2 2.8 2.2 4a2.2 2.2 0 1 1-4.4 0c0-1.2.7-2.2 2.2-4Z" />
        </svg>
      );
    case "nitrogen":
      return (
        <svg {...common}>
          <rect x="7" y="6" width="10" height="14" rx="4" />
          <path d="M10 3h4M12 3v3M9.5 11.5h5M9.5 14.5h5" />
        </svg>
      );
  }
}
