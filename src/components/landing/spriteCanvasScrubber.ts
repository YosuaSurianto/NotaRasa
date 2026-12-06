export interface SpriteProfile {
  urls: readonly [string, string, string];
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  totalFrames: number;
}

export const DESKTOP_SPRITES: SpriteProfile = {
  urls: [
    "/media/sprites/desktop_1.webp",
    "/media/sprites/desktop_2.webp",
    "/media/sprites/desktop_3.webp",
  ],
  cols: 4,
  rows: 6,
  cellW: 854,
  cellH: 480,
  totalFrames: 72,
};

export const MOBILE_SPRITES: SpriteProfile = {
  urls: [
    "/media/sprites/mobile_1.webp",
    "/media/sprites/mobile_2.webp",
    "/media/sprites/mobile_3.webp",
  ],
  cols: 6,
  rows: 4,
  cellW: 405,
  cellH: 720,
  totalFrames: 72,
};

type SpriteAsset = ImageBitmap | HTMLImageElement;

async function decodeBlob(blob: Blob): Promise<SpriteAsset> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(blob);
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function closeAsset(asset: SpriteAsset | null): void {
  if (asset && "close" in asset && typeof asset.close === "function") {
    asset.close();
  }
}

export interface SpriteCanvasScrubber {
  setProgress: (progress: number) => void;
  resize: () => void;
  destroy: () => void;
}

/**
 * Zero-decode-on-scroll 3-sprite Canvas 2D scrubber:
 * - Downloads and decodes only 3 WebP sprite sheets once on load (~0.83 MB mobile / ~1.33 MB desktop).
 * - Zero video.currentTime seeks, zero HTTP Range stalls, zero per-frame allocations.
 * - Caps internal canvas backing size to source frame density so GPU upscales crisply at 60 FPS.
 */
export function createSpriteCanvasScrubber(
  canvas: HTMLCanvasElement,
  profile: SpriteProfile,
  onFirstFrame: () => void
): SpriteCanvasScrubber {
  const ctx = canvas.getContext("2d", { alpha: false });
  const abortController = new AbortController();
  const sprites: (SpriteAsset | null)[] = [null, null, null];
  const framesPerSprite = profile.cols * profile.rows;

  let destroyed = false;
  let notifiedFirst = false;
  let targetIdx = 0;
  let lastDrawnIdx = -1;
  let forceRedraw = false;

  const findBestAvailableFrame = (desiredIdx: number): number | null => {
    const sIdx = Math.floor(desiredIdx / framesPerSprite);
    if (sprites[sIdx]) return desiredIdx;
    for (let d = 1; d < profile.totalFrames; d++) {
      const f = desiredIdx + d;
      if (f < profile.totalFrames && sprites[Math.floor(f / framesPerSprite)]) return f;
      const b = desiredIdx - d;
      if (b >= 0 && sprites[Math.floor(b / framesPerSprite)]) return b;
    }
    return null;
  };

  const renderFrame = () => {
    if (destroyed || !ctx) return;
    const drawIdx = findBestAvailableFrame(targetIdx);
    if (drawIdx === null) return;
    if (!forceRedraw && drawIdx === lastDrawnIdx) return;

    const sIdx = Math.floor(drawIdx / framesPerSprite);
    const sprite = sprites[sIdx];
    if (!sprite) return;

    const localIdx = drawIdx % framesPerSprite;
    const col = localIdx % profile.cols;
    const row = Math.floor(localIdx / profile.cols);
    const sx = col * profile.cellW;
    const sy = row * profile.cellH;
    const cw = canvas.width;
    const ch = canvas.height;
    if (!cw || !ch) return;

    // Cover-crop cleanly inside canvas dimensions matching CSS object-cover
    const scale = Math.max(cw / profile.cellW, ch / profile.cellH);
    const dw = profile.cellW * scale;
    const dh = profile.cellH * scale;
    const dx = (cw - dw) * 0.5;
    const dy = (ch - dh) * 0.5;

    ctx.drawImage(sprite, sx, sy, profile.cellW, profile.cellH, dx, dy, dw, dh);
    lastDrawnIdx = drawIdx;
    forceRedraw = false;

    if (!notifiedFirst) {
      notifiedFirst = true;
      onFirstFrame();
    }
  };

  const resize = () => {
    if (destroyed) return;
    const cw = canvas.clientWidth || window.innerWidth;
    const ch = canvas.clientHeight || window.innerHeight;
    if (!cw || !ch) return;

    // Match viewport aspect ratio capped at native sprite cell resolution for maximum fill rate
    const ratio = Math.min(1, profile.cellW / cw);
    const nextW = Math.max(1, Math.round(cw * ratio));
    const nextH = Math.max(1, Math.round(ch * ratio));
    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
      forceRedraw = true;
      renderFrame();
    }
  };

  const setProgress = (progress: number) => {
    if (destroyed) return;
    const clamped = Math.max(0, Math.min(1, progress));
    targetIdx = Math.round(clamped * (profile.totalFrames - 1));
    renderFrame();
  };

  const loadSprite = async (idx: number) => {
    try {
      const res = await fetch(profile.urls[idx], {
        signal: abortController.signal,
        cache: "force-cache",
      });
      if (!res.ok) return;
      const blob = await res.blob();
      if (destroyed) return;
      const asset = await decodeBlob(blob);
      if (destroyed) {
        closeAsset(asset);
        return;
      }
      sprites[idx] = asset;
      forceRedraw = true;
      renderFrame();
    } catch {
      /* Ignore abort on resize/unmount */
    }
  };

  resize();
  // Sprite 0 (frames 0..23) starts immediately; sprites 1 and 2 load in parallel
  void loadSprite(0);
  void loadSprite(1);
  void loadSprite(2);

  return {
    setProgress,
    resize,
    destroy: () => {
      destroyed = true;
      abortController.abort();
      for (let i = 0; i < sprites.length; i++) {
        closeAsset(sprites[i]);
        sprites[i] = null;
      }
    },
  };
}
