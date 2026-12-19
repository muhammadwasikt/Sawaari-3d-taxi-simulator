import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  BRAND,
  CinematicVignette,
  GlobalProgressBar,
  LowerThirdCaption,
  SawariLogoMark,
  SectionTag,
  TopBrandWatermark,
} from './components/SceneChrome';

const TOTAL_FRAMES = 65 * 30; // 1950 frames

const DRIVE_FRAMES = Array.from({ length: 10 }, (_, i) =>
  `captures/drive_${String(i).padStart(2, '0')}.jpg`
);

const KenBurnsImage: React.FC<{
  src: string;
  duration: number;
  startScale?: number;
  endScale?: number;
  startX?: number;
  endX?: number;
  startY?: number;
  endY?: number;
  opacity?: number;
  filter?: string;
}> = ({
  src,
  duration,
  startScale = 1.02,
  endScale = 1.09,
  startX = 0,
  endX = 0,
  startY = 0,
  endY = 0,
  opacity = 1,
  filter,
}) => {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, duration], [startScale, endScale], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const tx = interpolate(frame, [0, duration], [startX, endX], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ty = interpolate(frame, [0, duration], [startY, endY], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <Img
      src={staticFile(src)}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        transform: `scale(${scale}) translate(${tx}px, ${ty}px)`,
        opacity,
        filter,
      }}
    />
  );
};

