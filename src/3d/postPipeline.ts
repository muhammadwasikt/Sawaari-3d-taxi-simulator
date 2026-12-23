import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Draws the scene once, multisampled, and keeps its depth for the passes that follow. */
class ScenePass extends Pass {
  readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
  });
  // A lamp head is lit from a hand's breadth and comes out hundreds of times too bright. Uncapped, its glow
  // fills the picture with white haze as the taxi nears each lamp and drops out as it passes
  private copy = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { source: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: 'uniform sampler2D source; varying vec2 vUv; void main() { vec4 c = texture2D(source, vUv); gl_FragColor = vec4(min(c.rgb, vec3(1.8)), c.a); }',
      depthTest: false,
      depthWrite: false,
    })
  );

  constructor(private scene: THREE.Scene, private camera: THREE.Camera) {
    super();
    this.needsSwap = false;
  }

  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
  }

  render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    (this.copy.material as THREE.ShaderMaterial).uniforms.source.value = this.target.texture;
    renderer.setRenderTarget(read);
    this.copy.render(renderer);
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    (this.copy.material as THREE.Material).dispose();
    this.copy.dispose();
  }
}

/** Contact shading, light bloom and edge smoothing for capable screens. Loaded only when enabled. */
export class PostPipeline {
  private composer: EffectComposer;
  private ao: GTAOPass | null = null;
  private bloom: UnrealBloomPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    withAmbientOcclusion: boolean
  ) {
    const size = renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer);
    const scenePass = new ScenePass(scene, camera);
    this.composer.addPass(scenePass);
    if (withAmbientOcclusion) {
      this.ao = new GTAOPass(scene, camera, size.x, size.y);
      // Normals come from the depth already drawn, so the scene is not rendered a second time
      this.ao.setGBuffer(scenePass.target.depthTexture!, undefined);
      this.ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.6, thickness: 1.2, scale: 1.1, samples: 12 });
      this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 });
      this.ao.blendIntensity = 0.85;
      this.composer.addPass(this.ao);
    }
    this.bloom = new UnrealBloomPass(size, 0.15, 0.3, 1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize(renderer);
  }

  setDarkness(darkness: number): void {
    // Lamps and signs flare after dark; by day the bright sky would only wash the street out
    this.bloom.enabled = darkness > 0.6;
    this.bloom.strength = darkness * 0.15;
  }

  resize(renderer: THREE.WebGLRenderer): void {
    const size = renderer.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(size.x, size.y);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
  }
}
