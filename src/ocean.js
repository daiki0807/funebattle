// ============================================================
//  海面：Gerstner波（GPUで描画・CPUで同じ式を評価して船を浮かせる）
// ============================================================
import * as THREE from '../vendor/three.module.js';

const G = 9.81;
const NW = 6; // 波の数

// 基本の波成分（うねり→さざ波）
const BASE_WAVES = [
  { dir: [1.00, 0.26], len: 64.0, amp: 0.70, steep: 0.78, speed: 1.00 },
  { dir: [0.70, -0.71], len: 41.0, amp: 0.44, steep: 0.70, speed: 1.05 },
  { dir: [-0.32, 0.95], len: 26.0, amp: 0.25, steep: 0.60, speed: 1.10 },
  { dir: [0.93, 0.37], len: 16.0, amp: 0.140, steep: 0.50, speed: 1.18 },
  { dir: [-0.87, -0.49], len: 10.0, amp: 0.075, steep: 0.42, speed: 1.28 },
  { dir: [0.42, 0.91], len: 6.0, amp: 0.040, steep: 0.32, speed: 1.40 },
];

// --- 波の細かい凹凸用ノーマルマップを手続き生成 ---------------
function makeDetailNormalMap(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);

  // 周期的なパーリンノイズ
  const grid = 16;
  const grad = [];
  let s = 20260727 >>> 0;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  for (let i = 0; i < grid * grid; i++) { const a = rnd() * Math.PI * 2; grad.push(Math.cos(a), Math.sin(a)); }
  const gv = (ix, iy, dx, dy) => {
    const i = ((((iy % grid) + grid) % grid) * grid + (((ix % grid) + grid) % grid)) * 2;
    return grad[i] * dx + grad[i + 1] * dy;
  };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
    const u = fade(fx), v = fade(fy);
    return (gv(X, Y, fx, fy) * (1 - u) + gv(X + 1, Y, fx - 1, fy) * u) * (1 - v)
         + (gv(X, Y + 1, fx, fy - 1) * (1 - u) + gv(X + 1, Y + 1, fx - 1, fy - 1) * u) * v;
  };
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0, amp = 1, f = 4;
      for (let o = 0; o < 4; o++) {
        v += perlin((x / size) * grid * (f / 4), (y / size) * grid * (f / 4)) * amp;
        amp *= 0.48; f *= 2;
      }
      H[y * size + x] = v;
    }
  }
  const at = (x, y) => H[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  const str = 2.6;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * str;
      const dy = (at(x, y + 1) - at(x, y - 1)) * str;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// --- 海面グリッド（XZ平面・原点中心）--------------------------
function makeGrid(size, seg) {
  const g = new THREE.BufferGeometry();
  const n = seg + 1;
  const pos = new Float32Array(n * n * 3);
  const nor = new Float32Array(n * n * 3);
  let p = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      // 中心を密に、外周を粗くして遠景まで伸ばす（非線形分布）
      const u = (i / seg) * 2 - 1, v = (j / seg) * 2 - 1;
      const fx = Math.sign(u) * Math.pow(Math.abs(u), 1.6);
      const fz = Math.sign(v) * Math.pow(Math.abs(v), 1.6);
      pos[p] = fx * size * 0.5;
      pos[p + 1] = 0;
      pos[p + 2] = fz * size * 0.5;
      nor[p] = 0; nor[p + 1] = 1; nor[p + 2] = 0;
      p += 3;
    }
  }
  const idx = [];
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), size);
  return g;
}

export class Ocean {
  constructor(quality = 1) {
    this.time = 0;
    this.waveScale = 1;
    this.windSpeed = 1;
    this.waves = BASE_WAVES.map(w => ({ ...w }));

    const seg = quality >= 1 ? 340 : 200;
    const size = 3000;
    this.geometry = makeGrid(size, seg);

    this.detail = makeDetailNormalMap(256);

    this.uniforms = {
      uTime: { value: 0 },
      uWaveA: { value: Array.from({ length: NW }, () => new THREE.Vector4()) },
      uWaveB: { value: Array.from({ length: NW }, () => new THREE.Vector2()) },
      uDetail: { value: this.detail },
      uDeep: { value: new THREE.Color(0x0a2a3e) },
      uShallow: { value: new THREE.Color(0x1d6f83) },
      uFoam: { value: new THREE.Color(0xeef6f8) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.7) },
      uCamPos: { value: new THREE.Vector3() },
      uFoamAmt: { value: 1.0 },
    };

