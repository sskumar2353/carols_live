import React, { useEffect, useRef } from 'react';

/**
 * Gentle 60fps falling snowflakes + warm Christmas gold sparkles
 */
export function SnowfallCanvas() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let time = 0;

    const flakes = Array.from({ length: 58 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.4 + Math.random() * 2.8,
      speedY: 0.00045 + Math.random() * 0.00075,
      swayAmp: 0.008 + Math.random() * 0.014,
      swayFreq: 0.8 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
      isGoldSparkle: i % 6 === 0
    }));

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize);

    function draw() {
      if (!document.hidden) {
        time += 0.016;
        ctx.clearRect(0, 0, width, height);

        for (const f of flakes) {
          f.y += f.speedY;
          if (f.y > 1.03) {
            f.y = -0.03;
            f.x = Math.random();
          }

          const px = (f.x + Math.sin(time * f.swayFreq + f.phase) * f.swayAmp) * width;
          const py = f.y * height;

          if (f.isGoldSparkle) {
            const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.4 + f.phase));
            ctx.fillStyle = `rgba(212, 164, 56, ${twinkle * 0.55})`;
            ctx.beginPath();
            ctx.arc(px, py, f.r * 1.15, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.shadowColor = 'rgba(18, 64, 42, 0.14)';
            ctx.shadowBlur = 3;
            ctx.beginPath();
            ctx.arc(px, py, f.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    }

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none z-20"
      aria-hidden="true"
    />
  );
}

/**
 * Twinkling Christmas fairy lights strand beneath the sticky header
 */
export function FairyLightsGarland() {
  const bulbs = Array.from({ length: 24 }, (_, i) => i);
  const colors = ['#D4A438', '#C4242B', '#1E6B45', '#F59E0B'];

  return (
    <div
      className="w-full overflow-hidden h-5 bg-gradient-to-b from-[#103D27] to-transparent pointer-events-none select-none relative"
      aria-hidden="true"
    >
      <div className="max-w-[1440px] mx-auto flex items-start justify-between px-3">
        {bulbs.map((idx) => {
          const color = colors[idx % colors.length];
          return (
            <div key={idx} className="flex flex-col items-center">
              <span className="w-[1px] h-1.5 bg-[#0A291A]" />
              <span
                className="w-2.5 h-3 rounded-full xmas-bulb"
                style={{
                  backgroundColor: color,
                  boxShadow: `0 0 10px ${color}`,
                  animationDelay: `${(idx % 5) * 0.35}s`
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Animated Santa Claus & Reindeer Sleigh gliding across a starry Christmas sky strip
 */
export function SantaSleighSky({ churchName = "The Potter's Church" }) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-[#D4A438]/45 bg-gradient-to-r from-[#0B2B1D] via-[#13462F] to-[#0B2B1D] text-white px-5 py-3.5 shadow-md">
      {/* Twinkling background stars */}
      <div className="absolute inset-0 pointer-events-none opacity-65" aria-hidden="true">
        <span className="xmas-star" style={{ left: '8%', top: '22%', animationDelay: '0s' }} />
        <span className="xmas-star" style={{ left: '24%', top: '65%', animationDelay: '0.6s' }} />
        <span className="xmas-star" style={{ left: '44%', top: '20%', animationDelay: '1.1s' }} />
        <span className="xmas-star" style={{ left: '68%', top: '58%', animationDelay: '0.4s' }} />
        <span className="xmas-star" style={{ left: '84%', top: '24%', animationDelay: '1.5s' }} />
        <span className="xmas-star" style={{ left: '93%', top: '68%', animationDelay: '0.9s' }} />
      </div>

      {/* Gliding Santa + Reindeer Sleigh */}
      <div className="santa-fly-track pointer-events-none" aria-hidden="true">
        <svg
          viewBox="0 0 260 56"
          className="w-56 sm:w-64 h-12 drop-shadow-[0_4px_10px_rgba(212,164,56,0.35)]"
          fill="none"
        >
          {/* Golden stardust trail */}
          <path
            d="M4 38 Q32 32 58 37"
            stroke="#F6D57A"
            strokeWidth="2"
            strokeDasharray="3 4"
            strokeLinecap="round"
            opacity="0.7"
          />
          {/* Sleigh runners */}
          <path
            d="M58 44 Q84 48 112 43 M66 44 L70 36 M98 44 L100 36"
            stroke="#F6D57A"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          {/* Sleigh body */}
          <path
            d="M60 28 C64 40 98 42 108 32 L114 24 C106 28 96 29 88 29 L62 24 Z"
            fill="#C4242B"
            stroke="#F6D57A"
            strokeWidth="1.5"
          />
          {/* Gift sack */}
          <circle cx="72" cy="24" r="7" fill="#1E6B45" stroke="#F6D57A" strokeWidth="1.2" />
          {/* Santa body & face */}
          <circle cx="90" cy="22" r="6" fill="#C4242B" />
          <circle cx="91" cy="14" r="4.5" fill="#FFE0C8" />
          {/* Santa beard */}
          <path d="M87 15 Q91 21 95 15 Z" fill="#FFFFFF" />
          {/* Santa hat */}
          <path d="M86 12 L91 5 L96 12 Z" fill="#C4242B" />
          <circle cx="91" cy="5" r="2" fill="#FFFFFF" />
          {/* Reins */}
          <path d="M98 20 Q135 28 196 24" stroke="#F6D57A" strokeWidth="1.2" opacity="0.85" />
          {/* Reindeer 1 */}
          <g transform="translate(148, 14)">
            <ellipse cx="16" cy="16" rx="10" ry="5.5" fill="#9C6644" />
            <circle cx="26" cy="10" r="4.2" fill="#9C6644" />
            <circle cx="30" cy="10" r="1.8" fill="#EF4444" />
            <path d="M25 6 L23 1 M25 6 L28 2" stroke="#F6D57A" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M10 21 L7 29 M21 21 L25 28" stroke="#7F4F24" strokeWidth="2" strokeLinecap="round" />
          </g>
          {/* Lead Reindeer (Rudolph) */}
          <g transform="translate(198, 10)">
            <ellipse cx="16" cy="16" rx="10.5" ry="5.5" fill="#B07D56" />
            <circle cx="27" cy="10" r="4.4" fill="#B07D56" />
            <circle cx="32" cy="10" r="2.2" fill="#FF3B3B" />
            <path d="M26 6 L24 0 M26 6 L30 1" stroke="#F6D57A" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M10 21 L6 30 M22 21 L27 28" stroke="#7F4F24" strokeWidth="2" strokeLinecap="round" />
          </g>
        </svg>
      </div>

      {/* Caption overlay */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#C4242B] text-[10px] font-extrabold uppercase tracking-widest text-white shadow">
            Joy to the World
          </span>
          <p className="text-xs sm:text-sm font-semibold text-[#FFF7E2]">
            {churchName} &bull; Christmas Carols Season
          </p>
        </div>
        <span className="text-[11px] font-medium text-[#F6D57A]">
          ✨ Peace &bull; Hope &bull; Joy
        </span>
      </div>
    </div>
  );
}

/**
 * Cheerful Waving Santa Claus Mascot Badge
 */
export function WavingSantaMascot({ className = '' }) {
  return (
    <div
      className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-2xl bg-[#C4242B]/90 border border-[#F6D57A]/60 shadow-lg select-none ${className}`}
      title="Merry Christmas!"
    >
      <svg viewBox="0 0 48 48" className="w-8 h-8 shrink-0 santa-bob" fill="none">
        {/* Hat */}
        <path d="M12 20 C14 9 34 9 36 20 Z" fill="#D92B2B" />
        <circle cx="35" cy="13" r="3.5" fill="#FFFFFF" />
        <rect x="10" y="18" width="28" height="5.5" rx="2.75" fill="#FFFFFF" />
        {/* Face */}
        <circle cx="24" cy="27" r="9.5" fill="#FFD9BE" />
        {/* Rosy cheeks & eyes */}
        <circle cx="20.5" cy="25.5" r="1.2" fill="#18211D" />
        <circle cx="27.5" cy="25.5" r="1.2" fill="#18211D" />
        <circle cx="18.5" cy="28" r="1.6" fill="#F87171" opacity="0.6" />
        <circle cx="29.5" cy="28" r="1.6" fill="#F87171" opacity="0.6" />
        {/* Nose */}
        <circle cx="24" cy="27.5" r="1.8" fill="#EF4444" />
        {/* Beard */}
        <path d="M14 28 C14 39 34 39 34 28 C30 31 18 31 14 28 Z" fill="#FFFFFF" />
        {/* Waving hand */}
        <g className="santa-wave" style={{ transformOrigin: '40px 34px' }}>
          <circle cx="41" cy="28" r="3.5" fill="#FFFFFF" />
        </g>
      </svg>
      <div className="pr-1 leading-tight">
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#FDE68A]">
          Merry Christmas
        </p>
        <p className="text-[11px] font-bold text-white">Carols Live!</p>
      </div>
    </div>
  );
}
