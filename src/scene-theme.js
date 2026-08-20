import * as THREE from 'three';
import { readThemeToken } from './themes.js';

/**
 * Resolved scene appearance for the active theme.
 *
 * Every value is read from a `--scene-*` custom property so the 3D canvas and
 * the surrounding UI stay described in exactly one place: `styles.css`.
 */
const SCENE_TOKENS = {
  bg: ['--scene-bg', '#ded3bf'],
  ground: ['--scene-ground', '#8fae7f'],
  groundLine: ['--scene-ground-line', 'rgba(255,255,255,0.5)'],
  border: ['--scene-border', '#3f5c43'],
  grid: ['--scene-grid', 'rgba(255,255,255,0.55)'],
  lawn: ['--scene-lawn', '#7fb56c'],
  patio: ['--scene-patio', '#d8c8a8'],
  path: ['--scene-path', '#f0e6d2'],
  house: ['--scene-house', '#6f7365'],
  roof: ['--scene-roof', '#4c5148'],
  pipe: ['--scene-pipe', '#1d7fa8'],
  head: ['--scene-head', '#17475c'],
  valve: ['--scene-valve', '#3d6b4f'],
  valveLid: ['--scene-valve-lid', '#52815f'],
  trunk: ['--scene-trunk', '#7a5a41'],
  foliage: ['--scene-foliage', '#4f8a54'],
  hemiSky: ['--scene-hemi-sky', '#fff9ec'],
  hemiGround: ['--scene-hemi-ground', '#6b7a58'],
  sun: ['--scene-sun', '#fff3d6'],
  select: ['--scene-select', '#e0a43a'],
  handle: ['--scene-handle', '#ffffff'],
  handleGlow: ['--scene-handle-glow', '#2f7d63'],
  labelBg: ['--scene-label-bg', '#fdfaf3'],
  labelInk: ['--scene-label-ink', '#2f4a3c'],
  labelLine: ['--scene-label-line', '#7d9184'],
  water: ['--water', '#1d7fa8'],
  danger: ['--danger', '#b3452f']
};

let cache = null;
let groundTexture = null;

export function refreshSceneTheme() {
  // Non-colour tokens are read plainly; everything in SCENE_TOKENS gets parsed
  // as a colour below, which a keyword or a font stack would not survive.
  const next = {
    material: readThemeToken('--scene-ground-texture', 'fabric'),
    labelFont: readThemeToken(
      '--scene-label-font',
      '700 30px ui-monospace, SFMono-Regular, Menlo, monospace'
    )
  };
  Object.entries(SCENE_TOKENS).forEach(([key, [token, fallback]]) => {
    const css = readThemeToken(token, fallback);
    next[key] = css;
    next[`${key}Hex`] = new THREE.Color(css).getHex();
  });
  cache = next;

  groundTexture?.dispose();
  groundTexture = null;
  return cache;
}

export function sceneTheme() {
  return cache || refreshSceneTheme();
}

/** Colour for anything currently selected, so highlights follow the theme. */
export function selectionHex() {
  return sceneTheme().selectHex;
}

/**
 * A tileable greyscale weave/grain map. It is multiplied by the material colour,
 * which is what gives the ground its paper or fabric character.
 */
/** World size in feet covered by one tile of the ground texture. */
const GROUND_TILE_FEET = 24;

export function getGroundTexture() {
  if (groundTexture) return groundTexture;
  const theme = sceneTheme();
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  if (theme.material === 'fabric') {
    // Interlaced warp and weft, each thread wide enough to survive mipmapping.
    const pitch = 14;
    const thread = pitch / 2;
    for (let x = 0; x < size; x += pitch) {
      for (let y = 0; y < size; y += pitch) {
        const overUnder = ((x / pitch) + (y / pitch)) % 2 === 0;
        ctx.fillStyle = overUnder ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.16)';
        ctx.fillRect(x, y, thread, pitch);
        ctx.fillStyle = overUnder ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.48)';
        ctx.fillRect(x, y, pitch, thread);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.07)';
    for (let i = 0; i < 5200; i += 1) {
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
    }
  } else if (theme.material === 'paper') {
    // Loose pulp fibres in random directions.
    for (let i = 0; i < 2600; i += 1) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const angle = Math.random() * Math.PI;
      const length = 6 + Math.random() * 22;
      const light = Math.random() < 0.5;
      ctx.strokeStyle = light
        ? `rgba(255,255,255,${0.1 + Math.random() * 0.22})`
        : `rgba(0,0,0,${0.05 + Math.random() * 0.12})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    for (let i = 0; i < 6000; i += 1) {
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
    }
  } else if (theme.material === 'vellum') {
    for (let i = 0; i < 140; i += 1) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const radius = 20 + Math.random() * 90;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      const dark = Math.random() < 0.55;
      gradient.addColorStop(
        0,
        dark ? `rgba(0,0,0,${0.04 + Math.random() * 0.07})` : `rgba(255,255,255,${0.06 + Math.random() * 0.12})`
      );
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }
  } else if (theme.material === 'blueprint') {
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= size; i += size / 12) {
      ctx.beginPath();
      ctx.moveTo(i + 0.5, 0);
      ctx.lineTo(i + 0.5, size);
      ctx.moveTo(0, i + 0.5);
      ctx.lineTo(size, i + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, size, size);
  } else {
    // velvet: soft directional sheen with a fine nap
    const gradient = ctx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, 'rgba(255,255,255,0.24)');
    gradient.addColorStop(0.5, 'rgba(0,0,0,0.14)');
    gradient.addColorStop(1, 'rgba(255,255,255,0.18)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3200; i += 1) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 3, y + 8);
      ctx.stroke();
    }
  }

  groundTexture = new THREE.CanvasTexture(canvas);
  groundTexture.wrapS = THREE.RepeatWrapping;
  groundTexture.wrapT = THREE.RepeatWrapping;
  groundTexture.repeat.set(1 / GROUND_TILE_FEET, 1 / GROUND_TILE_FEET);
  groundTexture.anisotropy = 8;
  groundTexture.colorSpace = THREE.SRGBColorSpace;
  return groundTexture;
}
