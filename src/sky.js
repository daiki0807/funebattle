// ============================================================
//  空（大気グラデーション + 太陽 + 手続き的な雲）
//  この空から環境マップを焼いて、海と船のPBR反射に使う
// ============================================================
import * as THREE from '../vendor/three.module.js';

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // 常に最遠面
}
`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;

uniform vec3  uTop;
uniform vec3  uHorizon;
uniform vec3  uSunDir;
uniform vec3  uSunColor;
uniform float uCloud;
uniform float uTime;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -1.0, 1.0);

  // 大気のグラデーション（地平線付近を厚く）
  float t = pow(clamp(h, 0.0, 1.0), 0.42);
  vec3 col = mix(uHorizon, uTop, t);

  // 地平線下は海面の色寄りに落とす
  col = mix(col * 0.55, col, smoothstep(-0.16, 0.02, h));

  float sd = max(dot(d, normalize(uSunDir)), 0.0);

  // 太陽まわりの散乱グロー
  col += uSunColor * pow(sd, 7.0) * 0.42;
  col += uSunColor * pow(sd, 1.6) * 0.10;

  // 雲（ドーム投影した2層のfbm）
  if (uCloud > 0.01 && h > -0.02) {
    vec2 uv = d.xz / max(h + 0.14, 0.06);
    float w = uTime * 0.004;
    float c1 = fbm(uv * 0.9 + vec2(w, w * 0.4));
    float c2 = fbm(uv * 2.3 - vec2(w * 1.7, w * 0.6));
    float clouds = smoothstep(0.52 - uCloud * 0.34, 0.92, c1 * 0.7 + c2 * 0.42);
    clouds *= smoothstep(-0.02, 0.20, h);

    float lit = pow(max(dot(d, normalize(uSunDir)), 0.0), 3.0);
    vec3 cloudCol = mix(vec3(0.34, 0.36, 0.40), vec3(1.05, 1.02, 0.98), 1.0 - uCloud * 0.72);
    cloudCol += uSunColor * lit * 0.55;
    col = mix(col, cloudCol, clouds * 0.94);
  }

  // 太陽本体
  float disc = smoothstep(0.99920, 0.99965, sd);
  col += uSunColor * disc * 9.0;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Sky {
  constructor() {
    this.uniforms = {
      uTop: { value: new THREE.Color(0.16, 0.36, 0.72) },
      uHorizon: { value: new THREE.Color(0.68, 0.82, 0.94) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.7) },
      uSunColor: { value: new THREE.Color(1.0, 0.95, 0.86) },
      uCloud: { value: 0.35 },
      uTime: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      toneMapped: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 32), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  apply(weather) {
    const u = this.uniforms;
    u.uTop.value.setRGB(...weather.skyTop);
    u.uHorizon.value.setRGB(...weather.skyHorizon);
    u.uSunDir.value.set(...weather.sunDir).normalize();
    u.uSunColor.value.setHex(weather.sunColor).convertSRGBToLinear();
    u.uCloud.value = weather.cloud;
  }

  // 空を環境マップに焼く
  bakeEnvironment(renderer) {
    if (this._pmrem) { this._pmrem.dispose(); }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const scene = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.SphereGeometry(60, 40, 28), this.material.clone());
    m.material.uniforms = this.uniforms; // 同じuniformを共有
    m.material.depthTest = false;
    m.material.depthWrite = false;
    scene.add(m);
    const rt = pmrem.fromScene(scene, 0.02, 0.5, 400);
    if (this._rt) this._rt.dispose();
    this._rt = rt;
    this._pmrem = pmrem;
    m.geometry.dispose();
    m.material.dispose();
    return rt.texture;
  }
}
