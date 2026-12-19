import React from "react";
import { AbsoluteFill, Audio, Easing, Img, Sequence, Video, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export type PromoProps = { footage: string[]; gameUrl: string; music?: string };
const C = { bg: "#070b12", cyan: "#21d4fd", green: "#12d69a", amber: "#ffbd45", white: "#f4f7fb", muted: "#a6b4c5" };

const footageForScene = [0, 0, 1, 2, 3, 4, 5, 0];\n\nconst scenes = [
  { start: 0, end: 6, eyebrow: "A WORLD OF YOUR OWN", title: "TAKE THE WHEEL.", sub: "Your next ride is waiting.", tag: "FREE-TO-PLAY  ·  3D TAXI SIMULATOR" },
  { start: 6, end: 14, eyebrow: "LIVE THE DRIVER'S SEAT", title: "DRIVE EVERY STREET.", sub: "Explore 3D city environments with traffic, pedestrians and changing road conditions.", tag: "3D WORLD  ·  TRAFFIC AI  ·  WEATHER" },
  { start: 14, end: 22, eyebrow: "THE NEXT FARE IS YOURS", title: "RIDE. EARN. REPEAT.", sub: "Automatic dispatch offers. Accept the call, collect your passenger and follow the route to the drop-off.", tag: "AUTO DISPATCH  ·  PICKUP & DROP-OFF" },
  { start: 22, end: 30, eyebrow: "MAKE IT YOUR RIDE", title: "BUILD YOUR FLEET.", sub: "Unlock vehicles, customize paint, repair damage and upgrade performance in the garage.", tag: "GARAGE  ·  PAINT  ·  UPGRADES" },
  { start: 30, end: 38, eyebrow: "YOUR PROGRESS. YOUR CITY.", title: "LEVEL UP YOUR SHIFT.", sub: "Earn fares, grow your wallet, gain XP and improve driver priority across global city districts.", tag: "CAREER  ·  WALLET  ·  GLOBAL CITIES" },
  { start: 38, end: 46, eyebrow: "PLAY YOUR WAY", title: "DESKTOP OR MOBILE.", sub: "Keyboard, touch steering, pedals and gyroscope tilt controls put you in command.", tag: "KEYBOARD  ·  TOUCH  ·  TILT" },
  { start: 46, end: 53, eyebrow: "READY WHEN YOU ARE", title: "TAKE IT OFFLINE.", sub: "Install Sawari as a PWA and keep supported game content available offline.", tag: "INSTALLABLE PWA  ·  OFFLINE SUPPORT" },
  { start: 53, end: 60, eyebrow: "YOUR SHIFT STARTS NOW", title: "PLAY SAWARI.", sub: "Start your engine. Find your next passenger. Make every ride count.", tag: "PLAY FREE" }
];

const Pill: React.FC<{ children: React.ReactNode; accent?: string }> = ({ children, accent = C.cyan }) => (
  <span style={{ border: `1px solid ${accent}66`, color: accent, borderRadius: 999, padding: "10px 18px", fontSize: 17, fontWeight: 800, letterSpacing: 2 }}>{children}</span>
);

const Background: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const drift = interpolate(f, [0, 1800], [0, 110], { extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ background: "radial-gradient(ellipse at 72% 42%, #18374b 0%, #0b1522 38%, #070b12 76%)", overflow: "hidden" }}>
    <div style={{ position: "absolute", inset: -200, opacity: 0.22, transform: `translate3d(${-drift}px, ${drift * 0.18}px, 0)`, backgroundImage: "linear-gradient(#5ce1ff22 1px, transparent 1px),linear-gradient(90deg,#5ce1ff22 1px,transparent 1px)", backgroundSize: "84px 84px" }} />
    <div style={{ position: "absolute", width: width * 0.6, height: width * 0.6, borderRadius: "50%", right: -width * 0.18, top: height * 0.04, background: "radial-gradient(circle,#00d6ff20,transparent 68%)" }} />
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "24%", background: "linear-gradient(transparent,#05080e)" }} />
  </AbsoluteFill>;
};

