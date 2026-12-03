import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace
} from 'three';
import { BRAND, createBrandLogoCanvas } from '../brand.js';
import { COURT, getNetHeight } from '../physics/court.js';

/**
 * Build the official FIP panoramic padel court, glass & wire-mesh cage,
 * catenary net, brand decals, and bright sunlit club terrace surroundings.
 */
export function createCourtMesh(externalLogoImg = null) {
  const group = new Group();

  // 1. Seamless curved sky dome (no flat horizon cutoff)
  const skyTex = createSkyTexture();
  const skyGeo = new CylinderGeometry(60, 60, 48, 28, 1, true);
  const skyMat = new MeshBasicMaterial({ map: skyTex, side: BackSide, depthWrite: false });
  const skyDome = new Mesh(skyGeo, skyMat);
  skyDome.position.y = 14;
  group.add(skyDome);

  // 2. Warm architectural club terrace floor + sleek dark-blue court apron
  const terraceTex = createTerraceTexture();
  const terrace = new Mesh(
    new PlaneGeometry(110, 110),
    new MeshLambertMaterial({ map: terraceTex })
  );
  terrace.rotation.x = -Math.PI / 2;
  terrace.position.y = -0.025;
  terrace.receiveShadow = true;
  group.add(terrace);

  const apron = new Mesh(
    new PlaneGeometry(13.2, 23.2),
    new MeshLambertMaterial({ color: BRAND.courtOutColor })
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.012;
  apron.receiveShadow = true;
  group.add(apron);

  // 3. Blue padel turf with baked AO vertex colors
  const turfTex = createTurfTexture(BRAND.courtColor);
  const turfGeo = new PlaneGeometry(COURT.HALF_W * 2, COURT.HALF_L * 2, 20, 40);
  turfGeo.rotateX(-Math.PI / 2);
  bakeFloorAO(turfGeo, COURT.HALF_W, COURT.HALF_L);

  const turf = new Mesh(
    turfGeo,
    new MeshLambertMaterial({ map: turfTex, vertexColors: true })
  );
  turf.receiveShadow = true;
  group.add(turf);

  // 4. Official Padel Court Lines (service lines +-6.95, center line + 20 cm extension)
  const lineMat = new MeshBasicMaterial({ color: 0xffffff });
  const addLine = (w, l, x, z) => {
    const m = new Mesh(new PlaneGeometry(w, l), lineMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.004, z);
    group.add(m);
  };
  addLine(COURT.HALF_W * 2, COURT.LINE_W, 0, COURT.SERVICE_Z);
  addLine(COURT.HALF_W * 2, COURT.LINE_W, 0, -COURT.SERVICE_Z);
  const centerLen = (COURT.SERVICE_Z + COURT.CENTER_EXT) * 2;
  addLine(COURT.LINE_W, centerLen, 0, 0);
  addLine(COURT.HALF_W * 2, COURT.LINE_W, 0, COURT.HALF_L - 0.025);
  addLine(COURT.HALF_W * 2, COURT.LINE_W, 0, -COURT.HALF_L + 0.025);
  addLine(COURT.LINE_W, COURT.HALF_L * 2, COURT.HALF_W - 0.025, 0);
  addLine(COURT.LINE_W, COURT.HALF_L * 2, -COURT.HALF_W + 0.025, 0);

  // 5. Net (0.88 m center -> 0.92 m posts) + branded tape band
  buildNet(group, externalLogoImg);

  // 6. Panoramic Tempered Glass + Welded Wire Mesh Cage + Dark Steel Posts
  buildCage(group, externalLogoImg);

  // 7. Bright club surround (hedges, club walls, benches, side-mounted floodlights)
  buildClubSurroundings(group);

  return group;
}

function bakeFloorAO(geo, halfW, halfL) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const edgeDist = Math.min(halfW - Math.abs(x), halfL - Math.abs(z));
    const netDist = Math.abs(z);
    const aoWall = Math.min(1, 0.82 + 0.18 * Math.min(1, edgeDist / 1.1));
    const aoNet = Math.min(1, 0.90 + 0.10 * Math.min(1, netDist / 0.85));
    const shade = Math.min(aoWall, aoNet);
    c.setRGB(shade, shade, shade);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
}