    const mat = new THREE.MeshStandardMaterial({
      color: 0x2a6d84,
      roughness: 0.10,
      metalness: 0.0,
      envMapIntensity: 1.55,
    });

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', /* glsl */`
          #include <common>
          uniform float uTime;
          uniform vec4  uWaveA[${NW}];
          uniform vec2  uWaveB[${NW}];
          varying vec3  vWPos;
          varying vec3  vWNormal;
          varying float vFoam;
          varying float vHeight;
        `)
        .replace('#include <beginnormal_vertex>', /* glsl */`
          vec3 wp0 = (modelMatrix * vec4(position, 1.0)).xyz;
          vec3 gDisp = vec3(0.0);
          vec3 gNorm = vec3(0.0, 1.0, 0.0);
          float gFoam = 0.0;
          for (int i = 0; i < ${NW}; i++) {
            vec2  dir  = normalize(uWaveA[i].xy);
            float amp  = uWaveA[i].z;
            float k    = uWaveA[i].w;          // 波数 2pi/L
            float Q    = uWaveB[i].x;          // 尖り
            float w    = uWaveB[i].y;          // 角速度
            float ph   = k * dot(dir, wp0.xz) - w * uTime;
            float c    = cos(ph), s = sin(ph);
            gDisp.x += Q * amp * dir.x * c;
            gDisp.z += Q * amp * dir.y * c;
            gDisp.y += amp * s;
            float wa = k * amp;
            gNorm.x -= dir.x * wa * c;
            gNorm.z -= dir.y * wa * c;
            gNorm.y -= Q * wa * s;
            gFoam   += Q * wa * s;
          }
          gNorm = normalize(gNorm);
          vWNormal = gNorm;
          vFoam = gFoam;
          vHeight = gDisp.y;
          vWPos = wp0 + gDisp;
          vec3 objectNormal = gNorm;
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3( tangent.xyz );
          #endif
        `)
        .replace('#include <begin_vertex>', /* glsl */`
          vec3 transformed = position + gDisp;
        `);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */`
          #include <common>
          uniform sampler2D uDetail;
          uniform float uTime;
          uniform vec3  uDeep;
          uniform vec3  uShallow;
          uniform vec3  uFoam;
          uniform vec3  uSunDir;
          uniform vec3  uCamPos;
          uniform float uFoamAmt;
          varying vec3  vWPos;
          varying vec3  vWNormal;
          varying float vFoam;
          varying float vHeight;

