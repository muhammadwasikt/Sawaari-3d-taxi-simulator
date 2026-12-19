import React from 'react';
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

export const BRAND = {
  bg: '#090d16',
  panel: 'rgba(11, 17, 30, 0.86)',
  amber: '#f59e0b',
  amberLight: '#fbbf24',
  emerald: '#10b981',
  sky: '#38bdf8',
  rose: '#f43f5e',
  white: '#f8fafc',
  muted: '#94a3b8',
  font: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
};

export const SawariLogoMark: React.FC<{ size?: number }> = ({ size = 58 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    <rect width="64" height="64" rx="14" fill="#f59e0b" />
    <path d="M14 42L19 25H45L50 42H14Z" fill="#0f172a" />
    <path d="M22 25L25 18H39L42 25H22Z" fill="#0f172a" />
    <rect x="26" y="13" width="12" height="6" rx="2" fill="#0f172a" />
    <rect x="21" y="27" width="22" height="8" rx="2" fill="#fef3c7" />
    <rect x="16" y="42" width="10" height="7" rx="2" fill="#0f172a" />
    <rect x="38" y="42" width="10" height="7" rx="2" fill="#0f172a" />
    <circle cx="22" cy="39" r="2.2" fill="#fbbf24" />
    <circle cx="42" cy="39" r="2.2" fill="#fbbf24" />
  </svg>
);

export const CinematicVignette: React.FC<{ tint?: string; sirenPulse?: boolean }> = ({
  tint = 'rgba(0,0,0,0)',
  sirenPulse = false,
}) => {
  const frame = useCurrentFrame();
  const pulse = sirenPulse ? Math.sin(frame * 0.42) : 0;
  const leftGlow = sirenPulse && pulse > 0 ? Math.abs(pulse) * 0.34 : 0;
  const rightGlow = sirenPulse && pulse < 0 ? Math.abs(pulse) * 0.34 : 0;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0) 48%, rgba(6,10,18,0.68) 100%)',
        }}
      />
      <div style={{ position: 'absolute', inset: 0, background: tint }} />
      {sirenPulse && (
        <>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `linear-gradient(90deg, rgba(239,68,68,${leftGlow}) 0%, transparent 32%, transparent 68%, rgba(59,130,246,${rightGlow}) 100%)`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              border: `4px solid ${pulse >= 0 ? `rgba(239,68,68,${0.45 + leftGlow})` : `rgba(59,130,246,${0.45 + rightGlow})`}`,
              boxSizing: 'border-box',
            }}
          />
        </>
      )}
    </AbsoluteFill>
  );
};

