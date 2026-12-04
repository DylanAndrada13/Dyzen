/** Dylan's hexagonal D (same geometry as the portfolio's public/brand/logo-d.svg). */
export default function Logo({ className, title = 'Dyzen' }: { className?: string; title?: string }) {
  return (
    <svg className={className} viewBox="-20 -20 460 560" role="img" aria-label={title}>
      <defs>
        <linearGradient id="dz-facet" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#ff1a3c" />
          <stop offset="1" stopColor="#5e0010" />
        </linearGradient>
        <linearGradient id="dz-fade" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor="#ff1f42" />
          <stop offset="0.7" stopColor="#ff1f42" />
          <stop offset="1" stopColor="#6a3a42" />
        </linearGradient>
      </defs>
      <g fill="none" strokeWidth="9" strokeLinejoin="miter" strokeLinecap="square">
        <path className="dl dl-1" pathLength={1} stroke="url(#dz-fade)" d="M15 105 L178 13 L406 148 L406 346 L129 504 L129 435" />
        <path className="dl dl-2" pathLength={1} stroke="url(#dz-fade)" d="M15 105 L121 152 L121 345 L15 406 Z" />
        <path className="dl dl-3" pathLength={1} stroke="#ff1f42" d="M127 348 L127 152 L302 247 L302 328" />
        <path className="dl-facet" fill="url(#dz-facet)" stroke="none" d="M127 348 L302 247 L302 328 L129 435 Z" />
      </g>
    </svg>
  );
}
