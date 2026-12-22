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
  GuideStepBadge,
  LowerThirdCaption,
  SawariLogoMark,
  SpotlightBox,
  TopBrandWatermark,
  ZoomSpotlight,
} from './components/SceneChrome';

const TOTAL_FRAMES = 80 * 30; // 2400 frames = 80s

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
  opacity?: number;
  filter?: string;
}> = ({
  src,
  duration,
  startScale = 1.02,
  endScale = 1.08,
  startX = 0,
  endX = 0,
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

  return (
    <Img
      src={staticFile(src)}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        transform: `scale(${scale}) translateX(${tx}px)`,
        opacity,
        filter,
      }}
    />
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 1: HERO INTRO (0 – 150, 5s)
// ─────────────────────────────────────────────────────────────────────────────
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
        src="captures/city_tokyo.jpg"
        duration={150}
        startScale={1.1}
        endScale={1.03}
        filter="brightness(0.55) saturate(1.15)"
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
            boxShadow: '0 24px 60px rgba(245,158,11,0.38)',
            borderRadius: 18,
          }}
        >
          <SawariLogoMark size={92} />
        </div>

        <div
          style={{
            marginTop: 20,
            fontSize: 96,
            fontWeight: 950,
            letterSpacing: 16,
            color: BRAND.white,
            textShadow: '0 10px 40px rgba(0,0,0,0.65)',
            transform: `translateY(${interpolate(titlePop, [0, 1], [34, 0])}px)`,
            opacity: titlePop,
            paddingLeft: 16,
          }}
        >
          SAWARI
        </div>

        <div
          style={{
            height: 4,
            width: interpolate(titlePop, [0, 1], [0, 380]),
            background: `linear-gradient(90deg, transparent, ${BRAND.amber}, transparent)`,
            marginTop: 6,
            marginBottom: 14,
          }}
        />

        <div
          style={{
            fontSize: 22,
            fontWeight: 800,
            letterSpacing: 4.5,
            textTransform: 'uppercase',
            color: BRAND.amberLight,
            opacity: subPop,
            transform: `translateY(${interpolate(subPop, [0, 1], [16, 0])}px)`,
          }}
        >
          Complete Gameplay Guide & Official Promo
        </div>

        <div style={{ marginTop: 20, display: 'flex', gap: 12, opacity: subPop }}>
          {['100% REAL GAMEPLAY', 'STEP-BY-STEP GUIDE', 'POLICE & EMS', '4 GLOBAL CITIES'].map((t) => (
            <div
              key={t}
              style={{
                padding: '7px 14px',
                borderRadius: 6,
                background: 'rgba(15,23,42,0.82)',
                border: '1px solid rgba(245,158,11,0.48)',
                fontSize: 12,
                fontWeight: 800,
                color: '#f1f5f9',
                letterSpacing: 1.4,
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

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 2: STEP 1 — START SHIFT & PICK A GLOBAL CITY (150 – 330, 6s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneStep1Start: React.FC = () => {
  const frame = useCurrentFrame();
  const showCities = frame >= 98;
  const cityList = [
    { name: 'London Thames', sub: 'UK · GBP £ · Drives on the left', src: 'captures/city_london.jpg', accent: BRAND.sky },
    { name: 'Tokyo Shibuya', sub: 'Japan · JPY ¥ · Golden Sunset', src: 'captures/city_tokyo.jpg', accent: BRAND.emerald },
    { name: 'Cairo Nile Quarter', sub: 'Egypt · EGP E£ · Drives on the right', src: 'captures/city_cairo.jpg', accent: BRAND.amberLight },
  ];
  const cIdx = Math.min(2, Math.floor(Math.max(0, frame - 98) / 28));

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {!showCities ? (
        <>
          <ZoomSpotlight
            src="captures/g01_start.jpg"
            target={{ x: 442, y: 212, w: 395, h: 45, radius: 10 }}
            zoom={1.62}
            accent={BRAND.amber}
            label="Tap Start Shift to Hit the Road"
            showCursor
            clickFrame={48}
            zoomInStart={8}
            zoomInEnd={30}
            zoomOutStart={76}
            zoomOutEnd={94}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 1/7" action="Start Your Shift" accent={BRAND.amber} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Press Start Shift to Begin Driving"
            subtitle="Open Metro Central right away, pick a city, customize your taxi in Garage, or tap Install Sawari for offline play."
            accent={BRAND.amber}
            chips={['Start Shift', 'Offline Ready', 'Install PWA']}
          />
        </>
      ) : (
        <>
          <KenBurnsImage key={cityList[cIdx].src} src={cityList[cIdx].src} duration={32} startScale={1.03} endScale={1.09} />
          <CinematicVignette />
          <GuideStepBadge step="STEP 1/7" action={`4 Global Cities · ${cityList[cIdx].name}`} accent={cityList[cIdx].accent} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title={cityList[cIdx].name}
            subtitle={cityList[cIdx].sub}
            accent={cityList[cIdx].accent}
            chips={['Metro Central', 'London', 'Tokyo', 'Cairo']}
          />
        </>
      )}
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 3: STEP 2 — ACCEPT RIDE OFFER (+5 PRIORITY) (330 – 540, 7s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneStep2Accept: React.FC = () => {
  const frame = useCurrentFrame();
  const accepted = frame >= 106; // After cursor clicks Accept Ride (+5) at local frame 72 (13.4s)

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {!accepted ? (
        <>
          <ZoomSpotlight
            src="captures/g02_dispatch_offer.jpg"
            target={{ x: 192, y: 174, w: 159, h: 29, radius: 8 }}
            zoom={1.9}
            accent={BRAND.emerald}
            label="Click Accept Ride (+5 Priority)"
            showCursor
            clickFrame={72}
            zoomInStart={8}
            zoomInEnd={36}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 2/7" action="Accept Incoming Ride Offer" accent={BRAND.emerald} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Accept Ride Offers Before Timer Ends"
            subtitle="See rider name (Sofia), route (Union Square → Crown Hotel) & fare ($148). Accepting boosts Priority +5!"
            accent={BRAND.emerald}
            chips={['+5 Priority', '$148 Fare', '30s Timer']}
          />
        </>
      ) : (
        <Sequence from={106}>
          <ZoomSpotlight
            src="captures/g03_enroute_pickup.jpg"
            target={{ x: 495, y: 590, w: 290, h: 46, radius: 10 }}
            zoom={1.48}
            accent={BRAND.emerald}
            label="Confirmed · Priority 50 → 55"
            zoomInStart={6}
            zoomInEnd={28}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 2/7" action="Dispatch Accepted!" accent={BRAND.emerald} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Ride Locked In · Priority Upgraded to 55"
            subtitle="Higher Priority unlocks better VIP trips and higher-paying fares across the city."
            accent={BRAND.emerald}
            chips={['PRIO 50 → 55', 'Route Active']}
          />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 4: STEP 3 — FOLLOW GPS ARROWS & MINIMAP TO PICKUP (540 – 780, 8s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneStep3GPS: React.FC = () => {
  const frame = useCurrentFrame();

  if (frame < 114) {
    // Smooth two-part spotlight: Turn banner first (0–57), then Minimap route line (57–114)
    const showMinimap = frame >= 57;
    const bannerBox: SpotlightBox = { x: 16, y: 82, w: 344, h: 52, radius: 10 };
    const minimapBox: SpotlightBox = { x: 1148, y: 84, w: 122, h: 120, radius: 12 };

    return (
      <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
        {!showMinimap ? (
          <ZoomSpotlight
            src="captures/g03b_enroute_driving.jpg"
            target={bannerBox}
            zoom={1.72}
            accent={BRAND.sky}
            label="Follow Turn-by-Turn Directions"
            zoomInStart={4}
            zoomInEnd={22}
          />
        ) : (
          <Sequence from={57}>
            <ZoomSpotlight
              src="captures/g03b_enroute_driving.jpg"
              target={minimapBox}
              zoom={1.9}
              accent={BRAND.emerald}
              label="Green GPS Line on Minimap"
              zoomInStart={2}
              zoomInEnd={20}
            />
          </Sequence>
        )}
        <CinematicVignette />
        <GuideStepBadge
          step="STEP 3/7"
          action={showMinimap ? 'Track Green Minimap Line' : 'Follow Turn Instructions'}
          accent={showMinimap ? BRAND.emerald : BRAND.sky}
        />
        <TopBrandWatermark />
        <LowerThirdCaption
          title={showMinimap ? 'Watch the Minimap & Glowing Road Arrows' : 'Turn-by-Turn GPS Auto-Reroutes Live'}
          subtitle="Green arrows painted right on the asphalt guide you lane-by-lane to Sofia's pickup point."
          accent={showMinimap ? BRAND.emerald : BRAND.sky}
          chips={['Green Road Arrows', 'Live Reroute', 'Pickup: 133m']}
        />
      </AbsoluteFill>
    );
  }

  // Real live driving reel (frames 114–240)
  const localF = frame - 114;
  const reelPos = (localF / 126) * (DRIVE_FRAMES.length - 1);
  const fA = Math.floor(reelPos);
  const fB = Math.min(DRIVE_FRAMES.length - 1, fA + 1);
  const blend = reelPos - fA;

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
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
      <GuideStepBadge step="STEP 3/7" action="Real-Time 3D Driving" accent={BRAND.amber} />
      <TopBrandWatermark />
      <LowerThirdCaption
        title="Drive Smoothly to Keep Satisfaction High"
        subtitle="Watch traffic lights, surface grip & oncoming cars — smooth driving earns bigger tips!"
        accent={BRAND.amber}
        chips={['Live Physics', 'Traffic AI', 'Smooth = Bonus']}
      />
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 5: STEP 4 — STOP AT GREEN RING & BOARD PASSENGER (780 – 990, 7s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneStep4Pickup: React.FC = () => {
  const frame = useCurrentFrame();
  const doorOpenPhase = frame >= 122;

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {!doorOpenPhase ? (
        <>
          <ZoomSpotlight
            src="captures/g04_pickup_boarding.jpg"
            target={{ x: 410, y: 392, w: 545, h: 256, radius: 18 }}
            zoom={1.4}
            accent={BRAND.emerald}
            label="Stop Inside the Glowing Green Zone"
            zoomInStart={8}
            zoomInEnd={32}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 4/7" action="Pick Up Passenger" accent={BRAND.emerald} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Stop Inside the Green Beam — Sofia Waves You Over"
            subtitle="Pull gently to 0 KM/H inside the glowing green ring to begin real passenger boarding."
            accent={BRAND.emerald}
            chips={['Green Pickup Ring', 'Waving Rider', 'Stop at 0 KM/H']}
          />
        </>
      ) : (
        <Sequence from={122}>
          <ZoomSpotlight
            src="captures/g05_enroute_dropoff.jpg"
            target={{ x: 525, y: 332, w: 265, h: 260, radius: 14 }}
            zoom={1.55}
            accent={BRAND.emerald}
            label="Taxi Door Opens · Rider Enters!"
            zoomInStart={4}
            zoomInEnd={26}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 4/7" action="Passenger Boarding" accent={BRAND.emerald} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Wait Until the Door Closes Automatically"
            subtitle="Your passenger walks straight into the open taxi door. Don't reverse until onboarding finishes!"
            accent={BRAND.emerald}
            chips={['Auto Door', 'Wait to Board']}
          />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 6: STEP 5 — DRIVE TO DROPOFF & EXIT (990 – 1200, 7s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneStep5Dropoff: React.FC = () => {
  const frame = useCurrentFrame();
  const atDropoff = frame >= 86;

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {!atDropoff ? (
        <>
          <ZoomSpotlight
            src="captures/g05_dropoff_route.jpg"
            target={{ x: 1148, y: 84, w: 122, h: 120, radius: 12 }}
            zoom={1.82}
            accent={BRAND.amber}
            label="Follow Amber Route to Crown Hotel"
            zoomInStart={8}
            zoomInEnd={30}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 5/7" action="On Trip · Follow Amber GPS" accent={BRAND.amber} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="ON TRIP · Route Turns Amber to Destination"
            subtitle="Now follow the amber GPS line on the minimap straight to Crown Hotel (183m)."
            accent={BRAND.amber}
            chips={['ON TRIP · Sofia', 'Amber Route', '183m to Dropoff']}
          />
        </>
      ) : (
        <Sequence from={86}>
          <ZoomSpotlight
            src="captures/g06_dropoff_exiting.jpg"
            target={{ x: 404, y: 416, w: 472, h: 238, radius: 18 }}
            zoom={1.45}
            accent={BRAND.amberLight}
            label="Stop in Gold Zone · Passenger Exiting"
            zoomInStart={6}
            zoomInEnd={28}
          />
          <CinematicVignette />
          <GuideStepBadge step="STEP 5/7" action="Drop Off Passenger" accent={BRAND.amberLight} />
          <TopBrandWatermark />
          <LowerThirdCaption
            title="Stop in the Gold Dropoff Ring to Complete Ride"
            subtitle="Brake smoothly to 0 KM/H inside the gold beam at Crown Hotel so Sofia can exit safely."
            accent={BRAND.amberLight}
            chips={['Gold Dropoff Ring', '0m Remaining', 'Passenger Exiting']}
          />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 7: STEP 6 — REAL FARE PAYOUT (85% / 15%), XP & WALLET (1200 – 1410, 7s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneStep6Earn: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const showAchievement = frame >= 106;
  const walletPop = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 14, stiffness: 130 } });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      {!showAchievement ? (
        <ZoomSpotlight
          src="captures/g07_fare_earned.jpg"
          target={{ x: 418, y: 378, w: 444, h: 40, radius: 8 }}
          zoom={1.58}
          accent={BRAND.amberLight}
          label="Driver Keeps 85% (+$149 Payout!)"
          zoomInStart={8}
          zoomInEnd={30}
        />
      ) : (
        <Sequence from={106}>
          <ZoomSpotlight
            src="captures/g07_fare_earned.jpg"
            target={{ x: 528, y: 594, w: 224, h: 46, radius: 10 }}
            zoom={1.52}
            accent={BRAND.emerald}
            label="Bonus XP + Achievement Unlocked!"
            zoomInStart={4}
            zoomInEnd={24}
          />
        </Sequence>
      )}

      {/* Floating live wallet growth callout */}
      <div
        style={{
          position: 'absolute',
          top: 28,
          right: 184,
          padding: '8px 16px',
          borderRadius: 8,
          background: 'rgba(11,17,30,0.92)',
          border: `1.5px solid ${BRAND.emerald}`,
          color: BRAND.emerald,
          fontFamily: BRAND.mono,
          fontSize: 15,
          fontWeight: 900,
          transform: `scale(${interpolate(walletPop, [0, 1], [0.7, 1])})`,
          opacity: walletPop,
          boxShadow: '0 10px 24px rgba(0,0,0,0.55)',
          zIndex: 35,
        }}
      >
        WALLET $550 → $1,099 ↑
      </div>

      <CinematicVignette />
      <GuideStepBadge step="STEP 6/7" action="Earn Fare, Tips & XP" accent={BRAND.emerald} />
      <TopBrandWatermark />
      <LowerThirdCaption
        title="85% Driver Payout · 15% Platform Fee"
        subtitle="Sofia paid $175 gross (+$27 bonus) → +$149 direct to your wallet, 100% Satisfaction & +130 XP!"
        accent={BRAND.emerald}
        chips={['+$149 Payout', '100% Rating', '+130 XP']}
      />
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 8: STEP 7 — REAL ACCIDENT, POLICE STOP & AMBULANCE (1410 – 1830, 14s)
// ─────────────────────────────────────────────────────────────────────────────
const ACCIDENT_SLIDES = [
  {
    src: 'captures/g09_accident_impact.jpg',
    dur: 64,
    target: { x: 510, y: 594, w: 260, h: 46, radius: 10 },
    zoom: 1.42,
    label: 'Accident! Police Alerted ($150 Fine)',
    badge: 'STEP 7/7 · Accident Impact',
    title: 'Hit a Pedestrian? Police & EMS Dispatch Immediately',
    sub: 'Realistic grounded collision — no sky launching! Police fine risk toast appears right away.',
    accent: BRAND.rose,
    chips: ['Police Alerted', 'Grounded Physics'],
  },
  {
    src: 'captures/g10_police_alert.jpg',
    dur: 62,
    target: { x: 438, y: 38, w: 392, h: 42, radius: 10 },
    zoom: 1.48,
    label: 'Police Chase + Ambulance Racing In',
    badge: 'STEP 7/7 · Police Pursuit',
    title: 'Live Police Pursuit & Ambulance Distance HUD',
    sub: 'Both units arrive with flashing beacons, sirens & solid collision physics (zero pass-through!).',
    accent: '#ef4444',
    chips: ['POLICE PURSUIT $150', 'AMBULANCE 38m'],
  },
  {
    src: 'captures/police_phase_driver_exit.jpg',
    dur: 56,
    target: undefined,
    zoom: 1.0,
    label: undefined,
    badge: 'STEP 7/7 · Pull Over',
    title: 'Cruiser Boxes You In & Officer Exits',
    sub: 'Police cruiser stops behind your taxi while the ambulance tends to the injured pedestrian.',
    accent: BRAND.amber,
    chips: ['Solid Vehicles', 'Officer Exiting'],
  },
  {
    src: 'captures/g11_driver_exit.jpg',
    dur: 52,
    target: undefined,
    zoom: 1.0,
    label: undefined,
    badge: 'STEP 7/7 · Driver Exit',
    title: 'Officer: "Step Out of the Vehicle, Please."',
    sub: 'The taxi door opens and your driver steps onto the road beside the officer.',
    accent: BRAND.amberLight,
    chips: ['Real Cutscene', 'Door Opens'],
  },
  {
    src: 'captures/g12_talking.jpg',
    dur: 56,
    target: undefined,
    zoom: 1.0,
    label: undefined,
    badge: 'STEP 7/7 · Ticket Issued',
    title: 'Officer: "You Caused an Accident. Fine is $150."',
    sub: 'Face-to-face dialogue right beside your open taxi door with live officer clipboard animation.',
    accent: BRAND.sky,
    chips: ['Face-to-Face', '$150 Ticket'],
  },
  {
    src: 'captures/g14_fine_paid_toast.jpg',
    dur: 74,
    target: { x: 378, y: 262, w: 300, h: 295, radius: 14 },
    zoom: 1.5,
    label: 'Cash Handover · -$150 Fine Paid!',
    badge: 'STEP 7/7 · Paying Fine',
    title: 'Driver Hands Cash Directly to the Officer',
    sub: '"Paying $150 fine to the police officer..." — fine deducts live from your wallet balance!',
    accent: BRAND.emerald,
    chips: ['Cash Bundle', 'Live Wallet Cut'],
  },
  {
    src: 'captures/ambulance_rescue.jpg',
    dur: 56,
    target: undefined,
    zoom: 1.0,
    label: undefined,
    badge: 'STEP 7/7 · EMS Rescue',
    title: 'Ambulance Rescues the Injured Pedestrian',
    sub: 'Full emergency response clears the scene so you can return to your shift safely.',
    accent: BRAND.sky,
    chips: ['Ambulance Rescue', 'Back on Shift'],
  },
];

const SceneStep7Accident: React.FC = () => {
  const frame = useCurrentFrame();
  let acc = 0;
  let activeSlide = ACCIDENT_SLIDES[0];
  let slideStart = 0;
  for (const s of ACCIDENT_SLIDES) {
    if (frame < acc + s.dur) {
      activeSlide = s;
      slideStart = acc;
      break;
    }
    acc += s.dur;
    activeSlide = s;
    slideStart = acc - s.dur;
  }

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <Sequence from={slideStart} durationInFrames={activeSlide.dur + 2}>
        {activeSlide.target ? (
          <ZoomSpotlight
            src={activeSlide.src}
            target={activeSlide.target}
            zoom={activeSlide.zoom}
            accent={activeSlide.accent}
            label={activeSlide.label}
            zoomInStart={4}
            zoomInEnd={20}
          />
        ) : (
          <KenBurnsImage src={activeSlide.src} duration={activeSlide.dur + 4} startScale={1.02} endScale={1.09} />
        )}
        <CinematicVignette sirenPulse />
        <GuideStepBadge step="STEP 7/7" action={activeSlide.badge.replace('STEP 7/7 · ', '')} accent={activeSlide.accent} />
        <TopBrandWatermark />
        <LowerThirdCaption
          title={activeSlide.title}
          subtitle={activeSlide.sub}
          accent={activeSlide.accent}
          chips={activeSlide.chips}
        />
      </Sequence>
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 9: CONTROLS, CAMERAS & WEATHER (1830 – 2040, 7s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneControlsWeather: React.FC = () => {
  const frame = useCurrentFrame();

  if (frame < 56) {
    return (
      <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
        <ZoomSpotlight
          src="captures/controls_wheel.jpg"
          target={{ x: 8, y: 568, w: 118, h: 120, radius: 60 }}
          zoom={1.85}
          accent={BRAND.amberLight}
          label="Realistic 3-Spoke Steering Wheel"
          zoomInStart={4}
          zoomInEnd={20}
        />
        <CinematicVignette />
        <GuideStepBadge step="CONTROLS" action="Wheel · Tilt · Buttons · WASD" accent={BRAND.amberLight} />
        <TopBrandWatermark />
        <LowerThirdCaption
          title="Smooth Steering on Every Device"
          subtitle="Real 3-spoke steering wheel, orientation-aware Tilt, touch buttons & full keyboard WASD support."
          accent={BRAND.amberLight}
          chips={['3-Spoke Wheel', 'Tilt Steering', 'WASD / Arrows']}
        />
      </AbsoluteFill>
    );
  }

  if (frame < 110) {
    return (
      <Sequence from={56}>
        <ZoomSpotlight
          src="captures/controls_wheel.jpg"
          target={{ x: 1118, y: 566, w: 154, h: 146, radius: 14 }}
          zoom={1.78}
          accent={BRAND.emerald}
          label="GAS · BRAKE/REV · HORN · PARK"
          zoomInStart={4}
          zoomInEnd={18}
        />
        <CinematicVignette />
        <GuideStepBadge step="CONTROLS" action="Pedals, Horn & Handbrake" accent={BRAND.emerald} />
        <TopBrandWatermark />
        <LowerThirdCaption
          title="Responsive Pedals & Quick Actions"
          subtitle="Tap GAS to accelerate, BRAKE/REV to stop or reverse, HORN to warn traffic, PARK for instant handbrake."
          accent={BRAND.emerald}
          chips={['GAS', 'BRAKE / REV', 'HORN', 'PARK']}
        />
      </Sequence>
    );
  }

  if (frame < 156) {
    return (
      <Sequence from={110}>
        <KenBurnsImage src="captures/cam_cinematic.jpg" duration={50} startScale={1.02} endScale={1.08} />
        <CinematicVignette />
        <GuideStepBadge step="CAMERAS" action="4 Live Camera Views" accent={BRAND.sky} />
        <TopBrandWatermark />
        <LowerThirdCaption
          title="Switch Between Chase, Far, Hood & Cinematic"
          subtitle="Press C or tap CAM in the top bar anytime for your preferred driving perspective."
          accent={BRAND.sky}
          chips={['Chase', 'Far', 'Hood Cockpit', 'Cinematic']}
        />
      </Sequence>
    );
  }

  return (
    <Sequence from={156}>
      <KenBurnsImage src="captures/env_night_rain.jpg" duration={60} startScale={1.02} endScale={1.08} />
      <CinematicVignette />
      <GuideStepBadge step="WEATHER" action="Day · Sunset · Night + Rain" accent="#818cf8" />
      <TopBrandWatermark />
      <LowerThirdCaption
        title="Dynamic Weather & Wet Road Physics"
        subtitle="Switch time & weather live — glowing headlights, streetlamps & realistic wet asphalt grip."
        accent="#818cf8"
        chips={['Clear Day', 'Golden Sunset', 'Night + Rain']}
      />
    </Sequence>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 10: 3D GARAGE, CAREER, SETTINGS, FEEDBACK & PWA (2040 – 2220, 6s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneGarageAndMore: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < 62) {
    return (
      <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
        <ZoomSpotlight
          src="captures/garage_coupe.jpg"
          target={{ x: 472, y: 582, w: 650, h: 118, radius: 12 }}
          zoom={1.48}
          accent={BRAND.amber}
          label="Upgrade Engine, Handling, Armor & Paint"
          zoomInStart={4}
          zoomInEnd={22}
        />
        <CinematicVignette />
        <GuideStepBadge step="GARAGE" action="9 Playable Taxis & Upgrades" accent={BRAND.amber} />
        <TopBrandWatermark />
        <LowerThirdCaption
          title="Unlock 9 Taxis, Upgrade Stats & Repaint"
          subtitle="From Metro Hatch & Tuk-Tuk to Sport Coupe & 4x4 Jeep — repair damage and boost fare multipliers."
          accent={BRAND.amber}
          chips={['9 Taxis', '7 Paints', 'Lv.1–3 Upgrades']}
        />
      </AbsoluteFill>
    );
  }

  if (frame < 94) {
    return (
      <Sequence from={62}>
        <KenBurnsImage src="captures/garage_tuktuk.jpg" duration={36} startScale={1.01} endScale={1.06} />
        <CinematicVignette />
        <GuideStepBadge step="GARAGE" action="Sawari Metro Tuk-Tuk" accent={BRAND.emerald} />
        <TopBrandWatermark />
        <LowerThirdCaption
          title="Iconic 3-Wheel Tuk-Tuk & Full Taxi Fleet"
          subtitle="Choose your favorite cab style and maximize earnings in every city."
          accent={BRAND.emerald}
          chips={['Tuk-Tuk', 'Sedan', 'Hybrid', 'SUV', 'Pickup']}
        />
      </Sequence>
    );
  }

  // 3-card fan: Career, Settings & Firestore Feedback + Offline PWA
  const f = frame - 94;
  const p1 = spring({ frame: Math.max(0, f - 2), fps, config: { damping: 16, stiffness: 130 } });
  const p2 = spring({ frame: Math.max(0, f - 10), fps, config: { damping: 16, stiffness: 130 } });
  const p3 = spring({ frame: Math.max(0, f - 18), fps, config: { damping: 16, stiffness: 130 } });

  const cards = [
    { src: 'captures/modal_career.jpg', title: 'Career & Achievements', sub: 'Levels, XP & Ride History', p: p1, x: -380, rot: -4, accent: BRAND.emerald },
    { src: 'captures/modal_settings.jpg', title: '5 Languages & Quality', sub: 'EN / ES / FR / AR / JA', p: p2, x: 0, rot: 0, accent: BRAND.sky },
    { src: 'captures/modal_feedback.jpg', title: 'Direct Cloud Feedback', sub: 'Send bugs & ideas in-game', p: p3, x: 380, rot: 4, accent: BRAND.amber },
  ];

  return (
    <AbsoluteFill style={{ backgroundColor: '#070b14', fontFamily: BRAND.font }}>
      <AbsoluteFill style={{ opacity: 0.2 }}>
        <KenBurnsImage src="captures/city_tokyo.jpg" duration={90} startScale={1.08} endScale={1.14} filter="blur(8px)" />
      </AbsoluteFill>
      <CinematicVignette />
      <GuideStepBadge step="MORE" action="Career · Settings · Feedback · PWA" accent={BRAND.emerald} />
      <TopBrandWatermark />

      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', top: -18 }}>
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
            <Img src={staticFile(c.src)} style={{ width: '100%', height: 220, objectFit: 'cover' }} />
            <div style={{ padding: '12px 14px' }}>
              <div style={{ fontSize: 16, fontWeight: 900, color: BRAND.white }}>{c.title}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginTop: 3 }}>{c.sub}</div>
            </div>
          </div>
        ))}
      </AbsoluteFill>

      <LowerThirdCaption
        title="Install as an App & Play Offline Anytime"
        subtitle="Direct top-banner Install button, Career tracking, 5 languages & live cloud feedback."
        accent={BRAND.emerald}
        chips={['Offline PWA', '5 Languages', 'Firestore Feedback']}
      />
    </AbsoluteFill>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCENE 11: GRAND FINALE CTA (2220 – 2400, 6s)
// ─────────────────────────────────────────────────────────────────────────────
const SceneOutro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 14, stiffness: 130 } });
  const btn = spring({ frame: Math.max(0, frame - 30), fps, config: { damping: 14, stiffness: 140 } });
  const fadeOut = interpolate(frame, [154, 180], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg, opacity: fadeOut, fontFamily: BRAND.font }}>
      <AbsoluteFill style={{ display: 'flex', flexWrap: 'wrap', opacity: 0.34 }}>
        {[
          'captures/g04_pickup_boarding.jpg',
          'captures/env_night_rain.jpg',
          'captures/g06_dropoff_exiting.jpg',
          'captures/g14_fine_paid_toast.jpg',
        ].map((s) => (
          <div key={s} style={{ width: '50%', height: '50%', overflow: 'hidden' }}>
            <Img
              src={staticFile(s)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: `scale(${interpolate(frame, [0, 180], [1.06, 1.15])})`,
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
            fontSize: 80,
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
          <span>ACCEPT RIDES</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>PICKUP & DROPOFF</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>EARN 85% FARE</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>POLICE & AMBULANCE</span>
          <span style={{ color: BRAND.amber }}>•</span>
          <span>OFFLINE PWA</span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const SawariPromo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <Audio src={staticFile('audio/soundtrack.mp3')} volume={0.86} />

      <Sequence from={0} durationInFrames={150}>
        <SceneIntro />
      </Sequence>
      <Sequence from={150} durationInFrames={180}>
        <SceneStep1Start />
      </Sequence>
      <Sequence from={330} durationInFrames={210}>
        <SceneStep2Accept />
      </Sequence>
      <Sequence from={540} durationInFrames={240}>
        <SceneStep3GPS />
      </Sequence>
      <Sequence from={780} durationInFrames={210}>
        <SceneStep4Pickup />
      </Sequence>
      <Sequence from={990} durationInFrames={210}>
        <SceneStep5Dropoff />
      </Sequence>
      <Sequence from={1200} durationInFrames={210}>
        <SceneStep6Earn />
      </Sequence>
      <Sequence from={1410} durationInFrames={420}>
        <SceneStep7Accident />
      </Sequence>
      <Sequence from={1830} durationInFrames={210}>
        <SceneControlsWeather />
      </Sequence>
      <Sequence from={2040} durationInFrames={180}>
        <SceneGarageAndMore />
      </Sequence>
      <Sequence from={2220} durationInFrames={180}>
        <SceneOutro />
      </Sequence>

      <GlobalProgressBar totalFrames={TOTAL_FRAMES} />
    </AbsoluteFill>
  );
};