function buildNet(group, externalLogoImg) {
  const steelMat = new MeshStandardMaterial({
    color: BRAND.steelColor,
    roughness: 0.45,
    metalness: 0.6
  });

  const postGeo = new CylinderGeometry(0.045, 0.05, COURT.NET_POST_H + 0.06, 12);
  for (const sx of [-1, 1]) {
    const post = new Mesh(postGeo, steelMat);
    post.position.set(sx * (COURT.HALF_W + 0.08), (COURT.NET_POST_H + 0.06) / 2, 0);
    post.castShadow = true;
    group.add(post);
  }

  const segs = 20;
  const segW = (COURT.HALF_W * 2) / segs;
  const netMeshTex = createWireMeshTexture(64, 'rgba(30,41,59,0.55)', 6);
  netMeshTex.repeat.set(14, 4);
  const netBodyMat = new MeshBasicMaterial({
    map: netMeshTex,
    transparent: true,
    alphaTest: 0.18,
    side: DoubleSide
  });

  const tapeCanvas = createBrandLogoCanvas(512, 64, 'net');
  if (externalLogoImg) {
    const ctx = tapeCanvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 512, 64);
    ctx.drawImage(externalLogoImg, 176, 6, 160, 52);
  }
  const tapeTex = new CanvasTexture(tapeCanvas);
  tapeTex.colorSpace = SRGBColorSpace;
  const tapeMat = new MeshBasicMaterial({ map: tapeTex, side: DoubleSide });

  for (let i = 0; i < segs; i++) {
    const xL = -COURT.HALF_W + i * segW;
    const xC = xL + segW * 0.5;
    const h = getNetHeight(xC);

    const bodyH = h - COURT.NET_TAPE_H;
    const body = new Mesh(new PlaneGeometry(segW + 0.005, bodyH), netBodyMat);
    body.position.set(xC, bodyH * 0.5, 0);
    group.add(body);

    const tape = new Mesh(new BoxGeometry(segW + 0.006, COURT.NET_TAPE_H, 0.036), tapeMat);
    tape.position.set(xC, h - COURT.NET_TAPE_H * 0.5, 0);
    tape.castShadow = true;
    group.add(tape);
  }
}

