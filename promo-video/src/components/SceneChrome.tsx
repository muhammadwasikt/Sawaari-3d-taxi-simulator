import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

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
