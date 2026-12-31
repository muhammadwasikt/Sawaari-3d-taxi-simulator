import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { cloudDome, look as trial } from './look';
import { lightMirror } from './vehicles/streetMirror';
import { skyDome, skyKey, skyKnown, skyPhoto } from './skyPhoto';
import type { CityPalette, TimeOfDay, WeatherMode } from '../types';

interface SkyLook {
  /** Sun height above the horizon, degrees. */
  sunElevation: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  exposure: number;
  /** Share of the street that the sun reaches; stands in for shadows where none are drawn. */
  sunlit: number;
  /** Sun share and sky light on the lightest quality, which has no reflections to light the street with. */
  plain: [sun: number, hemi: number];
  fog: string;
  fogNear: number;
  fogFar: number;
  /** 0 in daylight, 1 at night: drives street lamps, windows and headlights. */
  darkness: number;
  /** Physical sky parameters, or a painted zenith/horizon gradient. */
  sky:
    | { turbidity: number; rayleigh: number; mie: number; mieG: number }
    | { zenith: string; horizon: string; stars: boolean };
}

const [_at, _right, _over, _back, _zero] = Array.from({ length: 5 }, () => new THREE.Vector3());
/** Light from everywhere at night, far from any lamp and what lamps add. */
const LAMP_FILL = [0.7, 1.4];
const _cool = new THREE.Color(0xc4d8ff);
const _glow = new THREE.Color(0xf2b48e);
const _up = new THREE.Vector3(0, 1, 0);
const _axes = new THREE.Matrix4();

/**
 * Beyond the shadow area three.js lights everything fully, which shows as a pale band that
 * runs ahead of the car. Here the shadows fade into the average light of the street instead.
 * A light asks for it with `shadow.intensity` = 1 + that light.
 */
function softShadowBorder(): void {
  const whole = 'return mix( 1.0, shadow, shadowIntensity );';
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!chunk.includes(whole)) return;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replaceAll(
    whole,
    `if ( shadowIntensity > 1.0 ) {
				vec2 border = abs( shadowCoord.xy * 2.0 - 1.0 );
				return mix( shadow, shadowIntensity - 1.0, smoothstep( 0.78, 0.99, max( border.x, border.y ) ) );
			}
			${whole}`
  );
}
softShadowBorder();

/**
 * Without reflections (the lightest quality) a surface needs no shine either: the calculation
 * of highlights is the dearest part of a pixel, and there is hardly anything to see of it.
 */
{
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  const shine = /vec3 specularBRDF = BRDF_GGX\([\s\S]*?multiScatteringCompensation;/;
  const coat = /clearcoatSpecularDirect \+= ccIrradiance[^;]*;/;
  THREE.ShaderChunk.lights_physical_pars_fragment = chunk
    .replace(shine, (s) => `#ifdef USE_ENVMAP\n${s}\n#endif`)
    .replace(coat, (s) => `#ifdef USE_ENVMAP\n${s}\n#endif`);
}

/** Without a radius one look at the shadow picture is enough: the edge of a house's shadow, for weak devices. */
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  '// Hardware PCF with LinearFilter gives us 4-tap filtering per sample',
  'if ( shadowRadius == 0.0 ) return texture( shadowMap, shadowCoord.xyz );'
);

/** The film curve, then clearer colours: the curve alone turns a sunny street grey. */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
	vec3 c = ACESFilmicToneMapping( color );
	float grey = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