// Scene 1: Hero Title Reveal (0 - 150)
const SceneIntro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logoPop = spring({ frame: Math.max(0, frame - 6), fps, config: { damping: 14, stiffness: 130 } });
  const titlePop = spring({ frame: Math.max(0, frame - 16), fps, config: { damping: 16, stiffness: 120 } });
  const subPop = spring({ frame: Math.max(0, frame - 32), fps, config: { damping: 18, stiffness: 120 } });
  const fadeOut = interpolate(frame, [132, 150], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg, opacity: fadeOut }}>
      <KenBurnsImage
        src="captures/title_screen.jpg"
        duration={150}
        startScale={1.12}
        endScale={1.03}
        filter="brightness(0.55) saturate(1.12)"
      />
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(9,13,22,0.55) 0%, rgba(9,13,22,0.38) 45%, rgba(9,13,22,0.92) 100%)',
        }}
      />
      <CinematicVignette />

      <AbsoluteFill
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column',
          fontFamily: BRAND.font,
        }}
      >
        <div
          style={{
            transform: `scale(${interpolate(logoPop, [0, 1], [0.4, 1])}) rotate(${interpolate(logoPop, [0, 1], [-12, 0])}deg)`,
            opacity: logoPop,
            boxShadow: '0 24px 60px rgba(245,158,11,0.35)',
            borderRadius: 18,
          }}
        >
          <SawariLogoMark size={92} />
        </div>

        <div
          style={{
            marginTop: 22,
            fontSize: 94,
            fontWeight: 950,
            letterSpacing: 16,
            color: BRAND.white,
            textShadow: '0 10px 40px rgba(0,0,0,0.65)',
            transform: `translateY(${interpolate(titlePop, [0, 1], [36, 0])}px)`,
            opacity: titlePop,
            paddingLeft: 16,
          }}
        >
          SAWARI
        </div>

        <div
          style={{
            height: 4,
            width: interpolate(titlePop, [0, 1], [0, 320]),
            background: `linear-gradient(90deg, transparent, ${BRAND.amber}, transparent)`,
            marginTop: 6,
            marginBottom: 16,
          }}
        />

        <div
          style={{
            fontSize: 22,
            fontWeight: 800,
            letterSpacing: 5,
            textTransform: 'uppercase',
            color: BRAND.amberLight,
            opacity: subPop,
            transform: `translateY(${interpolate(subPop, [0, 1], [16, 0])}px)`,
          }}
        >
          Global 3D Taxi Simulator
        </div>

        <div
          style={{
            marginTop: 18,
            display: 'flex',
            gap: 14,
            opacity: subPop,
          }}
        >
          {['REAL GAMEPLAY', '3D PHYSICS', 'OFFLINE PWA', '4 GLOBAL CITIES'].map((t) => (
            <div
              key={t}
              style={{
                padding: '7px 14px',
                borderRadius: 6,
                background: 'rgba(15,23,42,0.78)',
                border: '1px solid rgba(245,158,11,0.45)',
                fontSize: 12,
                fontWeight: 800,
                color: '#e2e8f0',
                letterSpacing: 1.5,
              }}
            >
              {t}
            </div>
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// Scene 2: 4 Global Cities (150 - 330, 180 frames)
const CITIES = [
  { name: 'Metro Central', sub: 'USA · USD $ · Right-Hand Drive', src: 'captures/city_metro.jpg', accent: '#f59e0b' },
  { name: 'London Thames', sub: 'UK · GBP £ · Left-Hand Drive', src: 'captures/city_london.jpg', accent: '#38bdf8' },
  { name: 'Tokyo Shibuya', sub: 'Japan · JPY ¥ · Left-Hand Drive', src: 'captures/city_tokyo.jpg', accent: '#10b981' },
  { name: 'Cairo Nile Quarter', sub: 'Egypt · EGP E£ · Right-Hand Drive', src: 'captures/city_cairo.jpg', accent: '#fbbf24' },
];

const SceneCities: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const perCity = 36;
  const idx = Math.min(3, Math.floor(frame / perCity));
  const showModalOverlay = frame >= 138;
  const modalPop = spring({ frame: Math.max(0, frame - 138), fps, config: { damping: 16, stiffness: 150 } });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {!showModalOverlay ? (
        <>
          <KenBurnsImage
            key={CITIES[idx].src}
            src={CITIES[idx].src}
            duration={perCity + 6}
            startScale={1.03}
            endScale={1.1}
          />
          <CinematicVignette />
          <SectionTag index="01" label="4 Global Cities" accent={CITIES[idx].accent} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title={CITIES[idx].name}
            subtitle={CITIES[idx].sub}
            accent={CITIES[idx].accent}
            chips={['Roundabouts & Bridges', 'Left & Right Hand', 'Local Currencies']}
          />
        </>
      ) : (
        <>
          <KenBurnsImage src="captures/modal_cities.jpg" duration={45} startScale={1.0} endScale={1.04} />
          <CinematicVignette />
          <SectionTag index="01" label="Offline City Packs" accent={BRAND.emerald} />
          <TopBrandWatermark />
          <div style={{ opacity: modalPop }}>
            <LowerThirdCaption
              title="Download Cities for Offline Play"
              subtitle="Play Metro Central bundled offline or download London, Tokyo & Cairo anytime."
              accent={BRAND.emerald}
              chips={['4 Global Maps', 'Offline Cache']}
            />
          </div>
        </>
      )}
    </AbsoluteFill>
  );
};

// Scene 3: Real Moving Driving Gameplay + 4 Cameras (330 - 540, 210 frames)
const SceneDrivingAndCameras: React.FC = () => {
  const frame = useCurrentFrame();
  const isDrivingReel = frame < 110;

  // Smoothly step through all 10 real captured driving frames with subtle blend
  const reelPos = (frame / 110) * (DRIVE_FRAMES.length - 1);
  const fA = Math.floor(reelPos);
  const fB = Math.min(DRIVE_FRAMES.length - 1, fA + 1);
  const blend = reelPos - fA;

  const cams = [
    { label: 'Far Chase Cam', src: 'captures/cam_hood.jpg' },
    { label: 'Hood Cockpit Cam', src: 'captures/cam_cinematic.jpg' },
    { label: 'Dynamic Chase Cam', src: 'captures/gps_route.jpg' },
  ];
  const camIdx = Math.min(2, Math.floor(Math.max(0, frame - 110) / 34));

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {isDrivingReel ? (
        <AbsoluteFill>
          <Img
            src={staticFile(DRIVE_FRAMES[fA])}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.03)' }}
          />
          <Img
            src={staticFile(DRIVE_FRAMES[fB])}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: blend,
              transform: 'scale(1.03)',
            }}
          />
          <CinematicVignette />
          <SectionTag index="02" label="Real-Time 3D Driving" accent={BRAND.amber} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Realistic Rapier3D Physics & Traffic AI"
            subtitle="Live suspension, surface grip, traffic lights, pedestrians, fuel & visible body damage."
            accent={BRAND.amber}
            chips={['Live HUD', 'Speed & RPM', 'Surface Physics']}
          />
        </AbsoluteFill>
      ) : (
        <AbsoluteFill>
          <KenBurnsImage
            key={cams[camIdx].src}
            src={cams[camIdx].src}
            duration={36}
            startScale={1.02}
            endScale={1.08}
          />
          <CinematicVignette />
          <SectionTag index="02" label={`4 Camera Views · ${cams[camIdx].label}`} accent={BRAND.sky} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Switch Angles Anytime"
            subtitle="Chase, Far, Hood & Cinematic cameras with one press of C or the CAM button."
            accent={BRAND.sky}
            chips={['Chase', 'Far', 'Hood', 'Cinematic']}
          />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// Scene 4: Controls & Realistic 3-Spoke Steering Wheel (540 - 690, 150 frames)
const SceneControls: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <KenBurnsImage
        src="captures/controls_wheel.jpg"
        duration={150}
        startScale={1.0}
        endScale={1.06}
        startX={-10}
        endX={10}
      />
      <CinematicVignette />
      <SectionTag index="03" label="Mobile & Desktop Controls" accent={BRAND.amberLight} />
      <TopBrandWatermark />
      <LowerThirdCaption
        title="Realistic Steering Wheel, Buttons & Tilt"
        subtitle="Play smoothly on phone or desktop with responsive 3-spoke wheel, pedals, horn, handbrake & WASD."
        accent={BRAND.amberLight}
        chips={['3-Spoke Wheel', 'Tilt Steering', 'WASD / Arrows', 'Horn & Handbrake']}
      />
    </AbsoluteFill>
  );
};

