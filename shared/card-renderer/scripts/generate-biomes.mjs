import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../../../assets/card-renderer/biomes');

const X_RIGHT_BY_VARIANT = {
  ZERO: 107.1,
  SMALL: 107.1,
  MID: 132.3,
  BIG: 157.5,
};

const GRADIENT_STOPS = {
  FOREST: [
    { offset: '0%', color: '#6b8836', opacity: '0.93' },
    { offset: '42%', color: '#84a243', opacity: '0.94' },
    { offset: '75%', color: '#9fb852', opacity: '0.95' },
    { offset: '100%', color: '#b3c45d', opacity: '0.96' },
  ],
  MOUNTAIN: [
    { offset: '0%', color: '#945a35', opacity: '0.93' },
    { offset: '42%', color: '#b47144', opacity: '0.94' },
    { offset: '75%', color: '#c9834e', opacity: '0.95' },
    { offset: '100%', color: '#d89157', opacity: '0.96' },
  ],
  OCEAN: [
    { offset: '0%', color: '#3d5b88', opacity: '0.93' },
    { offset: '42%', color: '#4e72a3', opacity: '0.94' },
    { offset: '75%', color: '#5f85b4', opacity: '0.95' },
    { offset: '100%', color: '#6d96c3', opacity: '0.96' },
  ],
  ZERO: [
    { offset: '0%', color: '#5e646a', opacity: '0.68' },
    { offset: '55%', color: '#888e94', opacity: '0.66' },
    { offset: '100%', color: '#b4b8bc', opacity: '0.68' },
  ],
};

function fmt(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function buildPath(biome, xRight) {
  const xr = fmt(xRight);
  if (biome === 'FOREST') {
    const xArc = fmt(xRight - 24);
    const xCorner = fmt(xRight - 5);
    return `M 33 25 C 39 14, 49 7, 63 7 L ${xArc} 7 A 24 24 0 0 1 ${xr} 31 L ${xr} 69 Q ${xr} 74, ${xCorner} 74 L 49 74 C 54 66, 56 57, 55 48 C 53 38, 45 29, 33 25 Z`;
  }
  if (biome === 'MOUNTAIN') {
    const xCorner = fmt(xRight - 7);
    return `M 46 7.5 L ${xCorner} 7.5 A 7 7 0 0 1 ${xr} 14.5 L ${xr} 66.5 A 7 7 0 0 1 ${xCorner} 73.5 L 46 73.5 C 54 61, 56 51, 56 40.5 C 56 30, 54 20, 46 7.5 Z`;
  }
  if (biome === 'OCEAN') {
    const xArc = fmt(xRight - 24);
    const xCorner = fmt(xRight - 5);
    return `M 49 7 L ${xCorner} 7 Q ${xr} 7, ${xr} 12 L ${xr} 50 A 24 24 0 0 1 ${xArc} 74 L 63 74 C 49 74, 39 67, 33 56 C 45 52, 53 43, 55 33 C 56 24, 54 15, 49 7 Z`;
  }
  throw new Error(`Unknown biome: ${biome}`);
}

function buildSvg(biome, variant) {
  const xRight = X_RIGHT_BY_VARIANT[variant];
  const d = buildPath(biome, xRight);
  const key = `${biome.toLowerCase()}-${variant.toLowerCase()}`;
  const gradId = `bg-${key}`;
  const sheenId = `sh-${key}`;
  const clipId = `cp-${key}`;
  const stops = variant === 'ZERO' ? GRADIENT_STOPS.ZERO : GRADIENT_STOPS[biome];

  const stopLines = stops
    .map((s) => `      <stop offset="${s.offset}" stop-color="${s.color}" stop-opacity="${s.opacity}"/>`)
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="199" height="81" viewBox="0 0 199 81" preserveAspectRatio="xMidYMid meet">
  <defs>
    <linearGradient id="${gradId}" x1="36" y1="0" x2="${fmt(xRight)}" y2="0" gradientUnits="userSpaceOnUse">
${stopLines}
    </linearGradient>
    <linearGradient id="${sheenId}" x1="0" y1="7" x2="0" y2="74" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.16"/>
      <stop offset="18%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="82%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.10"/>
    </linearGradient>
    <clipPath id="${clipId}">
      <path d="${d}"/>
    </clipPath>
  </defs>
  <path d="${d}" fill="url(#${gradId})"/>
  <path d="${d}" fill="url(#${sheenId})"/>
  <path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.4" clip-path="url(#${clipId})"/>
</svg>
`;
}

mkdirSync(OUT_DIR, { recursive: true });

let count = 0;
for (const biome of ['FOREST', 'MOUNTAIN', 'OCEAN']) {
  for (const variant of ['ZERO', 'SMALL', 'MID', 'BIG']) {
    const filename = `ALT_COMPONENT_${biome}_${variant}.svg`;
    const svg = buildSvg(biome, variant);
    writeFileSync(resolve(OUT_DIR, filename), svg, 'utf8');
    count += 1;
  }
}

console.log(`Generated ${count} biome SVGs in ${OUT_DIR}`);
