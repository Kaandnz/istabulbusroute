/**
 * Işık halesi: ekranın parlak yerleri küçültülüp bulanıklaştırılır, üstüne eklenir. Pencere, lamba,
 * köprü ve hatlar gece böyle ışıldar. Yazılar bundan sonra çizildiği için keskin kalır.
 */
import {
  CustomBlending,
  FramebufferTexture,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

const VERTEX = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Parlak yerler: eşiğin altı yavaşça kararır ki kenar titremesin. */
const BRIGHT = `
varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uStep; uniform float uFloor;
vec3 lit(vec2 at) {
  vec3 c = texture2D(uFrom, at).rgb;
  float top = max(c.r, max(c.g, c.b));
  return c * smoothstep(uFloor, uFloor + 0.42, top);
}
void main() {
  vec3 sum = lit(vUv + uStep * vec2(-1.0, -1.0)) + lit(vUv + uStep * vec2(1.0, -1.0)) + lit(vUv + uStep * vec2(-1.0, 1.0)) + lit(vUv + uStep);
  gl_FragColor = vec4(sum * 0.25, 1.0);
}`;
const BLUR = `
varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uStep;
void main() {
  vec3 sum = texture2D(uFrom, vUv).rgb * 0.227;
  sum += (texture2D(uFrom, vUv + uStep * 1.385).rgb + texture2D(uFrom, vUv - uStep * 1.385).rgb) * 0.316;
  sum += (texture2D(uFrom, vUv + uStep * 3.231).rgb + texture2D(uFrom, vUv - uStep * 3.231).rgb) * 0.07;
  gl_FragColor = vec4(sum, 1.0);
}`;
const MERGE = `
varying vec2 vUv; uniform sampler2D uA, uB, uC; uniform float uStrength;
void main() {
  vec3 glow = texture2D(uA, vUv).rgb * 0.5 + texture2D(uB, vUv).rgb * 0.62 + texture2D(uC, vUv).rgb * 0.7;
  gl_FragColor = vec4(glow * uStrength, 0.0);
}`;

/** Küçültme basamakları: yakın hale, orta hale, geniş ışıma. */
const LEVELS = [4, 10, 26];

export class Glow {
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: Mesh;
  private frame: FramebufferTexture | null = null;
  private levels: [WebGLRenderTarget, WebGLRenderTarget][] = [];
  private size = new Vector2();
  private corner = new Vector2();
  private bright = this.pass(BRIGHT, { uFloor: { value: 0.5 } });
  private blur = this.pass(BLUR, {});
  private merge = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: MERGE,
    uniforms: { uA: { value: null }, uB: { value: null }, uC: { value: null }, uStrength: { value: 1 } },
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });

  constructor() {
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.merge);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private pass(fragmentShader: string, own: object) {
    return new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader,
      uniforms: { uFrom: { value: null }, uStep: { value: new Vector2() }, ...own },
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    });
  }

  private fit(w: number, h: number) {
    if (this.size.x === w && this.size.y === h) return;
    this.free();
    this.size.set(w, h);
    this.frame = new FramebufferTexture(w, h);
    this.frame.minFilter = this.frame.magFilter = LinearFilter;
    this.levels = LEVELS.map((by) => {
      const make = () => new WebGLRenderTarget(Math.max(1, Math.round(w / by)), Math.max(1, Math.round(h / by)), { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
      return [make(), make()];
    });
  }

  private draw(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.scene, this.camera);
  }
  private feed(material: ShaderMaterial, from: Texture, x: number, y: number) {
    material.uniforms.uFrom.value = from;
    material.uniforms.uStep.value.set(x, y);
    return material;
  }

  /** `floor`: hangi parlaklıktan sonrası ışır. */
  render(renderer: WebGLRenderer, w: number, h: number, strength: number, floor: number) {
    this.fit(w, h);
    renderer.copyFramebufferToTexture(this.frame!, this.corner);
    this.bright.uniforms.uFloor.value = floor;
    let from: Texture = this.frame!;
    let size = { x: w, y: h };
    this.levels.forEach(([a, b], i) => {
      const first = i === 0;
      this.draw(renderer, this.feed(first ? this.bright : this.blur, from, (first ? 1 : 0.8) / size.x, first ? 1 / size.y : 0), a);
      this.draw(renderer, this.feed(this.blur, a.texture, 1 / a.width, 0), b);
      this.draw(renderer, this.feed(this.blur, b.texture, 0, 1 / a.height), a);
      from = a.texture;
      size = { x: a.width, y: a.height };
    });
    const { uniforms } = this.merge;
    [uniforms.uA.value, uniforms.uB.value, uniforms.uC.value] = this.levels.map(([a]) => a.texture);
    uniforms.uStrength.value = strength;
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, w, h);
    this.draw(renderer, this.merge, null);
  }

  free() {
    this.frame?.dispose();
    for (const pair of this.levels) for (const t of pair) t.dispose();
    this.levels = [];
    this.size.set(0, 0);
  }
  dispose() {
    this.free();
    for (const m of [this.bright, this.blur, this.merge]) m.dispose();
    this.quad.geometry.dispose();
  }
}
