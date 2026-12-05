"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createDocumentTexture } from "./documentTextures";
import { createJogjaPbrTextures } from "./pbrTextures";

export interface ScrollSceneState {
  progress: number;
}

interface NotaRasaCanvas3DProps {
  scrollStateRef: React.MutableRefObject<ScrollSceneState>;
  onReady?: () => void;
}

interface KeyframePose {
  at: number;
  camDesktop: [number, number, number];
  lookDesktop: [number, number, number];
  camMobile: [number, number, number];
  lookMobile: [number, number, number];
}

// 5-Act Cinematic Jogja Sumbu Filosofi Camera Choreography
const CAMERA_KEYFRAMES: KeyframePose[] = [
  {
    // Act 1: Hero Tugu Jogja Senja (framed cleanly with Merapi & streetlamps behind)
    at: 0.0,
    camDesktop: [-2.4, 3.3, 9.2],
    lookDesktop: [-1.45, 2.85, 0.0],
    camMobile: [0.4, 3.2, 10.6],
    lookMobile: [0.0, 2.0, 0.0],
  },
  {
    // Act 2: Gliding South down Koridor Malioboro -> Pasar Beringharjo & Prawirotaman
    at: 0.27,
    camDesktop: [4.1, 4.1, 11.4],
    lookDesktop: [0.65, 1.0, 3.8],
    camMobile: [2.7, 4.8, 11.0],
    lookMobile: [0.0, 0.35, 3.8],
  },
  {
    // Act 3: Close-up Exploded View Kotak Nasi Premium on Warm Catering Pedestal
    at: 0.56,
    camDesktop: [-3.1, 3.25, 10.5],
    lookDesktop: [-0.85, 1.45, 7.2],
    camMobile: [0.25, 3.55, 11.4],
    lookMobile: [0.0, 0.85, 7.2],
  },
  {
    // Act 4: 3 Crisp Synchronized Documents Fan along the Boulevard
    at: 0.80,
    camDesktop: [2.5, 2.65, 15.6],
    lookDesktop: [0.85, 1.95, 11.6],
    camMobile: [0.0, 2.55, 16.9],
    lookMobile: [0.0, 1.35, 11.6],
  },
  {
    // Act 5: Grand Pull-Back Panorama of Sumbu Filosofi Jogja
    at: 1.0,
    camDesktop: [-6.4, 5.8, 18.2],
    lookDesktop: [-0.5, 2.1, 4.4],
    camMobile: [0.0, 6.2, 19.6],
    lookMobile: [0.0, 1.3, 4.6],
  },
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function sampleCamera(
  progress: number,
  isMobile: boolean,
  outPos: THREE.Vector3,
  outLook: THREE.Vector3
) {
  const p = clamp01(progress);
  let i = 0;
  while (i < CAMERA_KEYFRAMES.length - 2 && p > CAMERA_KEYFRAMES[i + 1].at) {
    i++;
  }
  const a = CAMERA_KEYFRAMES[i];
  const b = CAMERA_KEYFRAMES[i + 1];
  const localT = smoothstep(a.at, b.at, p);

  const ca = isMobile ? a.camMobile : a.camDesktop;
  const cb = isMobile ? b.camMobile : b.camDesktop;
  const la = isMobile ? a.lookMobile : a.lookDesktop;
  const lb = isMobile ? b.lookMobile : b.lookDesktop;

  outPos.set(
    THREE.MathUtils.lerp(ca[0], cb[0], localT),
    THREE.MathUtils.lerp(ca[1], cb[1], localT),
    THREE.MathUtils.lerp(ca[2], cb[2], localT)
  );
  outLook.set(
    THREE.MathUtils.lerp(la[0], lb[0], localT),
    THREE.MathUtils.lerp(la[1], lb[1], localT),
    THREE.MathUtils.lerp(la[2], lb[2], localT)
  );
}

export default function NotaRasaCanvas3D({
  scrollStateRef,
  onReady,
}: NotaRasaCanvas3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
        stencil: false,
      });
    } catch {
      onReady?.();
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const getIsMobile = () => window.innerWidth < 768;

    const camera = new THREE.PerspectiveCamera(42, 1, 0.2, 120);
    const setRendererMetrics = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const mobile = w < 768;
      const maxDpr = mobile ? 1.5 : 2;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.setSize(w, h, false);
      camera.fov = mobile ? 48 : 39;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);
    setRendererMetrics();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#1F1816");
    scene.fog = new THREE.FogExp2("#281D1A", 0.021);

    // 1x PMREM Environment for crisp realistic metallic gold, marble, and glazed food sheen
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.72;
    roomEnv.dispose();
    pmrem.dispose();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const pbr = createJogjaPbrTextures(maxAniso);

    // =========================================================================
    // 1. GOLDEN-HOUR JOGJA SKY DOME (Atmospheric 3D GLSL Shader)
    // =========================================================================
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color("#161522") },
        uMidColor: { value: new THREE.Color("#4B2B26") },
        uHorizonColor: { value: new THREE.Color("#C96B35") },
        uSunGlowColor: { value: new THREE.Color("#F6B868") },
        uSunDir: { value: new THREE.Vector3(0.32, 0.14, -0.94).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));
          col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));
          float sunDot = max(dot(d, uSunDir), 0.0);
          col += uSunGlowColor * pow(sunDot, 10.0) * 0.55;
          col += vec3(1.0, 0.92, 0.74) * pow(sunDot, 120.0) * 0.9;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(78, 32, 20), skyMat);
    scene.add(skyDome);

    // =========================================================================
    // 2. GUNUNG MERAPI SILHOUETTE (North behind Tugu Jogja!)
    // =========================================================================
    const merapiGeo = new THREE.ConeGeometry(22, 13.5, 40, 10, true);
    const mPos = merapiGeo.attributes.position;
    for (let i = 0; i < mPos.count; i++) {
      const x = mPos.getX(i);
      const y = mPos.getY(i);
      const z = mPos.getZ(i);
      const ang = Math.atan2(z, x);
      const normY = (y + 6.75) / 13.5;
      // Volcanic ridge grooves + slight crater notch at summit
      const ridge =
        (Math.sin(ang * 7.0) * 0.8 + Math.cos(ang * 13.0) * 0.45) *
        (1.0 - normY * 0.75);
      const crater = normY > 0.93 ? -0.9 * (normY - 0.93) * 14.0 : 0.0;
      mPos.setXYZ(
        i,
        x + Math.cos(ang) * ridge,
        y + crater,
        z + Math.sin(ang) * ridge
      );
    }
    merapiGeo.computeVertexNormals();
    const merapiMat = new THREE.MeshStandardMaterial({
      color: "#2D2123",
      roughness: 0.95,
      metalness: 0.0,
    });
    const merapi = new THREE.Mesh(merapiGeo, merapiMat);
    merapi.position.set(4.5, 4.6, -42);
    scene.add(merapi);

    // Secondary foothills flanking Merapi
    const foothill = new THREE.Mesh(
      new THREE.ConeGeometry(16, 6.2, 24, 1, true),
      merapiMat
    );
    foothill.position.set(-14, 2.2, -39);
    scene.add(foothill);

    // =========================================================================
    // 3. CINEMATIC GOLDEN-HOUR LIGHTING (Sun + Hemi + Tugu Uplight + Food Spot)
    // =========================================================================
    const hemiLight = new THREE.HemisphereLight("#F6C38E", "#2A1F1B", 0.75);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight("#FFBE78", 2.55);
    sunLight.position.set(11, 10.5, -14);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 42;
    sunLight.shadow.camera.left = -12;
    sunLight.shadow.camera.right = 12;
    sunLight.shadow.camera.top = 14;
    sunLight.shadow.camera.bottom = -12;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    // Warm bounce fill from front-left so Tugu's front face & Kotak Nasi food are vividly detailed!
    const fillLight = new THREE.DirectionalLight("#FFE6C7", 1.15);
    fillLight.position.set(-8, 8, 12);
    scene.add(fillLight);

    // Real architectural warm uplight at Tugu Jogja base!
    const tuguUplight = new THREE.PointLight("#FFAA44", 12, 11, 1.6);
    tuguUplight.position.set(0, 1.4, 1.65);
    scene.add(tuguUplight);

    // Dedicated warm gallery light over Kotak Nasi catering table
    const foodLight = new THREE.PointLight("#FFE0B2", 14, 10, 1.5);
    foodLight.position.set(0.6, 3.8, 7.6);
    scene.add(foodLight);

    // =========================================================================
    // 4. PEREMPATAN TUGU JOGJA & KORIDOR MALIOBORO (Real Textured World!)
    // =========================================================================
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    // Main asphalt road plane
    const roadMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 90),
      new THREE.MeshStandardMaterial({
        map: pbr.asphaltMap,
        bumpMap: pbr.asphaltBump,
        bumpScale: 0.045,
        roughness: 0.72,
        metalness: 0.08,
      })
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, 2);
    roadMesh.receiveShadow = true;
    worldGroup.add(roadMesh);

    // Crossroad zebra stripes around Perempatan Tugu (authentic urban detail)
    const stripeMat = new THREE.MeshStandardMaterial({
      color: "#D8CEBE",
      roughness: 0.85,
    });
    const stripeGeo = new THREE.BoxGeometry(0.24, 0.012, 1.15);
    for (let sx = -2.2; sx <= 2.2; sx += 0.55) {
      const sSouth = new THREE.Mesh(stripeGeo, stripeMat);
      sSouth.position.set(sx, 0.008, 3.45);
      sSouth.receiveShadow = true;
      worldGroup.add(sSouth);

      const sNorth = new THREE.Mesh(stripeGeo, stripeMat);
      sNorth.position.set(sx, 0.008, -3.45);
      sNorth.receiveShadow = true;
      worldGroup.add(sNorth);
    }

    // Sumbu Filosofi golden inlaid median strip leading South to Pasar & Kitchen
    const sumbuStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.022, 14.5),
      new THREE.MeshStandardMaterial({
        color: "#D99230",
        roughness: 0.32,
        metalness: 0.82,
      })
    );
    sumbuStrip.position.set(0, 0.012, 7.5);
    sumbuStrip.receiveShadow = true;
    worldGroup.add(sumbuStrip);

    // Raised Malioboro Sidewalks (East & West boulevards with tegel tiles)
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: pbr.sidewalkMap,
      bumpMap: pbr.andesiteBump,
      bumpScale: 0.03,
      roughness: 0.78,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      map: pbr.andesiteMap,
      bumpMap: pbr.andesiteBump,
      bumpScale: 0.035,
      roughness: 0.84,
    });

    [-5.8, 5.8].forEach((sideX) => {
      const walk = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 0.16, 36),
        sidewalkMat
      );
      walk.position.set(sideX, 0.08, 6.0);
      walk.receiveShadow = true;
      worldGroup.add(walk);

      const curb = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.20, 36),
        curbMat
      );
      curb.position.set(sideX > 0 ? sideX - 2.2 : sideX + 2.2, 0.10, 6.0);
      curb.receiveShadow = true;
      worldGroup.add(curb);
    });

    // Classic Yogyakarta Ornate Cast-Iron Street Lamps with Warm Glowing Lanterns!
    const ironMat = new THREE.MeshStandardMaterial({
      color: "#1A1715",
      roughness: 0.42,
      metalness: 0.82,
    });
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: "#C88A2B",
      roughness: 0.3,
      metalness: 0.88,
    });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: "#FFF2CC",
      emissive: new THREE.Color("#FFAA38"),
      emissiveIntensity: 3.4,
      roughness: 0.1,
    });

    const poleGeo = new THREE.CylinderGeometry(0.055, 0.085, 3.6, 12);
    const poleBaseGeo = new THREE.CylinderGeometry(0.15, 0.21, 0.55, 12);
    const armGeo = new THREE.BoxGeometry(0.85, 0.045, 0.045);
    const lanternGeo = new THREE.CylinderGeometry(0.16, 0.11, 0.32, 8);
    const lanternCapGeo = new THREE.ConeGeometry(0.21, 0.14, 8);
    const haloMat = new THREE.SpriteMaterial({
      map: pbr.glowSprite,
      color: "#FFBC5E",
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.72,
    });

    const lampPositions: Array<[number, number]> = [
      [-3.85, -1.8],
      [3.85, -1.8],
      [-3.85, 4.2],
      [3.85, 4.2],
      [-3.85, 9.8],
      [3.85, 9.8],
      [-3.85, 14.8],
      [3.85, 14.8],
    ];

    lampPositions.forEach(([lx, lz]) => {
      const lamp = new THREE.Group();
      lamp.position.set(lx, 0.16, lz);

      const base = new THREE.Mesh(poleBaseGeo, ironMat);
      base.position.y = 0.275;
      base.castShadow = true;
      lamp.add(base);

      const pole = new THREE.Mesh(poleGeo, ironMat);
      pole.position.y = 2.0;
      pole.castShadow = true;
      lamp.add(pole);

      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.12, 12),
        brassTrimMat
      );
      collar.position.y = 0.62;
      lamp.add(collar);

      const arm = new THREE.Mesh(armGeo, ironMat);
      const dir = lx < 0 ? 1 : -1;
      arm.position.set(dir * 0.38, 3.65, 0);
      lamp.add(arm);

      const bulb = new THREE.Mesh(lanternGeo, bulbMat);
      bulb.position.set(dir * 0.72, 3.55, 0);
      lamp.add(bulb);

      const cap = new THREE.Mesh(lanternCapGeo, ironMat);
      cap.position.set(dir * 0.72, 3.78, 0);
      lamp.add(cap);

      const halo = new THREE.Sprite(haloMat);
      halo.position.set(dir * 0.72, 3.55, 0);
      halo.scale.set(2.3, 2.3, 1);
      lamp.add(halo);

      worldGroup.add(lamp);
    });

    // Stylised-Realistic Jogja Heritage Shophouses & Joglo Roofs lining the Boulevard
    const wallWarmMat = new THREE.MeshStandardMaterial({
      color: "#57483F",
      bumpMap: pbr.stuccoBump,
      bumpScale: 0.03,
      roughness: 0.88,
    });
    const wallDarkMat = new THREE.MeshStandardMaterial({
      color: "#423630",
      bumpMap: pbr.stuccoBump,
      bumpScale: 0.03,
      roughness: 0.9,
    });
    const roofTileMat = new THREE.MeshStandardMaterial({
      color: "#6B2A18",
      roughness: 0.78,
    });
    const windowGlowMat = new THREE.MeshStandardMaterial({
      color: "#FFE5B0",
      emissive: new THREE.Color("#E89238"),
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });

    const buildingSpecs: Array<{
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      joglo?: boolean;
    }> = [
      { x: -9.8, z: -7.5, w: 5.2, h: 4.8, d: 6.0, joglo: true },
      { x: 9.8, z: -7.2, w: 5.4, h: 5.2, d: 6.2 },
      { x: -9.6, z: 1.5, w: 4.8, h: 4.4, d: 5.8 },
      { x: 9.6, z: 2.0, w: 5.0, h: 4.9, d: 5.6, joglo: true },
      { x: -9.8, z: 8.8, w: 5.2, h: 4.6, d: 6.2, joglo: true },
      { x: 9.8, z: 9.2, w: 4.8, h: 5.0, d: 5.8 },
      { x: -10.2, z: 15.8, w: 5.4, h: 4.4, d: 5.8 },
      { x: 10.2, z: 16.0, w: 5.2, h: 4.7, d: 6.0, joglo: true },
    ];

    buildingSpecs.forEach((b, idx) => {
      const bg = new THREE.Group();
      bg.position.set(b.x, 0, b.z);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(b.w, b.h, b.d),
        idx % 2 === 0 ? wallWarmMat : wallDarkMat
      );
      body.position.y = b.h * 0.5;
      body.receiveShadow = true;
      bg.add(body);

      // Pitched terracotta Javanese roof (Limasan / Joglo silhouette!)
      const roofLower = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.78, 1.55, 4),
        roofTileMat
      );
      roofLower.rotation.y = Math.PI / 4;
      roofLower.position.y = b.h + 0.77;
      bg.add(roofLower);

      if (b.joglo) {
        const roofUpper = new THREE.Mesh(
          new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.36, 1.5, 4),
          roofTileMat
        );
        roofUpper.rotation.y = Math.PI / 4;
        roofUpper.position.y = b.h + 1.95;
        bg.add(roofUpper);
      }

      // Warm lit heritage windows facing the street
      const faceX = b.x < 0 ? b.w * 0.5 + 0.02 : -b.w * 0.5 - 0.02;
      for (const wz of [-1.4, 0, 1.4]) {
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 1.05, 0.72),
          windowGlowMat
        );
        win.position.set(faceX, b.h * 0.62, wz);
        bg.add(win);
      }

      worldGroup.add(bg);
    });

    // =========================================================================
    // 5. PASAR JOGJA ARCHITECTURAL BEACONS (Beringharjo & Prawirotaman)
    // =========================================================================
    const beaconRefs: Array<{
      group: THREE.Group;
      ring: THREE.Mesh;
      gem: THREE.Mesh;
    }> = [];

    const makeMarketBeacon = (x: number, z: number, colorHex: string) => {
      const g = new THREE.Group();
      g.position.set(x, 0.02, z);

      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.66, 0.14, 32),
        curbMat
      );
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      g.add(plinth);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.036, 12, 36),
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: new THREE.Color(colorHex),
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: 0.4,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.1;
      g.add(ring);

      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.1, 0.85, 16),
        brassTrimMat
      );
      column.position.y = 0.5;
      column.castShadow = true;
      g.add(column);

      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        new THREE.MeshStandardMaterial({
          color: "#F5B84C",
          emissive: new THREE.Color("#D97706"),
          emissiveIntensity: 0.65,
          roughness: 0.22,
          metalness: 0.85,
        })
      );
      gem.position.y = 1.12;
      gem.castShadow = true;
      g.add(gem);

      worldGroup.add(g);
      beaconRefs.push({ group: g, ring, gem });
    };

    makeMarketBeacon(-1.35, 3.6, "#C2410C"); // Pasar Beringharjo
    makeMarketBeacon(1.35, 4.7, "#3B7A33"); // Pasar Prawirotaman

    // =========================================================================
    // 6. WARM WOOD-AND-STONE CATERING PEDESTAL FOR KOTAK NASI (z = 7.2)
    // =========================================================================
    const tableGroup = new THREE.Group();
    tableGroup.position.set(0, 0, 7.2);
    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(1.65, 1.58, 0.18, 40),
      new THREE.MeshStandardMaterial({
        color: "#4B3325",
        bumpMap: pbr.kraftBump,
        bumpScale: 0.03,
        roughness: 0.58,
      })
    );
    tableTop.position.y = 0.36;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    tableGroup.add(tableTop);

    const tableTrim = new THREE.Mesh(
      new THREE.TorusGeometry(1.62, 0.025, 10, 48),
      brassTrimMat
    );
    tableTrim.rotation.x = Math.PI / 2;
    tableTrim.position.y = 0.44;
    tableGroup.add(tableTrim);

    const tableBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 1.05, 0.32, 32),
      curbMat
    );
    tableBase.position.y = 0.16;
    tableBase.receiveShadow = true;
    tableGroup.add(tableBase);
    worldGroup.add(tableGroup);

    // =========================================================================
    // 7. WARM FLOATING DUST / GOLDEN LAMP MOTES
    // =========================================================================
    const moteCount = 90;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.sin(i * 19.7) * 0.5) * 14;
      motePos[i * 3 + 1] = 0.6 + ((i * 0.37) % 6.2);
      motePos[i * 3 + 2] = -3 + ((i * 0.79) % 19);
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      map: pbr.glowSprite,
      color: "#FFD28A",
      size: 0.24,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // =========================================================================
    // 8. 3D DOCUMENT FAN (Act 4 at z = 11.6)
    // =========================================================================
    const docsGroup = new THREE.Group();
    docsGroup.position.set(0, 1.9, 11.6);
    scene.add(docsGroup);

    const docConfigs: Array<{
      kind: "faktur" | "spk" | "belanja";
      restX: number;
      restY: number;
      restZ: number;
      restRotY: number;
      restRotZ: number;
    }> = [
      { kind: "faktur", restX: -1.36, restY: 0.02, restZ: -0.24, restRotY: 0.24, restRotZ: 0.055 },
      { kind: "spk", restX: 0.0, restY: 0.16, restZ: 0.24, restRotY: 0.0, restRotZ: 0.0 },
      { kind: "belanja", restX: 1.36, restY: 0.02, restZ: -0.24, restRotY: -0.24, restRotZ: -0.055 },
    ];

    const docCardBackMat = new THREE.MeshStandardMaterial({ color: "#EFE7DB", roughness: 0.72 });
    const docCardSideMat = new THREE.MeshStandardMaterial({ color: "#C88A2B", roughness: 0.45, metalness: 0.4 });
    const docCardGeo = new THREE.BoxGeometry(1.42, 1.88, 0.036);
    const docMeshes: Array<{ mesh: THREE.Mesh; cfg: (typeof docConfigs)[number] }> = [];

    docConfigs.forEach((cfg) => {
      const tex = createDocumentTexture(cfg.kind, maxAniso);
      const frontMat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: pbr.kraftBump,
        bumpScale: 0.008,
        roughness: 0.52,
        metalness: 0.02,
      });
      const mesh = new THREE.Mesh(docCardGeo, [
        docCardSideMat,
        docCardSideMat,
        docCardSideMat,
        docCardSideMat,
        frontMat,
        docCardBackMat,
      ]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      docsGroup.add(mesh);
      docMeshes.push({ mesh, cfg });
    });

    // =========================================================================
    // 9. LOAD HIGH-DETAIL BLENDER GLB MODELS & ENHANCE WITH PROCEDURAL PBR MAPS
    // =========================================================================
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath("/draco/");
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    let tuguGroup: THREE.Group | null = null;
    let kotakGroup: THREE.Group | null = null;
    const kotakParts: {
      lid?: THREE.Object3D;
      rice?: THREE.Object3D;
      chicken?: THREE.Object3D;
      sambal?: THREE.Object3D;
      lalapan?: THREE.Object3D;
      tray?: THREE.Object3D;
      baseY: Record<string, number>;
    } = { baseY: {} };

    let loadedCount = 0;
    const markLoaded = () => {
      loadedCount += 1;
      if (loadedCount >= 2) {
        onReady?.();
      }
    };

    gltfLoader.load(
      "/models/tugu-jogja.glb",
      (gltf) => {
        tuguGroup = gltf.scene;
        tuguGroup.position.set(0, 0.0, 0);
        tuguGroup.scale.setScalar(0.84);
        tuguGroup.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            const mat = m.material as THREE.MeshStandardMaterial;
            if (mat && mat.name) {
              if (mat.name.includes("Stucco")) {
                mat.bumpMap = pbr.stuccoBump;
                mat.bumpScale = 0.028;
                mat.roughnessMap = pbr.stuccoRough;
                mat.needsUpdate = true;
              } else if (mat.name.includes("Andesite")) {
                mat.map = pbr.andesiteMap;
                mat.bumpMap = pbr.andesiteBump;
                mat.bumpScale = 0.04;
                mat.needsUpdate = true;
              } else if (mat.name.includes("Terracotta")) {
                mat.bumpMap = pbr.andesiteBump;
                mat.bumpScale = 0.025;
                mat.needsUpdate = true;
              } else if (mat.name.includes("UplightGlow")) {
                mat.emissive = new THREE.Color("#FFBA52");
                mat.emissiveIntensity = 4.0;
                mat.needsUpdate = true;
              }
            }
          }
        });
        scene.add(tuguGroup);
        markLoaded();
      },
      undefined,
      () => markLoaded()
    );

    gltfLoader.load(
      "/models/kotak-nasi.glb",
      (gltf) => {
        kotakGroup = gltf.scene;
        kotakGroup.position.set(0, 0.46, 7.2);
        kotakGroup.scale.setScalar(1.04);
        kotakGroup.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            const mat = m.material as THREE.MeshStandardMaterial;
            if (mat && mat.name) {
              if (mat.name.includes("Kraft") || mat.name.includes("Lid") || mat.name.includes("Band")) {
                mat.bumpMap = pbr.kraftBump;
                mat.bumpScale = 0.018;
                mat.needsUpdate = true;
              } else if (mat.name.includes("AyamBakar")) {
                mat.map = pbr.chickenMap;
                mat.bumpMap = pbr.chickenBump;
                mat.bumpScale = 0.045;
                mat.roughness = 0.30;
                mat.needsUpdate = true;
              } else if (mat.name.includes("SteamedRice")) {
                mat.bumpMap = pbr.riceBump;
                mat.bumpScale = 0.038;
                mat.needsUpdate = true;
              } else if (mat.name.includes("BananaLeaf")) {
                mat.bumpMap = pbr.leafBump;
                mat.bumpScale = 0.032;
                mat.needsUpdate = true;
              } else if (mat.name.includes("TempeBacem")) {
                mat.bumpMap = pbr.chickenBump;
                mat.bumpScale = 0.03;
                mat.needsUpdate = true;
              }
            }
          }
          if (child.name === "BoxLid") {
            kotakParts.lid = child;
            kotakParts.baseY.lid = child.position.y;
          } else if (child.name === "RiceMound") {
            kotakParts.rice = child;
            kotakParts.baseY.rice = child.position.y;
          } else if (child.name === "ChickenGrill") {
            kotakParts.chicken = child;
            kotakParts.baseY.chicken = child.position.y;
          } else if (child.name === "SambalCup") {
            kotakParts.sambal = child;
            kotakParts.baseY.sambal = child.position.y;
          } else if (child.name === "Lalapan") {
            kotakParts.lalapan = child;
            kotakParts.baseY.lalapan = child.position.y;
          } else if (child.name === "InnerTray") {
            kotakParts.tray = child;
            kotakParts.baseY.tray = child.position.y;
          }
        });
        scene.add(kotakGroup);
        markLoaded();
      },
      undefined,
      () => markLoaded()
    );

    // Pointer interactivity
    const pointerTarget = { x: 0, y: 0 };
    const pointerSmooth = { x: 0, y: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReduced) return;
      pointerTarget.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerTarget.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("resize", setRendererMetrics, { passive: true });

    let rafId = 0;
    let isDisposed = false;
    let smoothedProgress = scrollStateRef.current.progress;
    const targetCamPos = new THREE.Vector3();
    const targetCamLook = new THREE.Vector3();
    const currentCamPos = new THREE.Vector3();
    const currentCamLook = new THREE.Vector3();
    sampleCamera(smoothedProgress, getIsMobile(), currentCamPos, currentCamLook);
    camera.position.copy(currentCamPos);
    camera.lookAt(currentCamLook);

    const clock = new THREE.Clock();

    const renderFrame = () => {
      if (isDisposed) return;
      rafId = requestAnimationFrame(renderFrame);
      if (document.hidden) return;

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const damp = 1 - Math.exp(-7.0 * dt);

      smoothedProgress = THREE.MathUtils.lerp(
        smoothedProgress,
        scrollStateRef.current.progress,
        damp
      );
      pointerSmooth.x = THREE.MathUtils.lerp(pointerSmooth.x, pointerTarget.x, damp * 0.6);
      pointerSmooth.y = THREE.MathUtils.lerp(pointerSmooth.y, pointerTarget.y, damp * 0.6);

      const mobile = getIsMobile();
      sampleCamera(smoothedProgress, mobile, targetCamPos, targetCamLook);

      const parallaxAmp = mobile ? 0.14 : 0.42;
      targetCamPos.x += pointerSmooth.x * parallaxAmp;
      targetCamPos.y -= pointerSmooth.y * (parallaxAmp * 0.42);

      currentCamPos.lerp(targetCamPos, damp);
      currentCamLook.lerp(targetCamLook, damp);
      camera.position.copy(currentCamPos);
      camera.lookAt(currentCamLook);

      // Gentle Tugu architectural turn + warm uplight shimmer
      if (tuguGroup) {
        const scrollTurn = smoothedProgress * Math.PI * 0.45;
        const idle = prefersReduced ? 0 : Math.sin(elapsed * 0.35) * 0.04;
        tuguGroup.rotation.y = 0.36 + scrollTurn + idle + pointerSmooth.x * 0.08;
      }
      tuguUplight.intensity = prefersReduced
        ? 12
        : 11.5 + Math.sin(elapsed * 1.8) * 1.1;

      // Atmospheric floating dust motes drift
      if (!prefersReduced) {
        motes.position.y = Math.sin(elapsed * 0.4) * 0.18;
      }

      // Market beacons animate during Act 2
      const marketPresence =
        smoothstep(0.12, 0.25, smoothedProgress) *
        (1 - smoothstep(0.45, 0.58, smoothedProgress));
      beaconRefs.forEach((b, idx) => {
        const pulse = prefersReduced ? 0 : Math.sin(elapsed * 2.1 + idx * 1.4) * 0.04;
        b.group.scale.setScalar(0.8 + marketPresence * 0.28);
        b.ring.position.y = 0.1 + marketPresence * 0.14 + pulse;
        b.gem.rotation.y = elapsed * 0.8 + idx;
      });

      // Kotak Nasi Exploded View during Act 3
      const explodeIn = smoothstep(0.38, 0.55, smoothedProgress);
      const explodeOut = 1 - smoothstep(0.66, 0.77, smoothedProgress);
      const explode = explodeIn * explodeOut;

      if (kotakGroup) {
        const boxSpin = prefersReduced ? 0 : Math.sin(elapsed * 0.55) * 0.07;
        kotakGroup.rotation.y = -0.42 + explode * 0.65 + boxSpin + pointerSmooth.x * 0.14;
        kotakGroup.position.y = 0.46 + explode * 0.16;

        if (kotakParts.lid) {
          kotakParts.lid.position.y = (kotakParts.baseY.lid ?? 0) + explode * 1.24;
          kotakParts.lid.rotation.x = -explode * 0.24;
        }
        if (kotakParts.rice) {
          kotakParts.rice.position.y = (kotakParts.baseY.rice ?? 0) + explode * 0.52;
        }
        if (kotakParts.chicken) {
          kotakParts.chicken.position.y = (kotakParts.baseY.chicken ?? 0) + explode * 0.68;
        }
        if (kotakParts.sambal) {
          kotakParts.sambal.position.y = (kotakParts.baseY.sambal ?? 0) + explode * 0.58;
        }
        if (kotakParts.lalapan) {
          kotakParts.lalapan.position.y = (kotakParts.baseY.lalapan ?? 0) + explode * 0.48;
        }
        if (kotakParts.tray) {
          kotakParts.tray.position.y = (kotakParts.baseY.tray ?? 0) + explode * 0.22;
        }
      }

      // 3 Documents Fan during Act 4
      const docFan = smoothstep(0.68, 0.80, smoothedProgress);
      docsGroup.scale.setScalar(0.32 + docFan * 0.68);
      docsGroup.rotation.y = pointerSmooth.x * 0.12;
      docMeshes.forEach(({ mesh, cfg }, idx) => {
        const floatY = prefersReduced ? 0 : Math.sin(elapsed * 1.3 + idx * 1.1) * 0.035;
        mesh.position.set(
          cfg.restX * docFan,
          cfg.restY * docFan + floatY,
          cfg.restZ * docFan
        );
        mesh.rotation.set(
          -pointerSmooth.y * 0.05,
          cfg.restRotY * docFan,
          cfg.restRotZ * docFan
        );
      });

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("resize", setRendererMetrics);

      dracoLoader.dispose();
      envRT.dispose();
      pbr.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => {
            if (!mat) return;
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose();
            mat.dispose();
          });
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [scrollStateRef, onReady]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 h-dvh w-full overflow-hidden bg-[#1F1816]"
    />
  );
}