const FootageWindow: React.FC<{ src?: string; index: number }> = ({ src, index }) => {
  const { width, height } = useVideoConfig();
  const vertical = height > width;
  const frame = useCurrentFrame();
  const zoom = interpolate(frame, [0, 1800], [1.04, 1.12], { extrapolateRight: "clamp" });
  return <div style={{ position: "absolute", right: vertical ? "5%" : "6%", top: vertical ? "28%" : "16%", width: vertical ? "90%" : "58%", height: vertical ? "32%" : "68%", borderRadius: 28, overflow: "hidden", border: "2px solid #6fe8ff66", boxShadow: "0 30px 100px #000a", background: "#0a111b" }}>
    {src ? <Video src={staticFile(src)} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} /> :
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", padding: 34, background: "linear-gradient(145deg,#152638,#09111b)" }}>
        <div style={{ fontSize: vertical ? 24 : 18, color: C.amber, fontWeight: 900, letterSpacing: 4, marginBottom: 18 }}>REAL GAMEPLAY SLOT {index + 1}</div>
        <div style={{ fontSize: vertical ? 44 : 34, color: C.white, fontWeight: 900, textAlign: "center", lineHeight: 1.1 }}>ADD YOUR SAWARI RECORDING</div>
        <div style={{ color: C.muted, fontSize: vertical ? 22 : 17, marginTop: 20, textAlign: "center" }}>No gameplay is fabricated in this preview.</div>
      </AbsoluteFill>}
    <div style={{ position: "absolute", inset: 0, border: "1px solid #ffffff22", borderRadius: 28, pointerEvents: "none" }} />
    <div style={{ position: "absolute", left: 22, bottom: 18, padding: "9px 14px", background: "#07101bd9", borderRadius: 8, color: C.green, fontSize: 14, fontWeight: 900, letterSpacing: 2 }}>SAWARI // LIVE GAMEPLAY</div>
  </div>;
};

const Scene: React.FC<{ sceneIndex: number; footage: string[]; gameUrl: string }> = ({ sceneIndex, footage, gameUrl }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const scene = scenes[sceneIndex];
  const vertical = height > width;
  const enter = interpolate(frame, [0, 18], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const fadeOut = interpolate(frame, [scene.end - scene.start - 18, scene.end - scene.start], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const opacity = enter * fadeOut;
  return <AbsoluteFill>
    <Background />
    <FootageWindow src={footage[footageForScene[sceneIndex]] || undefined} index={sceneIndex} />
    <div style={{ position: "absolute", left: vertical ? "6%" : "7%", top: vertical ? "7%" : "17%", width: vertical ? "88%" : "40%", opacity, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
      <Pill accent={sceneIndex === 2 ? C.green : C.cyan}>{scene.eyebrow}</Pill>
      <div style={{ marginTop: 34, color: C.white, fontSize: vertical ? 76 : 92, lineHeight: 0.96, fontWeight: 1000, letterSpacing: -4, maxWidth: "100%", textShadow: "0 8px 35px #000b" }}>{scene.title}</div>
      <div style={{ marginTop: 26, maxWidth: vertical ? "100%" : 650, color: C.muted, fontSize: vertical ? 31 : 29, lineHeight: 1.35, fontWeight: 500 }}>{scene.sub}</div>
      <div style={{ marginTop: 32, color: C.amber, fontSize: vertical ? 18 : 16, fontWeight: 900, letterSpacing: 2 }}>{scene.tag}</div>
    </div>
    <div style={{ position: "absolute", left: vertical ? "6%" : "7%", bottom: vertical ? "8%" : "8%", display: "flex", alignItems: "center", gap: 14, color: C.white, fontSize: vertical ? 25 : 21, fontWeight: 900, letterSpacing: 2 }}>
      <Img src={staticFile("brand/sawari-icon.svg")} style={{ width: 46, height: 46, borderRadius: 12 }} />
      <span>SAWARI</span><span style={{ color: C.muted, fontWeight: 500 }}> / {gameUrl}</span>
    </div>
    <div style={{ position: "absolute", right: "6%", bottom: "8%", width: "24%", height: 5, background: "#ffffff22", borderRadius: 9 }}>
      <div style={{ width: `${((sceneIndex + 1) / scenes.length) * 100}%`, height: "100%", background: C.cyan, borderRadius: 9 }} />
    </div>
  </AbsoluteFill>;
};

export const SawariPromo: React.FC<PromoProps> = ({ footage, gameUrl, music }) => (
  <AbsoluteFill style={{ backgroundColor: C.bg, fontFamily: "Arial, Helvetica, sans-serif" }}>\n    {music ? <Audio src={staticFile(music)} volume={0.28} /> : null}
    {scenes.map((scene, i) => <Sequence key={scene.start} from={scene.start * 30} durationInFrames={(scene.end - scene.start) * 30}>
      <Scene sceneIndex={i} footage={footage} gameUrl={gameUrl} />
    </Sequence>)}
  </AbsoluteFill>
);
