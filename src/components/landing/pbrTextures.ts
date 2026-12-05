import * as THREE from "three";

export interface PbrTextureSet {
  stuccoBump: THREE.CanvasTexture;
  stuccoRough: THREE.CanvasTexture;
  andesiteMap: THREE.CanvasTexture;
  andesiteBump: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  kraftBump: THREE.CanvasTexture;
  chickenMap: THREE.CanvasTexture;
  chickenBump: THREE.CanvasTexture;
  riceBump: THREE.CanvasTexture;
  leafBump: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  dispose: () => void;
}

function makeSeededRand(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createNoiseTexture(
  size: number,
  seed: number,
  drawFn: (ctx: CanvasRenderingContext2D, size: number, rand: () => number) => void,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    drawFn(ctx, size, makeSeededRand(seed));
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, anisotropy);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export function createJogjaPbrTextures(maxAnisotropy: number): PbrTextureSet {
  const all: THREE.Texture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    all.push(t);
    return t;
  };

  // 1. Lime Stucco Plaster (Tugu Jogja) - subtle mineral micro-relief
  const stuccoBump = track(
    createNoiseTexture(
      256,
      101,
      (ctx, s, rand) => {
        ctx.fillStyle = "#808080";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 4200; i++) {
          const x = rand() * s;
          const y = rand() * s;
          const r = 0.6 + rand() * 2.2;
          const v = Math.floor(105 + rand() * 55);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, r, r);
        }
        // Subtle weathered plaster streaks
        for (let i = 0; i < 65; i++) {
          const x = rand() * s;
          const y = rand() * s;
          const v = Math.floor(95 + rand() * 40);
          ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
          ctx.fillRect(x, y, 2 + rand() * 8, 12 + rand() * 34);
        }
      },
      2,
      2,
      false,
      maxAnisotropy
    )
  );

  const stuccoRough = track(
    createNoiseTexture(
      256,
      102,
      (ctx, s, rand) => {
        ctx.fillStyle = "#b8b8b8";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 1600; i++) {
          const v = Math.floor(150 + rand() * 75);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(rand() * s, rand() * s, 3 + rand() * 8, 3 + rand() * 8);
        }
      },
      2,
      2,
      false,
      maxAnisotropy
    )
  );

  // 2. Volcanic Andesite Stone (Batu Candi / Plaza Tugu)
  const andesiteMap = track(
    createNoiseTexture(
      256,
      201,
      (ctx, s, rand) => {
        ctx.fillStyle = "#48423e";
        ctx.fillRect(0, 0, s, s);
        // Stone block seams
        ctx.strokeStyle = "#2b2623";
        ctx.lineWidth = 2;
        for (let y = 0; y < s; y += 64) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(s, y);
          ctx.stroke();
          const off = (y / 64) % 2 === 0 ? 0 : 32;
          for (let x = off; x < s; x += 64) {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + 64);
            ctx.stroke();
          }
        }
        // Volcanic pores & mineral flecks
        for (let i = 0; i < 5500; i++) {
          const tone = Math.floor(42 + rand() * 58);
          ctx.fillStyle = `rgb(${tone + 6},${tone + 2},${tone})`;
          ctx.fillRect(rand() * s, rand() * s, 1.5 + rand() * 2, 1.5 + rand() * 2);
        }
      },
      2,
      2,
      true,
      maxAnisotropy
    )
  );

  const andesiteBump = track(
    createNoiseTexture(
      256,
      202,
      (ctx, s, rand) => {
        ctx.fillStyle = "#888888";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 5000; i++) {
          const v = Math.floor(55 + rand() * 145);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(rand() * s, rand() * s, 1.5 + rand() * 2.5, 1.5 + rand() * 2.5);
        }
      },
      2,
      2,
      false,
      maxAnisotropy
    )
  );

  // 3. Twilight Jogja Asphalt Street
  const asphaltMap = track(
    createNoiseTexture(
      512,
      301,
      (ctx, s, rand) => {
        ctx.fillStyle = "#231f1e";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 18000; i++) {
          const v = Math.floor(24 + rand() * 34);
          ctx.fillStyle = `rgb(${v + 4},${v + 1},${v})`;
          ctx.fillRect(rand() * s, rand() * s, 1.5 + rand() * 2, 1.5 + rand() * 2);
        }
        // Subtle worn tire tracks & warm dust speckles
        for (let i = 0; i < 400; i++) {
          const v = Math.floor(52 + rand() * 28);
          ctx.fillStyle = `rgba(${v + 12},${v + 6},${v},0.35)`;
          ctx.fillRect(rand() * s, rand() * s, 2 + rand() * 4, 2 + rand() * 4);
        }
      },
      10,
      10,
      true,
      maxAnisotropy
    )
  );

  const asphaltBump = track(
    createNoiseTexture(
      256,
      302,
      (ctx, s, rand) => {
        ctx.fillStyle = "#7a7a7a";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 9000; i++) {
          const v = Math.floor(40 + rand() * 175);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(rand() * s, rand() * s, 2, 2);
        }
      },
      10,
      10,
      false,
      maxAnisotropy
    )
  );

  // 4. Malioboro Terracotta & Andesite Tegel Pedestrian Sidewalk
  const sidewalkMap = track(
    createNoiseTexture(
      256,
      401,
      (ctx, s, rand) => {
        ctx.fillStyle = "#5a4d44";
        ctx.fillRect(0, 0, s, s);
        const tile = 32;
        for (let ty = 0; ty < s; ty += tile) {
          for (let tx = 0; tx < s; tx += tile) {
            const checker = ((tx / tile) + (ty / tile)) % 2 === 0;
            const jitter = Math.floor((rand() - 0.5) * 14);
            ctx.fillStyle = checker
              ? `rgb(${112 + jitter},${88 + jitter},${72 + jitter})`
              : `rgb(${84 + jitter},${72 + jitter},${64 + jitter})`;
            ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
          }
        }
        for (let i = 0; i < 2000; i++) {
          ctx.fillStyle = "rgba(35,26,20,0.22)";
          ctx.fillRect(rand() * s, rand() * s, 2, 2);
        }
      },
      3,
      14,
      true,
      maxAnisotropy
    )
  );

  // 5. Kraft Cardboard Paper Fiber Bump
  const kraftBump = track(
    createNoiseTexture(
      256,
      501,
      (ctx, s, rand) => {
        ctx.fillStyle = "#808080";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 3200; i++) {
          const v = Math.floor(105 + rand() * 50);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(rand() * s, rand() * s, 1 + rand() * 5, 1);
        }
      },
      2,
      2,
      false,
      maxAnisotropy
    )
  );

  // 6. Ayam Bakar Caramelized Char Map + Bump
  const chickenMap = track(
    createNoiseTexture(
      256,
      601,
      (ctx, s, rand) => {
        ctx.fillStyle = "#5c240c";
        ctx.fillRect(0, 0, s, s);
        // Caramelized amber highlights
        for (let i = 0; i < 500; i++) {
          ctx.fillStyle = `rgba(148, 66, 20, ${0.15 + rand() * 0.25})`;
          ctx.beginPath();
          ctx.arc(rand() * s, rand() * s, 4 + rand() * 14, 0, Math.PI * 2);
          ctx.fill();
        }
        // Dark smoky grill sear stripes
        ctx.strokeStyle = "rgba(24, 9, 4, 0.72)";
        ctx.lineWidth = 10;
        for (let y = 18; y < s; y += 44) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.bezierCurveTo(s * 0.3, y + 8, s * 0.7, y - 8, s, y + 2);
          ctx.stroke();
        }
        // Spice flecks
        for (let i = 0; i < 900; i++) {
          ctx.fillStyle = "rgba(32, 12, 4, 0.55)";
          ctx.fillRect(rand() * s, rand() * s, 2, 2);
        }
      },
      1,
      1,
      true,
      maxAnisotropy
    )
  );

  const chickenBump = track(
    createNoiseTexture(
      256,
      602,
      (ctx, s, rand) => {
        ctx.fillStyle = "#808080";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 2400; i++) {
          const v = Math.floor(60 + rand() * 140);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.beginPath();
          ctx.arc(rand() * s, rand() * s, 1 + rand() * 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      },
      2,
      2,
      false,
      maxAnisotropy
    )
  );

  // 7. Steamed Rice Grains Bump
  const riceBump = track(
    createNoiseTexture(
      256,
      701,
      (ctx, s, rand) => {
        ctx.fillStyle = "#505050";
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 1600; i++) {
          const x = rand() * s;
          const y = rand() * s;
          const ang = rand() * Math.PI;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(ang);
          const v = Math.floor(175 + rand() * 80);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, 5.5, 2.3, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      },
      3,
      3,
      false,
      maxAnisotropy
    )
  );

  // 8. Banana Leaf Parallel Ribs Bump
  const leafBump = track(
    createNoiseTexture(
      256,
      801,
      (ctx, s) => {
        ctx.fillStyle = "#787878";
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 6) {
          ctx.fillStyle = y % 12 === 0 ? "#c8c8c8" : "#555555";
          ctx.fillRect(0, y, s, 2);
        }
      },
      2,
      2,
      false,
      maxAnisotropy
    )
  );

  // 9. Soft Warm Lamp Halo Sprite (radial falloff in 3D canvas sprite, not CSS)
  const glowSprite = track(
    createNoiseTexture(
      128,
      901,
      (ctx, s) => {
        ctx.clearRect(0, 0, s, s);
        const cx = s / 2;
        const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
        grad.addColorStop(0.0, "rgba(255, 232, 175, 1.0)");
        grad.addColorStop(0.28, "rgba(255, 190, 92, 0.55)");
        grad.addColorStop(0.65, "rgba(217, 119, 6, 0.14)");
        grad.addColorStop(1.0, "rgba(217, 119, 6, 0.0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, s, s);
      },
      1,
      1,
      true,
      1
    )
  );
  glowSprite.wrapS = THREE.ClampToEdgeWrapping;
  glowSprite.wrapT = THREE.ClampToEdgeWrapping;

  return {
    stuccoBump,
    stuccoRough,
    andesiteMap,
    andesiteBump,
    asphaltMap,
    asphaltBump,
    sidewalkMap,
    kraftBump,
    chickenMap,
    chickenBump,
    riceBump,
    leafBump,
    glowSprite,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