export const SectionTag: React.FC<{
  index: string;
  label: string;
  accent?: string;
  top?: number;
  left?: number;
}> = ({ index, label, accent = BRAND.amber, top = 34, left = 42 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const prog = spring({ frame, fps, config: { damping: 16, stiffness: 160 } });
  const tx = interpolate(prog, [0, 1], [-40, 0]);
  return (
    <div
      style={{
        position: 'absolute',
        top,
        left,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 16px',
        background: BRAND.panel,
        borderLeft: `4px solid ${accent}`,
        borderRadius: 6,
        backdropFilter: 'blur(10px)',
        transform: `translateX(${tx}px)`,
        opacity: prog,
        fontFamily: BRAND.font,
        boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
      }}
    >
      <span
        style={{
          fontFamily: BRAND.mono,
          fontSize: 13,
          fontWeight: 800,
          color: accent,
          letterSpacing: 1.5,
        }}
      >
        {index}
      </span>
      <span
        style={{
          fontSize: 14,
          fontWeight: 800,
          color: BRAND.white,
          letterSpacing: 2.2,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </span>
    </div>
  );
};

export const LowerThirdCaption: React.FC<{
  title: string;
  subtitle: string;
  accent?: string;
  chips?: string[];
  bottom?: number;
}> = ({ title, subtitle, accent = BRAND.amber, chips = [], bottom = 46 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const prog = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 140 } });
  const y = interpolate(prog, [0, 1], [34, 0]);

  return (
    <div
      style={{
        position: 'absolute',
        left: 42,
        right: 42,
        bottom,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: 24,
        transform: `translateY(${y}px)`,
        opacity: prog,
        fontFamily: BRAND.font,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          maxWidth: 740,
          padding: '16px 22px',
          background: 'linear-gradient(135deg, rgba(9,13,22,0.92) 0%, rgba(15,23,42,0.82) 100%)',
          borderLeft: `5px solid ${accent}`,
          borderRadius: 10,
          boxShadow: '0 16px 40px rgba(0,0,0,0.58)',
        }}
      >
        <div
          style={{
            fontSize: 34,
            fontWeight: 900,
            color: BRAND.white,
            lineHeight: 1.08,
            letterSpacing: -0.6,
          }}
        >
          {title}
        </div>
        <div
          style={{
            marginTop: 7,
            fontSize: 16,
            fontWeight: 600,
            color: '#cbd5e1',
            lineHeight: 1.35,
          }}
        >
          {subtitle}
        </div>
      </div>

      {chips.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, maxWidth: 420 }}>
          {chips.map((c, idx) => (
            <div
              key={c}
              style={{
                padding: '7px 13px',
                borderRadius: 8,
                background: 'rgba(11, 17, 30, 0.88)',
                border: `1.5px solid ${idx === 0 ? accent : 'rgba(148,163,184,0.35)'}`,
                color: idx === 0 ? accent : BRAND.white,
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: 0.7,
                textTransform: 'uppercase',
                whiteSpace: 'nowrap',
              }}
            >
              {c}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const GlobalProgressBar: React.FC<{ totalFrames: number }> = ({ totalFrames }) => {
  const frame = useCurrentFrame();
  const pct = Math.min(100, Math.max(0, (frame / totalFrames) * 100));
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 5,
        background: 'rgba(15,23,42,0.85)',
        zIndex: 99,
      }}
    >
      <div
        style={{
          height: '100%',
          width: `${pct}%`,
          background: `linear-gradient(90deg, ${BRAND.amber} 0%, ${BRAND.emerald} 55%, ${BRAND.sky} 100%)`,
          boxShadow: `0 0 12px ${BRAND.amber}`,
        }}
      />
    </div>
  );
};

export const TopBrandWatermark: React.FC = () => (
  <div
    style={{
      position: 'absolute',
      top: 32,
      right: 42,
      display: 'flex',
      alignItems: 'center',
      gap: 9,
      padding: '6px 12px',
      borderRadius: 8,
      background: 'rgba(9,13,22,0.72)',
      border: '1px solid rgba(245,158,11,0.38)',
      fontFamily: BRAND.font,
      pointerEvents: 'none',
    }}
  >
    <SawariLogoMark size={24} />
    <span style={{ fontSize: 13, fontWeight: 900, letterSpacing: 2, color: BRAND.white }}>
      SAWARI
    </span>
  </div>
);

export interface SpotlightBox {
  x: number;
  y: number;
  w: number;
  h: number;
  radius?: number;
}

/**
 * Renders a real 1280x720 screenshot inside a smooth camera pan+zoom container
 * that zooms directly onto a target UI/world region, dims the surroundings with
 * a crisp cutout mask, draws a glowing border, optional callout badge, and an
 * optional animated pointer click ripple directly on the target button.
 */
export const ZoomSpotlight: React.FC<{
  src: string;
  target: SpotlightBox;
  zoom?: number;
  dimOpacity?: number;
  accent?: string;
  label?: string;
  showCursor?: boolean;
  clickFrame?: number;
  zoomInStart?: number;
  zoomInEnd?: number;
  zoomOutStart?: number;
  zoomOutEnd?: number;
  children?: React.ReactNode;
}> = ({
  src,
  target,
  zoom = 1.48,
  dimOpacity = 0.56,
  accent = BRAND.amber,
  label,
  showCursor = false,
  clickFrame = 36,
  zoomInStart = 8,
  zoomInEnd = 28,
  zoomOutStart,
  zoomOutEnd,
  children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Compute smooth zoom progress (in -> hold -> optional out)
  const inProg = interpolate(frame, [zoomInStart, zoomInEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const easedIn = 1 - Math.pow(1 - inProg, 3);
  const outProg =
    zoomOutStart !== undefined && zoomOutEnd !== undefined
      ? interpolate(frame, [zoomOutStart, zoomOutEnd], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;
  const easedOut = outProg * outProg;
  const active = Math.max(0, easedIn * (1 - easedOut));

  const scale = 1 + (zoom - 1) * active;

  // Target center in 1280x720 frame
  const cx = target.x + target.w / 2;
  const cy = target.y + target.h / 2;

  // Shift so target moves toward the comfortable middle of the viewport,
  // clamped so the screenshot edges never expose empty background.
  const desiredTx = (640 - cx) * scale;
  const desiredTy = (325 - cy) * scale; // slightly above vertical center to clear lower-third
  const maxShiftX = (scale - 1) * 640;
  const maxShiftY = (scale - 1) * 360;
  const clampedTx = Math.max(-maxShiftX, Math.min(maxShiftX, desiredTx));
  const clampedTy = Math.max(-maxShiftY, Math.min(maxShiftY, desiredTy));
  const tx = clampedTx * active;
  const ty = clampedTy * active;

  const r = target.radius ?? 10;
  const pad = 6;
  const bx = target.x - pad;
  const by = target.y - pad;
  const bw = target.w + pad * 2;
  const bh = target.h + pad * 2;

  const pulse = 0.5 + 0.5 * Math.sin(frame * 0.25);

  // Label position: place below target if target is in upper half, else above
  const labelBelow = cy < 360;
  const labelTop = labelBelow ? by + bh + 12 : Math.max(16, by - 40);
  const labelLeft = Math.max(14, Math.min(1040, bx));

  // Cursor animation (slides in toward button center, presses at clickFrame)
  const cursorMove = spring({
    frame: Math.max(0, frame - Math.max(0, clickFrame - 18)),
    fps,
    config: { damping: 16, stiffness: 120 },
  });
  const curX = interpolate(cursorMove, [0, 1], [cx + 120, cx]);
  const curY = interpolate(cursorMove, [0, 1], [cy + 85, cy + 4]);
  const clickDelta = frame - clickFrame;
  const cursorScale =
    clickDelta >= 0 && clickDelta < 8
      ? interpolate(clickDelta, [0, 3, 8], [1, 0.78, 1])
      : 1;
  const rippleProg =
    clickDelta >= 0 && clickDelta < 22
      ? interpolate(clickDelta, [0, 22], [0, 1])
      : -1;

  return (
    <AbsoluteFill style={{ overflow: 'hidden', backgroundColor: BRAND.bg }}>
      <div
        style={{
          position: 'absolute',
          width: 1280,
          height: 720,
          left: 0,
          top: 0,
          transformOrigin: '640px 360px',
          transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
        }}
      >
        <Img
          src={staticFile(src)}
          style={{ width: 1280, height: 720, display: 'block', objectFit: 'cover' }}
        />

        {/* Cutout spotlight overlay using SVG mask so target stays 100% crisp */}
        {active > 0.02 && (
          <svg
            width={1280}
            height={720}
            viewBox="0 0 1280 720"
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            <defs>
              <mask id={`spot-${Math.round(target.x)}-${Math.round(target.y)}-${Math.round(target.w)}`}>
                <rect x="0" y="0" width="1280" height="720" fill="white" />
                <rect x={bx} y={by} width={bw} height={bh} rx={r} fill="black" />
              </mask>
            </defs>
            <rect
              x="0"
              y="0"
              width="1280"
              height="720"
              fill={`rgba(5,9,18,${dimOpacity * active})`}
              mask={`url(#spot-${Math.round(target.x)}-${Math.round(target.y)}-${Math.round(target.w)})`}
            />
            <rect
              x={bx}
              y={by}
              width={bw}
              height={bh}
              rx={r}
              fill="none"
              stroke={accent}
              strokeWidth={3.2 + pulse * 1.6}
              opacity={active}
            />
          </svg>
        )}

        {/* Click ripple */}
        {showCursor && rippleProg >= 0 && (
          <div
            style={{
              position: 'absolute',
              left: cx - 34,
              top: cy - 34,
              width: 68,
              height: 68,
              borderRadius: '50%',
              border: `4px solid ${accent}`,
              transform: `scale(${0.25 + rippleProg * 1.35})`,
              opacity: 1 - rippleProg,
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Animated callout pill attached right beside the zoomed element */}
        {label && active > 0.25 && (
          <div
            style={{
              position: 'absolute',
              left: labelLeft,
              top: labelTop,
              padding: '5px 12px',
              borderRadius: 6,
              background: accent,
              color: '#090d16',
              fontFamily: BRAND.font,
              fontSize: 13,
              fontWeight: 900,
              letterSpacing: 0.7,
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              boxShadow: '0 8px 20px rgba(0,0,0,0.65)',
              opacity: Math.min(1, (active - 0.2) * 1.5),
              transform: `scale(${1 / Math.max(1, scale * 0.76)})`,
              transformOrigin: labelBelow ? 'top left' : 'bottom left',
            }}
          >
            {label}
          </div>
        )}

        {/* Animated pointer arrow */}
        {showCursor && frame >= Math.max(0, clickFrame - 18) && (
          <div
            style={{
              position: 'absolute',
              left: curX - 8,
              top: curY - 4,
              transform: `scale(${cursorScale})`,
              filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.75))',
              pointerEvents: 'none',
            }}
          >
            <svg width="34" height="38" viewBox="0 0 28 32" fill="none">
              <path
                d="M3 2L24 14L14 16.5L19 27.5L14.5 29.5L9.5 18.5L3 24.5V2Z"
                fill="#ffffff"
                stroke="#090d16"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}

        {children}
      </div>
    </AbsoluteFill>
  );
};

export const GuideStepBadge: React.FC<{
  step: string;
  action: string;
  accent?: string;
}> = ({ step, action, accent = BRAND.amber }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const prog = spring({ frame, fps, config: { damping: 16, stiffness: 160 } });
  const tx = interpolate(prog, [0, 1], [-40, 0]);
  return (
    <div
      style={{
        position: 'absolute',
        top: 28,
        left: 36,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 16px',
        background: 'rgba(9,13,22,0.9)',
        border: `1.5px solid ${accent}`,
        borderLeft: `5px solid ${accent}`,
        borderRadius: 8,
        transform: `translateX(${tx}px)`,
        opacity: prog,
        fontFamily: BRAND.font,
        boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
        zIndex: 30,
      }}
    >
      <span
        style={{
          fontFamily: BRAND.mono,
          fontSize: 12,
          fontWeight: 900,
          color: '#090d16',
          background: accent,
          padding: '2px 7px',
          borderRadius: 4,
          letterSpacing: 1,
        }}
      >
        {step}
      </span>
      <span
        style={{
          fontSize: 14,
          fontWeight: 800,
          color: BRAND.white,
          letterSpacing: 1.4,
          textTransform: 'uppercase',
        }}
      >
        {action}
      </span>
    </div>
  );
};