function buildCage(group, externalLogoImg) {
  const steelMat = new MeshStandardMaterial({
    color: BRAND.steelColor,
    roughness: 0.4,
    metalness: 0.65
  });

  const glassFarMat = new MeshStandardMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.18,
    roughness: 0.08,
    metalness: 0.18,
    depthWrite: false,
    side: DoubleSide
  });

  const glassNearMat = new MeshStandardMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.06,
    roughness: 0.08,
    metalness: 0.12,
    depthWrite: false,
    side: DoubleSide
  });

  const glassEdgeMat = new MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.55
  });

  const streakTex = createReflectionStreakTexture();
  const streakMat = new MeshBasicMaterial({
    map: streakTex,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: DoubleSide
  });

  // Only 3 shared wire-mesh materials (eliminates 30 texture clones -> huge mobile FPS win!)
  const wireTexTop = createWireMeshTexture(128, 'rgba(148,163,184,0.88)', 8);
  wireTexTop.repeat.set(4, 2);
  const wireMatTopStrip = new MeshStandardMaterial({
    map: wireTexTop,
    alphaTest: 0.22,
    transparent: true,
    roughness: 0.35,
    metalness: 0.65,
    side: DoubleSide
  });

  const wireTexNear = createWireMeshTexture(128, 'rgba(148,163,184,0.85)', 8);
  wireTexNear.repeat.set(4, 2);
  const wireMatNearTop = new MeshBasicMaterial({
    map: wireTexNear,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: DoubleSide
  });

  const wireTexTall = createWireMeshTexture(128, 'rgba(148,163,184,0.86)', 8);
  wireTexTall.repeat.set(4, 6);
  const wireMatSideTall = new MeshStandardMaterial({
    map: wireTexTall,
    alphaTest: 0.22,
    transparent: true,
    roughness: 0.35,
    metalness: 0.65,
    side: DoubleSide
  });

  const addPost = (x, z, h, thick = 0.075) => {
    const post = new Mesh(new BoxGeometry(thick, h, thick), steelMat);
    post.position.set(x, h * 0.5, z);
    post.castShadow = true;
    group.add(post);
  };

  const addBeam = (x, y, z, w, d, h = 0.06) => {
    const beam = new Mesh(new BoxGeometry(w, h, d), steelMat);
    beam.position.set(x, y, z);
    group.add(beam);
  };

  // Panoramic Back Walls (z = +-10): corner columns only + subtle glass panel seams (no post slicing logo!)
  for (const zSign of [-1, 1]) {
    const zPos = zSign * COURT.HALF_L;
    const isNear = zSign === 1;
    const gMat = isNear ? glassNearMat : glassFarMat;

    // Corner steel columns
    addPost(-COURT.HALF_W, zPos, COURT.BACK_TOTAL_H, 0.085);
    addPost(COURT.HALF_W, zPos, COURT.BACK_TOTAL_H, 0.085);

    if (isNear) {
      // Near camera wall: ultra-clean thin top trim so players & ball stay 100% unobstructed
      addBeam(0, 3.01, zPos, COURT.HALF_W * 2, 0.04, 0.035);
      addBeam(0, COURT.BACK_TOTAL_H, zPos, COURT.HALF_W * 2 + 0.08, 0.04, 0.04);
    } else {
      addBeam(0, 3.02, zPos, COURT.HALF_W * 2, 0.065, 0.06);
      addBeam(0, COURT.BACK_TOTAL_H, zPos, COURT.HALF_W * 2 + 0.08, 0.075, 0.065);
      // Thin steel verticals only in the 3..4m top mesh band
      for (let i = 1; i < 5; i++) {
        const post = new Mesh(new BoxGeometry(0.05, 1.0, 0.05), steelMat);
        post.position.set(-COURT.HALF_W + i * 2.0, 3.5, zPos);
        group.add(post);
      }
    }

    for (let i = 0; i < 5; i++) {
      const cx = -COURT.HALF_W + 1.0 + i * 2.0;
      const gPanel = new Mesh(new PlaneGeometry(1.98, COURT.BACK_GLASS_H), gMat);
      gPanel.position.set(cx, COURT.BACK_GLASS_H * 0.5, zPos);
      group.add(gPanel);

      if (!isNear && i % 2 === 0) {
        const streak = new Mesh(new PlaneGeometry(1.9, COURT.BACK_GLASS_H - 0.15), streakMat);
        streak.position.set(cx, COURT.BACK_GLASS_H * 0.5, zPos + 0.01);
        group.add(streak);
      }

      // Subtle translucent glass seam between panoramic panes
      if (i > 0) {
        const seam = new Mesh(new BoxGeometry(0.018, COURT.BACK_GLASS_H, 0.018), glassEdgeMat);
        seam.position.set(-COURT.HALF_W + i * 2.0, COURT.BACK_GLASS_H * 0.5, zPos);
        group.add(seam);
      }

      // Top 3..4 m wire mesh strip
      const mPanel = new Mesh(
        new PlaneGeometry(1.96, 1.0),
        isNear ? wireMatNearTop : wireMatTopStrip
      );
      mPanel.position.set(cx, 3.5, zPos);
      group.add(mPanel);
    }

    // Far back-glass centered brand decal (100% unobstructed!)
    if (!isNear) {
      const decalCanvas = createBrandLogoCanvas(512, 192, 'glass');
      if (externalLogoImg) {
        const ctx = decalCanvas.getContext('2d');
        ctx.clearRect(0, 0, 512, 192);
        ctx.drawImage(externalLogoImg, 48, 24, 416, 144);
      }
      const decalTex = new CanvasTexture(decalCanvas);
      decalTex.colorSpace = SRGBColorSpace;
      const decal = new Mesh(
        new PlaneGeometry(3.6, 1.32),
        new MeshBasicMaterial({
          map: decalTex,
          transparent: true,
          depthWrite: false,
          side: DoubleSide
        })
      );
      decal.position.set(0, 1.65, zPos + 0.025);
      group.add(decal);
    }
  }

  // Side Walls (x = +-5): 2m tall 3m glass, 2m step 2m glass + 1m mesh, 12m center 3m mesh
  for (const xSign of [-1, 1]) {
    const xPos = xSign * COURT.HALF_W;
    for (let i = 1; i < 10; i++) {
      const z = -COURT.HALF_L + i * 2.0;
      addPost(xPos, z, COURT.SIDE_TOTAL_H, 0.065);
    }
    addBeam(xPos, COURT.SIDE_TOTAL_H, 0, 0.075, COURT.HALF_L * 2, 0.06);

    for (let i = 0; i < 10; i++) {
      const cz = -COURT.HALF_L + 1.0 + i * 2.0;
      const d = COURT.HALF_L - Math.abs(cz);

      if (d < 2.0) {
        const g = new Mesh(new PlaneGeometry(1.96, 3.0), glassFarMat);
        g.rotation.y = Math.PI / 2;
        g.position.set(xPos, 1.5, cz);
        group.add(g);

        const trim = new Mesh(new BoxGeometry(0.025, 0.025, 1.96), glassEdgeMat);
        trim.position.set(xPos, 2.98, cz);
        group.add(trim);
      } else if (d < 4.0) {
        const g = new Mesh(new PlaneGeometry(1.96, 2.0), glassFarMat);
        g.rotation.y = Math.PI / 2;
        g.position.set(xPos, 1.0, cz);
        group.add(g);

        // Crisp cyan-white top edge on the stepped 2m glass!
        const trim = new Mesh(new BoxGeometry(0.03, 0.035, 1.96), glassEdgeMat);
        trim.position.set(xPos, 2.0, cz);
        group.add(trim);

        const m = new Mesh(new PlaneGeometry(1.96, 1.0), wireMatTopStrip);
        m.rotation.y = Math.PI / 2;
        m.position.set(xPos, 2.5, cz);
        group.add(m);
      } else {
        const m = new Mesh(new PlaneGeometry(1.96, 3.0), wireMatSideTall);
        m.rotation.y = Math.PI / 2;
        m.position.set(xPos, 1.5, cz);
        group.add(m);
      }
    }
  }
}