// Scene 5: Auto Dispatch, Turn-by-Turn GPS & Fare Summary (690 - 900, 210 frames)
const SceneDispatchAndFare: React.FC = () => {
  const frame = useCurrentFrame();
  const phase = frame < 68 ? 0 : frame < 138 ? 1 : 2;
  const phases = [
    {
      src: 'captures/dispatch_offer.jpg',
      tag: 'Auto Dispatch · 30s Timer',
      title: 'Live Passenger Ride Offers',
      sub: 'Accept rides for +5 Priority or decline for -5. Realistic automatic street dispatch.',
      accent: BRAND.amber,
      chips: ['30s Timer', '+5 Priority', 'VIP Multipliers'],
    },
    {
      src: 'captures/gps_route.jpg',
      tag: 'Live Speed & Minimap',
      title: 'High-Speed City Cruising & Routing',
      sub: 'Dynamic A* street routing with live minimap, lane-aware turns & wrong-way detection.',
      accent: BRAND.sky,
      chips: ['A* Routing', 'Live Minimap', 'Auto Recalculate'],
    },
    {
      src: 'captures/fare_summary.jpg',
      tag: 'Realistic Taxi Economy',
      title: '85% Driver Share · 15% Platform Fee',
      sub: 'Earn tips, XP & achievements based on speed, smoothness and passenger satisfaction.',
      accent: BRAND.emerald,
      chips: ['85% / 15% Split', 'Tips & XP', '5-Star Rating'],
    },
  ];
  const cur = phases[phase];

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <KenBurnsImage key={cur.src} src={cur.src} duration={72} startScale={1.01} endScale={1.07} />
      <CinematicVignette />
      <SectionTag index="04" label={cur.tag} accent={cur.accent} />
      <TopBrandWatermark />
      <LowerThirdCaption title={cur.title} subtitle={cur.sub} accent={cur.accent} chips={cur.chips} />
    </AbsoluteFill>
  );
};

