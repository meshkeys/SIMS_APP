import { cn } from '@/lib/cn';

/**
 * The sign-in illustration: three strategic pillars rising, initiatives on
 * each linked into a climbing line of verified value that reaches the target,
 * with two floating read-outs. Decorative; drawn in the brand palette.
 */
export function StrategyIllustration({
  className,
  fit = 'cover',
}: {
  className?: string;
  /** cover fills the box (cropping); contain shows it whole. */
  fit?: 'cover' | 'contain';
}) {
  return (
    <svg
      viewBox="0 0 640 640"
      preserveAspectRatio={fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}
      aria-hidden="true"
      className={cn('h-full w-full', className)}
    >
      <defs>
        <pattern
          id="si-grid"
          width="40"
          height="40"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M40 0H0V40"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.045"
          />
        </pattern>
        <radialGradient id="si-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#d4a849" stopOpacity="0.32" />
          <stop offset="1" stopColor="#d4a849" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="si-blue" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#2f5c9a" stopOpacity="0.45" />
          <stop offset="1" stopColor="#2f5c9a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="si-pillar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2c5189" />
          <stop offset="1" stopColor="#12264a" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id="si-gold" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#b8862b" />
          <stop offset="1" stopColor="#f0cf7a" />
        </linearGradient>
        <linearGradient id="si-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d4a849" stopOpacity="0.22" />
          <stop offset="1" stopColor="#d4a849" stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect width="640" height="640" fill="url(#si-grid)" />
      <circle cx="520" cy="150" r="230" fill="url(#si-glow)" />
      <circle cx="140" cy="470" r="260" fill="url(#si-blue)" />

      {/* Pillars */}
      <g stroke="#ffffff" strokeOpacity="0.1">
        <rect
          x="120"
          y="380"
          width="84"
          height="260"
          rx="12"
          fill="url(#si-pillar)"
        />
        <rect
          x="248"
          y="300"
          width="84"
          height="340"
          rx="12"
          fill="url(#si-pillar)"
        />
        <rect
          x="376"
          y="220"
          width="84"
          height="420"
          rx="12"
          fill="url(#si-pillar)"
        />
      </g>
      <g fill="#d4a849">
        <rect x="132" y="392" width="60" height="5" rx="2.5" opacity="0.6" />
        <rect x="260" y="312" width="60" height="5" rx="2.5" opacity="0.8" />
        <rect x="388" y="232" width="60" height="5" rx="2.5" />
      </g>
      {/* Milestones inside the pillars */}
      <g fill="#ffffff" fillOpacity="0.14">
        <rect x="140" y="418" width="44" height="6" rx="3" />
        <rect x="140" y="434" width="30" height="6" rx="3" />
        <rect x="268" y="338" width="44" height="6" rx="3" />
        <rect x="268" y="354" width="34" height="6" rx="3" />
        <rect x="268" y="370" width="24" height="6" rx="3" />
        <rect x="396" y="258" width="44" height="6" rx="3" />
        <rect x="396" y="274" width="38" height="6" rx="3" />
        <rect x="396" y="290" width="28" height="6" rx="3" />
      </g>

      {/* Planned path (dashed) and verified value (gold) */}
      <path
        d="M162 330 C 220 300, 240 270, 290 250 S 380 190, 418 170 S 500 120, 540 96"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.25"
        strokeWidth="2"
        strokeDasharray="6 8"
      />
      <path
        d="M162 340 C 220 318, 240 282, 290 262 S 380 196, 418 180 S 500 120, 540 96 L 540 640 L 162 640 Z"
        fill="url(#si-area)"
      />
      <path
        d="M162 340 C 220 318, 240 282, 290 262 S 380 196, 418 180 S 500 120, 540 96"
        fill="none"
        stroke="url(#si-gold)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {/* Initiatives on each pillar */}
      <g stroke="#0c1a2e" strokeWidth="3">
        <circle cx="162" cy="340" r="9" fill="#f0cf7a" />
        <circle cx="290" cy="262" r="9" fill="#f0cf7a" />
        <circle cx="418" cy="180" r="9" fill="#f0cf7a" />
      </g>
      <g stroke="#d4a849" strokeOpacity="0.35" strokeWidth="1.5">
        <line x1="162" y1="349" x2="162" y2="380" />
        <line x1="290" y1="271" x2="290" y2="300" />
        <line x1="418" y1="189" x2="418" y2="220" />
      </g>

      {/* The target */}
      <g transform="translate(540 96)">
        <circle
          r="34"
          fill="none"
          stroke="#d4a849"
          strokeOpacity="0.25"
          strokeWidth="2"
        />
        <circle
          r="22"
          fill="none"
          stroke="#d4a849"
          strokeOpacity="0.5"
          strokeWidth="2"
        />
        <circle r="11" fill="url(#si-gold)" />
      </g>

      {/* Read-out: verified progress */}
      <g transform="translate(452 300)">
        <rect
          width="168"
          height="92"
          rx="14"
          fill="#ffffff"
          fillOpacity="0.07"
          stroke="#ffffff"
          strokeOpacity="0.16"
        />
        <rect
          x="18"
          y="20"
          width="58"
          height="7"
          rx="3.5"
          fill="#ffffff"
          fillOpacity="0.35"
        />
        <text
          x="18"
          y="58"
          fill="#ffffff"
          fontSize="24"
          fontWeight="600"
          fontFamily="inherit"
        >
          82%
        </text>
        <rect
          x="18"
          y="70"
          width="132"
          height="6"
          rx="3"
          fill="#ffffff"
          fillOpacity="0.12"
        />
        <rect x="18" y="70" width="108" height="6" rx="3" fill="#d4a849" />
        <circle cx="140" cy="44" r="9" fill="#2f8a55" />
        <path
          d="M135.5 44 l3 3 l6-6"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Read-out: benefits trend */}
      <g transform="translate(40 168)">
        <rect
          width="176"
          height="96"
          rx="14"
          fill="#ffffff"
          fillOpacity="0.07"
          stroke="#ffffff"
          strokeOpacity="0.16"
        />
        <rect
          x="18"
          y="20"
          width="70"
          height="7"
          rx="3.5"
          fill="#ffffff"
          fillOpacity="0.35"
        />
        <g fill="#ffffff" fillOpacity="0.22">
          <rect x="18" y="62" width="14" height="18" rx="3" />
          <rect x="40" y="54" width="14" height="26" rx="3" />
          <rect x="62" y="48" width="14" height="32" rx="3" />
        </g>
        <rect x="84" y="40" width="14" height="40" rx="3" fill="#d4a849" />
        <rect x="106" y="34" width="14" height="46" rx="3" fill="#e3bd63" />
        <path
          d="M128 52 l10 -12 l10 6 l12 -16"
          fill="none"
          stroke="#f0cf7a"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