function buildClubSurroundings(group) {
  const poleMat = new MeshStandardMaterial({ color: BRAND.steelColor, roughness: 0.45, metalness: 0.55 });
  const lampGlowMat = new MeshBasicMaterial({ color: 0xfef9c3 });

  // Authentic FIP side-wall floodlight masts at x = +-5.15, z = +-4.2
  const lightPositions = [
    [-5.18, -4.2],
    [5.18, -4.2],
    [-5.18, 4.2],
    [5.18, 4.2]
  ];
  for (const [lx, lz] of lightPositions) {
    const pole = new Mesh(new CylinderGeometry(0.055, 0.07, 5.8, 8), poleMat);
    pole.position.set(lx, 2.9, lz);
    group.add(pole);

    const armX = lx > 0 ? lx - 0.35 : lx + 0.35;
    const arm = new Mesh(new BoxGeometry(0.7, 0.07, 0.07), poleMat);
    arm.position.set((lx + armX) * 0.5, 5.75, lz);
    group.add(arm);

    const head = new Mesh(new BoxGeometry(0.45, 0.14, 0.55), poleMat);
    head.position.set(armX, 5.72, lz);
    head.rotation.z = lx > 0 ? 0.35 : -0.35;
    group.add(head);

    const glow = new Mesh(new PlaneGeometry(0.38, 0.46), lampGlowMat);
    glow.position.set(armX, 5.64, lz);
    glow.rotation.x = Math.PI / 2;
    glow.rotation.y = lx > 0 ? 0.35 : -0.35;
    group.add(glow);
  }

  // Player benches along side apron
  const benchMat = new MeshLambertMaterial({ color: 0x334155 });
  const seatMat = new MeshLambertMaterial({ color: BRAND.primaryColor });
  for (const sx of [-6.0, 6.0]) {
    for (const sz of [-2.8, 2.8]) {
      const base = new Mesh(new BoxGeometry(0.45, 0.32, 1.9), benchMat);
      base.position.set(sx, 0.16, sz);
      base.castShadow = true;
      group.add(base);

      const seat = new Mesh(new BoxGeometry(0.52, 0.07, 1.95), seatMat);
      seat.position.set(sx, 0.35, sz);
      group.add(seat);
    }
  }

  // Modern sunlit padel club perimeter hedges & low architectural wall (frames horizon cleanly!)
  const hedgeMat = new MeshLambertMaterial({ color: 0x2e7d32 });
  const planterMat = new MeshLambertMaterial({ color: 0x94a3b8 });
  const clubWallMat = new MeshLambertMaterial({ color: 0xe2e8f0 });

  // Far club terrace wall & greenery behind -Z
  const farWall = new Mesh(new BoxGeometry(36, 1.5, 0.6), clubWallMat);
  farWall.position.set(0, 0.75, -16.5);
  farWall.receiveShadow = true;
  group.add(farWall);

  const farHedge = new Mesh(new BoxGeometry(28, 1.0, 1.1), hedgeMat);
  farHedge.position.set(0, 0.5, -15.3);
  farHedge.castShadow = true;
  group.add(farHedge);

  // Side hedges & planters
  for (const sx of [-11.5, 11.5]) {
    const planter = new Mesh(new BoxGeometry(1.3, 0.42, 28), planterMat);
    planter.position.set(sx, 0.21, -1.5);
    group.add(planter);

    const hedge = new Mesh(new BoxGeometry(1.05, 0.9, 27.6), hedgeMat);
    hedge.position.set(sx, 0.85, -1.5);
    hedge.castShadow = true;
    group.add(hedge);
  }
}

function createTurfTexture(baseHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 3200; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(8, 16);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createTerraceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(100,116,139,0.22)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createWireMeshTexture(size = 128, strokeColor = '#94a3b8', cells = 8) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2;
  const step = size / cells;
  for (let i = 0; i <= cells; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearFilter;
  tex.anisotropy = 4;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createReflectionStreakTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 128, 256);
  grad.addColorStop(0.0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.30)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createSkyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#0ea5e9');
  grad.addColorStop(0.5, '#7dd3fc');
  grad.addColorStop(0.85, '#e0f2fe');
  grad.addColorStop(1.0, '#f1f5f9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