// Scene 6: Dynamic Day / Sunset / Night + Rain (900 - 1080, 180 frames)
const SceneWeather: React.FC = () => {
  const frame = useCurrentFrame();
  const s1 = frame < 60 ? 1 : interpolate(frame, [60, 75], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const s2 =
    frame < 60
      ? 0
      : frame < 120
        ? interpolate(frame, [60, 75], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
        : interpolate(frame, [120, 135], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const s3 = frame < 120 ? 0 : interpolate(frame, [120, 135], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  const label = frame < 65 ? 'Clear Day' : frame < 125 ? 'Golden Sunset' : 'Night & Rain Storm';
  const accent = frame < 65 ? BRAND.sky : frame < 125 ? BRAND.amber : '#818cf8';

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <AbsoluteFill style={{ opacity: s1 }}>
        <KenBurnsImage src="captures/env_day.jpg" duration={180} startScale={1.02} endScale={1.09} />
      </AbsoluteFill>
      <AbsoluteFill style={{ opacity: s2 }}>
        <KenBurnsImage src="captures/city_tokyo.jpg" duration={180} startScale={1.04} endScale={1.1} />
      </AbsoluteFill>
      <AbsoluteFill style={{ opacity: s3 }}>
        <KenBurnsImage src="captures/env_night_rain.jpg" duration={180} startScale={1.02} endScale={1.08} />
      </AbsoluteFill>
      <CinematicVignette />
      <SectionTag index="05" label={`Dynamic Atmosphere · ${label}`} accent={accent} />
      <TopBrandWatermark />
      <LowerThirdCaption
        title="Day, Golden Sunset & Rainy Nights"
        subtitle="Switch time & weather live — glowing headlights, streetlamps, wet asphalt grip & rain mood."
        accent={accent}
        chips={['Clear Day', 'Sunset Glow', 'Night + Rain']}
      />
    </AbsoluteFill>
  );
};

// Scene 7: Police Pursuit, Officer/Driver Cutscene & Ambulance Rescue (1080 - 1380, 300 frames)
export interface EmergencySlide {
  src: string;
  tag: string;
  title: string;
  sub: string;
  accent: string;
  chips: string[];
}

export const SceneEmergency: React.FC<{ slides: EmergencySlide[] }> = ({ slides }) => {
  const frame = useCurrentFrame();
  const per = Math.floor(300 / slides.length);
  const idx = Math.min(slides.length - 1, Math.floor(frame / per));
  const cur = slides[idx];

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <KenBurnsImage key={cur.src} src={cur.src} duration={per + 6} startScale={1.02} endScale={1.09} />
      <CinematicVignette sirenPulse />
      <SectionTag index="06" label={cur.tag} accent={cur.accent} />
      <TopBrandWatermark />
      <LowerThirdCaption title={cur.title} subtitle={cur.sub} accent={cur.accent} chips={cur.chips} />
    </AbsoluteFill>
  );
};

// Scene 8: 3D Garage & 9 Playable Taxis (1380 - 1590, 210 frames)
const GARAGE_SLIDES = [
  { name: 'Metro Compact Hatch', src: 'captures/garage_hatch.jpg', tag: 'Starter Agile Cab' },
  { name: 'Apex Modern Hybrid Cab', src: 'captures/garage_hybrid.jpg', tag: 'Next-Gen Hybrid Taxi' },
  { name: 'Atlas 4x4 Trailblazer', src: 'captures/garage_jeep.jpg', tag: 'Heavy Off-Road 4x4' },
  { name: 'Apex GT Sport Coupe', src: 'captures/garage_coupe.jpg', tag: 'Twin-Turbo Express' },
  { name: 'Sawari Metro Tuk-Tuk', src: 'captures/garage_tuktuk.jpg', tag: '3-Wheel Urban Classic' },
];

const SceneGarage: React.FC = () => {
  const frame = useCurrentFrame();
  const per = 42;
  const idx = Math.min(GARAGE_SLIDES.length - 1, Math.floor(frame / per));
  const cur = GARAGE_SLIDES[idx];

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <KenBurnsImage key={cur.src} src={cur.src} duration={per + 6} startScale={1.01} endScale={1.06} />
      <CinematicVignette />
      <SectionTag index="07" label={`3D Garage · ${cur.tag}`} accent={BRAND.amber} />
      <TopBrandWatermark />
      <LowerThirdCaption
        title={`9 Playable Taxis · ${cur.name}`}
        subtitle="Buy new cabs, customize paint swatches, upgrade Engine / Handling / Armor & repair real damage."
        accent={BRAND.amber}
        chips={['9 Taxis', '7 Paint Colors', 'Upgrades & Repair']}
      />
    </AbsoluteFill>
  );
};

// Scene 9: Career, Settings, Feedback & Offline PWA (1590 - 1770, 180 frames)
const SceneSystems: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p1 = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 16, stiffness: 120 } });
  const p2 = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 16, stiffness: 120 } });
  const p3 = spring({ frame: Math.max(0, frame - 26), fps, config: { damping: 16, stiffness: 120 } });

  const cards = [
    { src: 'captures/modal_career.jpg', title: 'Career & Achievements', sub: 'Levels, XP, Daily Targets & Ride History', p: p1, x: -380, rot: -4, accent: BRAND.emerald },
    { src: 'captures/modal_settings.jpg', title: 'Pro Settings & 5 Languages', sub: 'EN / ES / FR / AR / JA · Low to Ultra Quality', p: p2, x: 0, rot: 0, accent: BRAND.sky },
    { src: 'captures/modal_feedback.jpg', title: 'Built-In Cloud Feedback', sub: 'Direct Firestore feedback right in the game', p: p3, x: 380, rot: 4, accent: BRAND.amber },
  ];

  return (
    <AbsoluteFill style={{ backgroundColor: '#070b14', fontFamily: BRAND.font }}>
      <AbsoluteFill style={{ opacity: 0.22 }}>
        <KenBurnsImage src="captures/city_tokyo.jpg" duration={180} startScale={1.08} endScale={1.15} filter="blur(8px)" />
      </AbsoluteFill>
      <CinematicVignette />
      <SectionTag index="08" label="Career · Settings · Feedback · PWA" accent={BRAND.emerald} />
      <TopBrandWatermark />

      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', top: -20 }}>
        {cards.map((c) => (
          <div
            key={c.title}
            style={{
              position: 'absolute',
              width: 356,
              borderRadius: 14,
              overflow: 'hidden',
              background: '#0f172a',
              border: `2px solid ${c.accent}`,
              boxShadow: '0 26px 56px rgba(0,0,0,0.68)',
              transform: `translate(${c.x}px, ${interpolate(c.p, [0, 1], [65, 0])}px) rotate(${c.rot}deg) scale(${interpolate(c.p, [0, 1], [0.85, 1])})`,
              opacity: c.p,
            }}
          >
            <Img src={staticFile(c.src)} style={{ width: '100%', height: 224, objectFit: 'cover' }} />
            <div style={{ padding: '12px 14px' }}>
              <div style={{ fontSize: 16, fontWeight: 900, color: BRAND.white }}>{c.title}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginTop: 3 }}>{c.sub}</div>
            </div>
          </div>
        ))}
      </AbsoluteFill>

      <LowerThirdCaption
        title="Full Career, 5 Languages & Offline Support"
        subtitle="Install as a PWA app, play offline anytime, submit live feedback & enjoy WebXR VR support."
        accent={BRAND.emerald}
        chips={['Offline PWA', 'WebXR VR', '5 Languages', 'Firestore Feedback']}
      />
    </AbsoluteFill>
  );
};