${trial.next ? `// Film: less colour, deeper darks, cool shade and warm light
	c = mix( vec3( grey ), c, 0.98 );
	c *= mix( vec3( 0.97, 1.0, 1.05 ), vec3( 1.03, 1.0, 0.95 ), smoothstep( 0.06, 0.6, grey ) );
	return clamp( mix( c, c * c * ( 3.0 - 2.0 * c ), 0.34 ), 0.0, 1.0 );` : `c = mix( vec3( grey ), c, 1.22 );
	return clamp( mix( c, c * c * ( 3.0 - 2.0 * c ), 0.18 ), 0.0, 1.0 );`}
}`
);

/** One bad number in a shader spreads: through blurs and reflections into every surface. None leaves a material. */
THREE.ShaderChunk.tonemapping_fragment = `gl_FragColor = min( max( gl_FragColor, vec4( 0.0 ) ), vec4( 64.0 ) );\n${THREE.ShaderChunk.tonemapping_fragment}`;

/** Brightest light the reflections may take from the sky. The sun itself is a lamp of its own. */
const SKY_MAX = 12;

/** The sky of three.js without numbers that a phone's graphics chip cannot hold. */
function safeSky(): Sky {
  const sky = new Sky();
  const { material } = sky;
  // Its own clouds are pink ellipses; ours lie on a dome of their own
  if (trial.next && material.uniforms.cloudCoverage) material.uniforms.cloudCoverage.value = 0;
  material.fragmentShader = material.fragmentShader
    // The cosine of the zenith can come out a hair above 1, and its angle is then not a number
    .replaceAll('acos( max( 0.0, direction.y ) )', 'acos( clamp( direction.y, 0.0, 1.0 ) )')
    .replaceAll('acos( direction.y )', 'acos( clamp( direction.y, -1.0, 1.0 ) )')
    .replace(/gl_FragColor = vec4\( texColor, 1\.0 \);/, `vec3 skyLight = min( max( texColor, vec3( 0.0 ) ), vec3( ${SKY_MAX.toFixed(1)} ) );
			// A clear blue down to the roofs; as calculated it is nearly white there
			float glare = dot( skyLight, vec3( 0.2126, 0.7152, 0.0722 ) );
			// Around a low sun the colour stays: gold instead of a white hole
			skyLight = mix( vec3( glare ), skyLight, 1.0 + 0.35 + 0.5 * smoothstep( 0.8, 3.0, glare ) ) / ( 1.0 + 0.6 * max( glare - 0.7, 0.0 ) );
			gl_FragColor = vec4( max( skyLight, vec3( 0.0 ) ) * 0.62, 1.0 );`);
  return sky;
}

/** Half a globe that wears a photographed sky and fades into the haze of the street at its foot. */
function photographedDome(): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
  const haze = new THREE.Color();
  const material = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.haze = { value: haze };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 haze;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix( haze, diffuseColor.rgb, smoothstep( 0.0, 0.16, vMapUv.y ) );');
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(890, 48, 14, 0, Math.PI * 2, 0, Math.PI / 2 + 0.03), material);
  dome.frustumCulled = false;
  dome.renderOrder = 9;
  dome.userData.haze = haze;
  return dome;
}

/** Lower sun, bluer shade, more haze and more reflection, for the air of each city. */
function naturalLook(time: TimeOfDay, weather: WeatherMode, base: SkyLook, air: NonNullable<CityPalette['air']>): SkyLook {
  if (weather === 'rain') return time === 'night' ? { ...base, fogNear: 12, fogFar: 230, exposure: 1.32, envIntensity: 1.9 } : { ...base, fogNear: 18, fogFar: 300 };
  if (time === 'night') return air === 'dusty' ? { ...base, exposure: 1.4, fogFar: 380, fog: '#1c1a20' } : { ...base, exposure: 1.36, fogFar: 420 };
  if (time === 'sunset') {
    const evening: SkyLook = {
      ...base, sunElevation: 12, sunColor: 0xffa562, sunIntensity: 6.8, hemiSky: 0x9fb2e6, hemiGround: 0x8a5a44, hemiIntensity: 2.5, envIntensity: 0.4, exposure: 1.22, plain: [1.05, 2.8],
      fog: '#e0a07c', fogNear: 30, fogFar: 540, sky: { turbidity: 8, rayleigh: 2.7, mie: 0.007, mieG: 0.86 },
    };
    if (air === 'soft') return { ...evening, sunColor: 0xffb78c, sunIntensity: 5.6, hemiSky: 0xb0b6d8, hemiGround: 0x7d6660, hemiIntensity: 2.8, fog: '#cfa9a0', fogNear: 25, fogFar: 460, sky: { turbidity: 6, rayleigh: 3.4, mie: 0.006, mieG: 0.8 } };
    if (air === 'dusty') return { ...evening, sunColor: 0xffb478, sunIntensity: 6.6, hemiSky: 0xc4b0b4, hemiGround: 0x937558, fog: '#e29c62', fogNear: 20, fogFar: 430, sky: { turbidity: 12, rayleigh: 2.2, mie: 0.012, mieG: 0.86 } };
    return evening;
  }
  const day: SkyLook = {
    ...base, sunElevation: 37, sunColor: 0xffdba6, sunIntensity: 7.8, hemiSky: 0xe3e7ee, hemiGround: 0xbfa98c, hemiIntensity: 2.5, envIntensity: 0.2, exposure: 0.98, sunlit: 0.42,
    plain: [0.86, 2.85], fog: '#b4c3d3', fogNear: 35, fogFar: 760, sky: { turbidity: 3.4, rayleigh: 1.25, mie: 0.004, mieG: 0.82 },
  };
  if (air === 'soft') return { ...day, sunElevation: 33, sunColor: 0xfff0dc, sunIntensity: 6, hemiSky: 0xdde5ee, hemiGround: 0xaea69a, hemiIntensity: 2.7, fog: '#c2cbd2', fogNear: 25, fogFar: 600, sky: { turbidity: 6, rayleigh: 0.9, mie: 0.006, mieG: 0.8 } };
  if (air === 'dusty') return { ...day, sunElevation: 44, sunColor: 0xffd08e, sunIntensity: 8.2, hemiSky: 0xefe0c6, hemiGround: 0xd2ac78, hemiIntensity: 2.3, fog: '#dcc8a2', fogNear: 20, fogFar: 520, sky: { turbidity: 9, rayleigh: 1.1, mie: 0.008, mieG: 0.8 } };
  return day;
}

function skyLook(time: TimeOfDay, weather: WeatherMode, palette: CityPalette): SkyLook {
  const base = usualLook(time, weather, palette);
  const natural = trial.next ? naturalLook(time, weather, base, palette.air ?? 'clear') : base;
  return trial.hd && skyKnown(skyKey(time, weather)) ? photoLook(time, weather, natural) : natural;
}

const EVENING_HAZE = new THREE.Color('#a79aa6');

/** Light out of a photographed sky, 1 on average: little is left for the even light from above. */
function photoLook(time: TimeOfDay, weather: WeatherMode, base: SkyLook): SkyLook {
  if (time === 'night') return { ...base, envIntensity: weather === 'rain' ? 0.3 : 0.22 };
  if (weather === 'rain') return { ...base, hemiIntensity: 0.4, envIntensity: time === 'sunset' ? 0.46 : 0.95, exposure: time === 'sunset' ? base.exposure : 1.12 };
  // The haze takes the grey violet of the photographed evening: towers far away stood orange before it
  if (time === 'sunset') return { ...base, hemiIntensity: 0.7, envIntensity: 0.62, fog: `#${new THREE.Color(base.fog).lerp(EVENING_HAZE, 0.65).getHexString()}`, fogFar: base.fogFar * 1.3 };
  return { ...base, hemiIntensity: 0.55, envIntensity: 0.68 };
}