          vec3 detailNormal(vec2 uv, float scale, vec2 flow) {
            vec3 n = texture2D(uDetail, uv * scale + flow).xyz * 2.0 - 1.0;
            return n;
          }
        `)
        .replace('#include <normal_fragment_maps>', /* glsl */`
          {
            float dist = distance(vWPos, uCamPos);
            float fade = exp(-dist * 0.0016);

            vec2 uv = vWPos.xz;
            vec3 d1 = detailNormal(uv, 0.055, vec2( 0.010, 0.006) * uTime);
            vec3 d2 = detailNormal(uv, 0.170, vec2(-0.016, 0.013) * uTime);
            vec3 d3 = detailNormal(uv, 0.460, vec2( 0.030,-0.022) * uTime);
            vec2 dxy = d1.xy * 0.85 + d2.xy * 0.55 + d3.xy * 0.30 * fade;
            dxy *= (0.55 + 0.75 * fade);

            vec3 N = normalize(vWNormal);
            vec3 T = normalize(cross(vec3(0.0, 0.0, 1.0), N));
            vec3 B = normalize(cross(N, T));
            vec3 wn = normalize(N + (T * dxy.x + B * dxy.y) * 0.55);
            normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
          }
        `)
        .replace('#include <map_fragment>', /* glsl */`
          {
            float dist = distance(vWPos, uCamPos);
            vec3 V = normalize(uCamPos - vWPos);
            float fres = pow(1.0 - clamp(dot(V, normalize(vWNormal)), 0.0, 1.0), 3.2);

            // 見込み角による色の変化（真下は光が透って明るく、寝かせるほど深い色）
            vec3 base = mix(uShallow, uDeep, clamp(fres * 0.92, 0.0, 1.0));

            // 波の峰の透過光（サブサーフェス風）
            float sss = clamp(vHeight * 0.55 + 0.25, 0.0, 1.0);
            sss *= pow(clamp(dot(normalize(uSunDir), -V) * 0.5 + 0.5, 0.0, 1.0), 2.0);
            base += vec3(0.05, 0.24, 0.20) * sss * 0.85;

            // 白波
            float foam = smoothstep(0.62, 0.98, vFoam) * uFoamAmt;
            float crestNoise = texture2D(uDetail, vWPos.xz * 0.09 + vec2(0.01, 0.008) * uTime).z;
            foam *= smoothstep(0.25, 0.75, crestNoise + 0.25);
            foam = clamp(foam, 0.0, 1.0);
            base = mix(base, uFoam, foam * 0.92);

            diffuseColor.rgb = base;
            vFoamOut = foam;
          }
        `)
        .replace('#include <roughnessmap_fragment>', /* glsl */`
          float roughnessFactor = roughness;
          {
            float d = distance(vWPos, uCamPos);
            roughnessFactor = mix(roughness, 0.17, clamp(d * 0.0011, 0.0, 1.0));
            roughnessFactor = mix(roughnessFactor, 0.92, vFoamOut);
          }
        `)
        .replace('void main() {', 'float vFoamOut = 0.0;\nvoid main() {');

      this.shader = shader;
    };

    mat.customProgramCacheKey = () => 'ocean-gerstner-v1';
    this.material = mat;

    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;

    this.setWeather({ waveScale: 1, windSpeed: 1 });
  }

  setWeather(w) {
    this.waveScale = w.waveScale ?? 1;
    this.windSpeed = w.windSpeed ?? 1;
    // うねりは天候で大きく、さざ波はあまり変えない
    this.waves = BASE_WAVES.map((b, i) => {
      const bias = 1 - i / (NW * 1.6);
      return { ...b, amp: b.amp * (1 + (this.waveScale - 1) * bias) };
    });
    this._applyWaves();
    if (w.fogColor !== undefined) this.uniforms.uFoamAmt.value = 1;
  }

  // うねりの向きを風下へ揃える（戦闘開始時などに一度だけ呼ぶ。
  // 途中で回すと波が横滑りして見えるので、戦闘中の風の振れには追随させない）
  setWindDir(fromYaw) {
    // 風が吹いていく向き。BASE_WAVES の1本目(+X寄り)を基準に回す
    this.waveYaw = fromYaw + Math.PI - Math.atan2(BASE_WAVES[0].dir[0], BASE_WAVES[0].dir[1]);
    this._applyWaves();
  }

  _applyWaves() {
    const rot = this.waveYaw || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const A = this.uniforms.uWaveA.value, B = this.uniforms.uWaveB.value;
    this.cpu = [];
    for (let i = 0; i < NW; i++) {
      const w2 = this.waves[i];
      const d = new THREE.Vector2(w2.dir[0], w2.dir[1]).normalize();
      // 波の進行方向は (x, z) 平面。yaw と同じ向きに回す
      d.set(d.x * cs + d.y * sn, -d.x * sn + d.y * cs);
      const k = (Math.PI * 2) / w2.len;
      const omega = Math.sqrt(G * k) * w2.speed * (0.85 + this.windSpeed * 0.15);
      const Q = w2.steep / (k * w2.amp * NW);
      A[i].set(d.x, d.y, w2.amp, k);
      B[i].set(Q, omega);
      this.cpu.push({ dx: d.x, dy: d.y, amp: w2.amp, k, Q, omega });
    }
  }

  setSun(dir) { this.uniforms.uSunDir.value.copy(dir); }

  setPalette(deep, shallow, foam) {
    this.uniforms.uDeep.value.setHex(deep).convertSRGBToLinear();
    this.uniforms.uShallow.value.setHex(shallow).convertSRGBToLinear();
    this.uniforms.uFoam.value.setHex(foam).convertSRGBToLinear();
  }

  update(dt, camera) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (camera) {
      this.uniforms.uCamPos.value.copy(camera.position);
      // グリッドをカメラ追従（格子サイズにスナップして継ぎ目を出さない）
      const snap = 8;
      this.mesh.position.x = Math.round(camera.position.x / snap) * snap;
      this.mesh.position.z = Math.round(camera.position.z / snap) * snap;
    }
  }

  // --- CPU側の波の評価 ---------------------------------------
  // Gerstner波は水平にもずれるので、逆算を数回反復して近似する
  _disp(x0, z0, out) {
    let dx = 0, dy = 0, dz = 0;
    const t = this.time;
    for (let i = 0; i < NW; i++) {
      const w = this.cpu[i];
      const ph = w.k * (w.dx * x0 + w.dy * z0) - w.omega * t;
      const c = Math.cos(ph), s = Math.sin(ph);
      dx += w.Q * w.amp * w.dx * c;
      dz += w.Q * w.amp * w.dy * c;
      dy += w.amp * s;
    }
    out.x = dx; out.y = dy; out.z = dz;
  }

  heightAt(x, z) {
    const d = _tmpD;
    let px = x, pz = z;
    for (let it = 0; it < 3; it++) {
      this._disp(px, pz, d);
      px = x - d.x; pz = z - d.z;
    }
    this._disp(px, pz, d);
    return d.y;
  }

  normalAt(x, z, out) {
    const t = this.time;
    let px = x, pz = z;
    const d = _tmpD;
    for (let it = 0; it < 3; it++) {
      this._disp(px, pz, d);
      px = x - d.x; pz = z - d.z;
    }
    let nx = 0, ny = 1, nz = 0;
    for (let i = 0; i < NW; i++) {
      const w = this.cpu[i];
      const ph = w.k * (w.dx * px + w.dy * pz) - w.omega * t;
      const c = Math.cos(ph), s = Math.sin(ph);
      const wa = w.k * w.amp;
      nx -= w.dx * wa * c;
      nz -= w.dy * wa * c;
      ny -= w.Q * wa * s;
    }
    out.set(nx, ny, nz).normalize();
    return out;
  }
}

const _tmpD = { x: 0, y: 0, z: 0 };

// --- 遠景の海（水平線を埋める平面）----------------------------
export function makeFarSea(color = 0x1b4f63) {
  const g = new THREE.PlaneGeometry(40000, 40000, 1, 1);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({
    color, roughness: 0.28, metalness: 0.0, envMapIntensity: 1.0,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.y = -8;
  mesh.renderOrder = 0;
  mesh.frustumCulled = false;
  return mesh;
}