// Scene 10: Grand Finale CTA (1770 - 1950, 180 frames)
const SceneOutro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 14, stiffness: 130 } });
  const btn = spring({ frame: Math.max(0, frame - 32), fps, config: { damping: 14, stiffness: 140 } });
  const fadeOut = interpolate(frame, [152, 180], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg, opacity: fadeOut, fontFamily: BRAND.font }}>
      {/* Dynamic 2x2 real-gameplay mosaic backdrop */}
      <AbsoluteFill style={{ display: 'flex', flexWrap: 'wrap', opacity: 0.34 }}>
        {['captures/city_metro.jpg', 'captures/env_night_rain.jpg', 'captures/garage_coupe.jpg', 'captures/police_chase.jpg'].map((s) => (
          <div key={s} style={{ width: '50%', height: '50%', overflow: 'hidden' }}>
            <Img
              src={staticFile(s)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: `scale(${interpolate(frame, [0, 180], [1.06, 1.16])})`,
              }}
            />
          </div>
        ))}
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'radial-gradient(circle, rgba(9,13,22,0.58) 0%, rgba(6,10,18,0.92) 78%)' }} />

      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
        <div style={{ transform: `scale(${interpolate(pop, [0, 1], [0.5, 1])})`, opacity: pop }}>
          <SawariLogoMark size={84} />
        </div>
        <div
          style={{
            marginTop: 18,
            fontSize: 78,
            fontWeight: 950,
            letterSpacing: 14,
            color: BRAND.white,
            paddingLeft: 14,
            opacity: pop,
            transform: `translateY(${interpolate(pop, [0, 1], [24, 0])}px)`,
          }}
        >
          SAWARI
        </div>
        <div
          style={{
            fontSize: 20,
            fontWeight: 800,
            letterSpacing: 4,
            color: BRAND.amberLight,
            textTransform: 'uppercase',
            opacity: pop,
          }}
        >
          Global 3D Taxi Simulator
        </div>

        <div
          style={{
            marginTop: 32,
            padding: '16px 46px',
            borderRadius: 12,
            background: `linear-gradient(135deg, ${BRAND.amber} 0%, #fbbf24 100%)`,
            color: '#090d16',
            fontSize: 26,
            fontWeight: 950,
            letterSpacing: 2.5,
            boxShadow: '0 18px 48px rgba(245,158,11,0.5)',
            transform: `scale(${interpolate(btn, [0, 1], [0.8, 1]) * (1 + Math.sin(frame * 0.16) * 0.025)})`,
            opacity: btn,
          }}
        >
          START YOUR SHIFT NOW
        </div>

        <div
          style={{
            marginTop: 26,
            display: 'flex',
            gap: 18,
            fontSize: 13,
            fontWeight: 800,
            letterSpacing: 1.5,
            color: '#cbd5e1',
            opacity: btn,
          }}
        >
          <span>4 CITIES</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>9 PLAYABLE TAXIS</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>POLICE & AMBULANCE</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>REAL PHYSICS</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>OFFLINE READY</span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// Default emergency slide list (100% verified real captures of Police & Ambulance response)