function usualLook(time: TimeOfDay, weather: WeatherMode, palette: CityPalette): SkyLook {
  const rain = weather === 'rain';
  if (time === 'night') {
    return {
      sunElevation: 50,
      sunColor: 0x9fb8e8,
      sunIntensity: rain ? 0.1 : 0.22,
      hemiSky: 0x5a6a8c,
      hemiGround: 0x4a3c2c,
      hemiIntensity: rain ? 2.1 : 1.1,
      envIntensity: rain ? 2.4 : 1.6,
      exposure: 1.25,
      sunlit: rain ? 0.5 : 0.1,
      plain: [0.5, 0],
      fog: rain ? '#171b22' : '#141a26',
      fogNear: rain ? 25 : 60,
      fogFar: rain ? 260 : 480,
      darkness: 1,
      sky: rain
        ? { zenith: '#0d1016', horizon: '#20222a', stars: false }
        : { zenith: '#050914', horizon: '#18213a', stars: true },
    };
  }
  if (rain) {
    const sunset = time === 'sunset';
    return {
      sunElevation: 48,
      sunColor: 0xdfe6ee,
      sunIntensity: sunset ? 0.25 : 0.45,
      hemiSky: 0xc4ced8,
      hemiGround: 0x4b4a48,
      hemiIntensity: 0.35,
      envIntensity: sunset ? 0.6 : 0.95,
      exposure: 0.95,
      sunlit: 0.5,
      plain: sunset ? [0.5, 1.6] : [0.5, 3.8],
      fog: sunset ? '#77706f' : '#9aa3ab',
      fogNear: 30,
      fogFar: 380,
      darkness: sunset ? 0.7 : 0.25,
      sky: sunset
        ? { zenith: '#4f545e', horizon: '#8b8380', stars: false }
        : { zenith: '#7d868f', horizon: '#b4bbc1', stars: false },
    };
  }
  if (time === 'sunset') {
    return {
      sunElevation: 13,
      sunColor: 0xffb070,
      sunIntensity: 4.6,
      hemiSky: 0xe6bda6,
      hemiGround: 0x3a2d2a,
      hemiIntensity: 1.8,
      envIntensity: 0.42,
      exposure: 1.08,
      sunlit: 0.2,
      plain: [1, 3.1],
      fog: '#c79a83',
      fogNear: 70,
      fogFar: 620,
      darkness: 0.5,
      sky: { turbidity: 7, rayleigh: 2.4, mie: 0.006, mieG: 0.84 },
    };
  }
  return {
    sunElevation: 50,
    sunColor: 0xfff0d6,
    sunIntensity: 5.6,
    hemiSky: 0xfbf7f0,
    // Warm light that the sunny pavement and walls throw back into the shade
    hemiGround: 0xc9b79c,
    hemiIntensity: 3.3,
    envIntensity: 0.1,
    exposure: 0.92,
    sunlit: 0.55,
    plain: [1, 3.8],
    fog: palette.fogColor,
    fogNear: 110,
    fogFar: 900,
    darkness: 0,
    sky: { turbidity: 2, rayleigh: 1.5, mie: 0.003, mieG: 0.8 },
  };
}

/** From here on real lamps burn. Their number is built into every shader. */
export const LAMPS_FROM = 0.2;
export const darknessAt = (time: TimeOfDay, weather: WeatherMode, palette: CityPalette): number => skyLook(time, weather, palette).darkness;

function gradientSkyTexture(zenith: string, horizon: string, haze: string, stars: boolean, overcast: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = stars ? 2048 : 4;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0, zenith);
  // Under rain clouds the haze reaches up behind the towers it hides
  if (overcast) grad.addColorStop(0.2, haze);
  else {
    grad.addColorStop(0.36, horizon);
    grad.addColorStop(0.47, haze);
  }
  grad.addColorStop(1, haze);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, 1024);
  if (stars) {
    let s = 99;
    const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 420; i++) {
      const y = rand() * 380;
      ctx.fillStyle = `rgba(225,232,255,${(1 - y / 420) * (0.15 + rand() * 0.55)})`;
      const r = rand() > 0.94 ? 1.6 : 0.9;
      ctx.fillRect(rand() * 2048, y, r, r);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sky, sun, ambient light and reflections, all derived from the same time of day and weather. */
export class Atmosphere {
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  readonly sunDirection = new THREE.Vector3(0.45, 0.48, 0.75).normalize();
  /** Compass direction of the sun; every city has its own, so that it shines into the street where the game starts. */
  sunAzimuth = THREE.MathUtils.degToRad(148);
  /** The low sun has to look into the street between the houses. */
  trialTurn = 0;
  eveningAzimuth = THREE.MathUtils.degToRad(148);
  darkness = 0;
  /** Haze closes in at this distance on weak devices. */
  viewRangeM = Infinity;
  /** Plain sky light instead of reflections, the cheapest way to light everything. */
  plainLight = false;
  /** Without shadows the sun is dimmed, so that the street is as bright on average as with them. */
  shadows = true;
  /** No lamp lights the street by itself; their light comes from everywhere. */
  lampless = false;
  /** One shadow picture of the whole city that does not move. */
  standing = false;
  /** How dark the standing shadows are, 1 without any sun in them. */
  private standShade = 1;
  private look: SkyLook | null = null;

  private hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.5);
  private sky = safeSky();
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private clouds: ReturnType<typeof cloudDome> | null = null;
  private photoDome: ReturnType<typeof photographedDome> | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  /** Reflections in half the size, with nothing kept for the next ones. */
  small = false;
  private environment: THREE.WebGLRenderTarget | null = null;
  private environmentFor = '';
  /** Set when this device's reflections came out as nonsense; the plain light takes over for good. */
  reflectionsBroken = false;
  onBroken: (() => void) | null = null;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene
  ) {
    this.sky.scale.setScalar(1800);
    this.sky.frustumCulled = false;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(900, 32, 24),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false })
    );
    this.dome.frustumCulled = false;
    // Last of the solid things: its long calculation then runs only where nothing stands before it
    this.dome.renderOrder = this.sky.renderOrder = 9;
    scene.add(this.sky, this.dome, this.hemi, this.sun, this.sun.target);
  }

  apply(time: TimeOfDay, weather: WeatherMode, palette: CityPalette): void {
    const look = skyLook(time, weather, palette);
    this.darkness = look.darkness;
    this.sunDirection.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - look.sunElevation),
      time === 'sunset' ? this.eveningAzimuth : this.sunAzimuth + (trial.next ? this.trialTurn : 0)
    );

    const physical = 'turbidity' in look.sky;
    this.sky.visible = physical;
    this.dome.visible = !physical;
    if ('turbidity' in look.sky) {
      const u = this.sky.material.uniforms;
      u.turbidity.value = look.sky.turbidity;
      u.rayleigh.value = look.sky.rayleigh;
      u.mieCoefficient.value = look.sky.mie;
      u.mieDirectionalG.value = look.sky.mieG;
      u.sunPosition.value.copy(this.sunDirection);
    } else {
      this.dome.material.map?.dispose();
      this.dome.material.map = gradientSkyTexture(
        look.sky.zenith,
        look.sky.horizon,
        // The haze that swallows distant towers has to match the sky behind them. Fog is
        // not tone mapped, so the dome is not either.
        look.fog,
        look.sky.stars,
        weather === 'rain'
      );
      this.dome.material.needsUpdate = true;
    }

    const seen = trial.hd ? skyDome(skyKey(time, weather)) : null;
    // Clouds are only painted for a sky that has no photograph
    if (trial.next && physical && !(seen && weather !== 'rain')) this.clouds ??= cloudDome(this.plainLight ? 256 : this.small ? 512 : 2048);
    if (this.clouds) {
      if (!this.clouds.parent) this.scene.add(this.clouds);
      this.clouds.visible = physical;
      this.clouds.material.color.set(time === 'sunset' ? 0xf2b08a : palette.air === 'dusty' ? 0xf6efe0 : 0xf6f6f4);
      // Dust veils the sky more than it lets clouds stand out
      this.clouds.material.opacity = (time === 'sunset' ? 0.7 : 0.85) * (palette.air === 'dusty' ? 0.6 : 1);
    }
    if (seen && weather !== 'rain') {
      if (!this.photoDome) this.scene.add((this.photoDome = photographedDome()));
      this.photoDome.material.map = seen;
      this.photoDome.material.needsUpdate = true;
      (this.photoDome.userData.haze as THREE.Color).set(look.fog);
      this.photoDome.rotation.y = Math.atan2(this.sunDirection.x, this.sunDirection.z) - Math.PI / 2;
    }
    if (this.photoDome) {
      this.photoDome.visible = Boolean(seen) && weather !== 'rain';
      if (this.photoDome.visible) {
        this.sky.visible = this.dome.visible = false;
        if (this.clouds) this.clouds.visible = false;
      }
    }
    // What is not shown is not in the scene, or its shader would be made with all the others
    for (const o of [this.sky, this.dome]) {
      if (o.visible) this.scene.add(o);
      else this.scene.remove(o);
    }
    this.scene.background = null;
    const far = Math.min(look.fogFar, this.viewRangeM);
    this.scene.fog = new THREE.Fog(look.fog, Math.min(look.fogNear, far * 0.35), far);
    this.renderer.toneMappingExposure = look.exposure;
    this.look = look;
    this.sun.color.setHex(look.sunColor);
    this.sun.intensity = look.sunIntensity * (this.shadows ? 1 : look.sunlit);
    // More than 1 hands the shader the light beyond the shadow area, see `softShadowBorder`
    this.sun.shadow.intensity = this.standing ? 1 : 1 + look.sunlit;
    this.hemi.color.setHex(look.hemiSky);
    this.hemi.groundColor.setHex(look.hemiGround);
    this.hemi.intensity = look.hemiIntensity;
    this.scene.environmentIntensity = look.envIntensity;
    // Where no lamp can light the street by itself, their light comes from everywhere
    if (this.lampless && look.darkness === 1) {
      this.hemi.color.setHex(0xffe2c4);
      this.hemi.groundColor.setHex(0x9f8b76);
      this.hemi.intensity = 1.5;
    }
    const wanted = `${time}|${weather}|${palette.sidewalk}`;
    if (!this.plainLight && !this.reflectionsBroken && this.environmentFor !== wanted) {
      const photo = trial.hd ? skyPhoto(skyKey(time, weather)) : null;
      if (photo) this.reflectPhoto(photo);
      else this.captureReflections(palette, look.darkness);
      // The sun of the picture stands at +X; it goes where the sun of the game is
      this.scene.environmentRotation.set(0, photo ? Math.atan2(this.sunDirection.x, this.sunDirection.z) - Math.PI / 2 : 0, 0);
      this.environmentFor = wanted;
    }
    // The picture is kept for the next time, so that no change of quality has to make it anew
    this.scene.environment = this.plain ? null : (this.environment?.texture ?? null);
    if (this.plain) {
      this.sun.intensity = look.sunIntensity * look.plain[0];
      if (look.darkness < 1) this.hemi.intensity = look.plain[1];
      // The blue that shaded walls would take from the reflected sky
      if (look.darkness < 0.4) this.hemi.color.lerp(_cool, trial.next ? 0 : 0.12);
    }
    this.standShade = 1;
    if (trial.next && (this.plain || this.standing) && look.darkness < 1 && weather !== 'rain') {
      // The coarse shadows of weak devices put whole streets in the shade. That shade has to stay light
      // there, and part of the warm sun comes through it
      const dusk = time === 'sunset';
      this.hemi.color.setHex(dusk ? 0xe8c3ae : 0xf3eee6);
      this.hemi.groundColor.setHex(dusk ? 0x9a6a4c : 0xc9b79c);
      this.standShade = dusk ? 0.7 : 0.75;
      // With so much light in the shade, less of it: bright signs and plaster must keep their colours
      if (dusk && !this.plain) this.sun.intensity *= 0.48;
      else if (!dusk && palette.air === 'dusty') this.sun.intensity *= 0.86;
      if (this.standing) this.sun.shadow.intensity = this.standShade;
    }
    // What the lacquer of the cars mirrors: walls in the light of this hour
    const wall = weather === 'rain' ? (time === 'day' ? 0.34 : time === 'sunset' ? 0.16 : 0.05) : time === 'day' ? 0.62 : time === 'sunset' ? 0.42 : 0.05;
    lightMirror(palette.buildingTones, new THREE.Color(time === 'night' ? 0xb8c4e6 : look.sunColor).lerp(new THREE.Color(0xffffff), 0.45).multiplyScalar(wall), look.darkness);
    this.evening = time === 'sunset' && weather !== 'rain';
    this.baseSky = this.hemi.color.getHex();
  }

  private get plain(): boolean {
    return this.plainLight || this.reflectionsBroken;
  }

  get reflects(): boolean {
    return this.scene.environment !== null;
  }

  /** After a lost graphics context nothing drawn before is left. */
  forgetReflections(): void {
    this.environmentFor = '';
  }

  private reflectPhoto(photo: THREE.DataTexture): void {
    this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    const next = this.pmrem.fromEquirectangular(photo);
    this.pmrem.dispose();
    this.pmrem = null;
    const old = this.environment;
    this.scene.environment = next.texture;
    this.environment = next;
    old?.dispose();
    void this.inspect(next);
  }

  /** Reflect the outdoor sky above and the street below, instead of an indoor studio. */
  private captureReflections(palette: CityPalette, darkness: number): void {
    const probe = new THREE.Scene();
    const source = this.sky.visible ? this.sky : this.dome;
    const home = source.parent;
    const homePosition = source.position.clone();
    source.position.set(0, 0, 0);
    probe.add(source);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(850, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(palette.sidewalk).multiplyScalar(0.55 * (1 - darkness * 0.92)),
      })
    );
    ground.position.y = -2;
    probe.add(ground);
    const disc = this.sky.material.uniforms.showSunDisc;
    disc.value = 0;
    this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    const next = this.pmrem.fromScene(probe, 0.01, 1, 2000, { size: this.small ? 128 : 256 });
    if (this.small) {
      this.pmrem.dispose();
      this.pmrem = null;
    }
    disc.value = 1;
    home?.add(source);
    source.position.copy(homePosition);
    ground.geometry.dispose();
    ground.material.dispose();
    const old = this.environment;
    this.scene.environment = next.texture;
    this.environment = next;
    old?.dispose();
    void this.inspect(next);
  }

  /**
   * Looks at samples of the finished picture, without holding up the start: on some phones a bad
   * number would paint the whole city white.
   */
  private async inspect(target: THREE.WebGLRenderTarget): Promise<void> {
    const px = new Uint16Array(16 * 16 * 4);
    for (const [u, v] of [[0.1, 0.1], [0.5, 0.3], [0.8, 0.6], [0.3, 0.75], [0.1, 0.9], [0.6, 0.93]]) {
      try {
        await this.renderer.readRenderTargetPixelsAsync(target, Math.floor(u * (target.width - 16)), Math.floor(v * (target.height - 16)), 16, 16, px);
      } catch {
        return;
      }
      if (this.environment !== target) return;
      if (px.every((half) => THREE.DataUtils.fromHalfFloat(half) <= SKY_MAX * 2)) continue;
      console.warn('Reflections do not work on this device; the plain light is used');
      this.reflectionsBroken = true;
      this.onBroken?.();
      return;
    }
  }

  /** Without lights of its own the street is brighter between lamps and darker away from them. */
  setLampGlow(glow: number, ease: number): void {
    const { look } = this;
    if (!this.lampless || !look || look.darkness < 0.4) return;
    const near = Math.min(1.8, glow / 2.5);
    const dusk = this.plain ? look.plain[1] : look.hemiIntensity;
    const wanted = look.darkness === 1 ? LAMP_FILL[0] + LAMP_FILL[1] * near : dusk + (this.plain ? 0.7 : 0.95) + 1.1 * near;
    this.hemi.intensity += (wanted - this.hemi.intensity) * ease;
  }

  /**
   * A street that runs across the evening sun lies in the shade of its houses. The lit walls at its ends
   * and the glowing sky warm it, so that dusk is dusk there too. `ease` from 0 to 1.
   */
  bounce(headingRad: number, ease: number): void {
    const { look } = this;
    if (!trial.next || !look || !this.evening) return;
    const across = THREE.MathUtils.smoothstep(Math.abs(Math.sin(headingRad - this.eveningAzimuth)), 0.2, 0.85);
    this.across += (across - this.across) * ease;
    this.hemi.color.setHex(this.baseSky).lerp(_glow, this.across * 0.75);
    if (!this.lampless) this.hemi.intensity = (this.plain ? look.plain[1] : look.hemiIntensity) * (1 + this.across * 0.22);
  }
  private across = 0;
  private evening = false;
  /** The colour of the light from above without that. */
  private baseSky = 0xffffff;

  /** Keeps the sky and the shadow area centred on the taxi. */
  follow(x: number, y: number, z: number): void {
    this.sky.position.set(x, 0, z);
    this.dome.position.set(x, 0, z);
    this.clouds?.position.set(x, 0, z);
    this.photoDome?.position.set(x, 0, z);
    if (!this.standing) this.shadeAround(x, y, z);
  }

  /** The sun over the whole city, for the standing shadows. */
  standOver(half: number): void {
    this.sun.target.position.set(0, 0, 0);
    this.sun.position.copy(this.sunDirection).multiplyScalar(half * 1.5 + 100);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    this.sun.shadow.intensity = this.standShade;
  }

  /** Moves the shadow area in whole texels of its picture; anything finer makes every edge crawl. */
  shadeAround(x: number, y: number, z: number): void {
    const { camera, mapSize } = this.sun.shadow;
    const texel = (camera.right - camera.left) / mapSize.x;
    const at = _at.set(x, y, z);
    _axes.lookAt(this.sunDirection, _zero, _up);
    _axes.extractBasis(_right, _over, _back);
    const [r, o] = [at.dot(_right), at.dot(_over)];
    at.addScaledVector(_right, Math.round(r / texel) * texel - r).addScaledVector(_over, Math.round(o / texel) * texel - o);
    this.sun.target.position.copy(at);
    this.sun.position.copy(at).addScaledVector(this.sunDirection, 160);
  }

  dispose(): void {
    this.scene.remove(this.sky, this.dome, this.hemi, this.sun, this.sun.target);
    this.photoDome?.removeFromParent();
    this.photoDome?.geometry.dispose();
    this.photoDome?.material.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.dome.geometry.dispose();
    this.dome.material.map?.dispose();
    this.dome.material.dispose();
    this.environment?.dispose();
    this.pmrem?.dispose();
    this.sun.dispose();
  }
}