export const DEFAULT_EMERGENCY_SLIDES: EmergencySlide[] = [
  {
    src: 'captures/police_chase.jpg',
    tag: 'Emergency Response · Police Pursuit',
    title: 'Accidents Trigger Police & EMS Dispatch',
    sub: 'Live police cruiser chase with fine risk alerts, sirens & solid grounded collisions.',
    accent: BRAND.rose,
    chips: ['Police Chase', 'Solid Collisions', 'Live Sirens'],
  },
  {
    src: 'captures/police_phase_pulling_over.jpg',
    tag: 'Pulled Over · Ambulance Rescuing',
    title: 'Police Pull You Over While EMS Arrives',
    sub: 'Ambulance races to the injured pedestrian while the patrol cruiser boxes you in.',
    accent: '#ef4444',
    chips: ['Police Stop', 'EMS Rescuing', 'Zero Pass-Through'],
  },
  {
    src: 'captures/police_phase_driver_exit.jpg',
    tag: 'Interactive Stop Cutscene',
    title: 'Officer Steps Out & Issues the Fine',
    sub: 'Close-up cutscene: officer exits patrol car, meets driver, talks & collects fine live.',
    accent: BRAND.emerald,
    chips: ['Officer & Driver', 'Cash Handover', 'Live Wallet'],
  },
  {
    src: 'captures/ambulance_rescue.jpg',
    tag: 'EMS Ambulance Rescue',
    title: 'Full Pedestrian Rescue & Solid Vehicles',
    sub: 'Ambulance evacuates the injured pedestrian while police & taxi remain 100% solid.',
    accent: BRAND.sky,
    chips: ['Ambulance Rescue', 'No Sky-Launch', 'Realistic AI'],
  },
];

export const SawariPromo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <Audio src={staticFile('audio/soundtrack.mp3')} volume={0.86} />

      <Sequence from={0} durationInFrames={150}>
        <SceneIntro />
      </Sequence>
      <Sequence from={150} durationInFrames={180}>
        <SceneCities />
      </Sequence>
      <Sequence from={330} durationInFrames={210}>
        <SceneDrivingAndCameras />
      </Sequence>
      <Sequence from={540} durationInFrames={150}>
        <SceneControls />
      </Sequence>
      <Sequence from={690} durationInFrames={210}>
        <SceneDispatchAndFare />
      </Sequence>
      <Sequence from={900} durationInFrames={180}>
        <SceneWeather />
      </Sequence>
      <Sequence from={1080} durationInFrames={300}>
        <SceneEmergency slides={DEFAULT_EMERGENCY_SLIDES} />
      </Sequence>
      <Sequence from={1380} durationInFrames={210}>
        <SceneGarage />
      </Sequence>
      <Sequence from={1590} durationInFrames={180}>
        <SceneSystems />
      </Sequence>
      <Sequence from={1770} durationInFrames={180}>
        <SceneOutro />
      </Sequence>

      <GlobalProgressBar totalFrames={TOTAL_FRAMES} />
    </AbsoluteFill>
  );
};
