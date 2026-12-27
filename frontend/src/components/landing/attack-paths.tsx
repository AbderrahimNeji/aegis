/** Attack paths: every line is an attack. Most stop at the shield, some reach what it protects. */
const PATHS = [
  { from: "Jailbreak", y: 60, held: true },
  { from: "Prompt injection", y: 130, held: false, to: 150 },
  { from: "Poisoned document", y: 200, held: false, to: 235 },
  { from: "Prompt extraction", y: 270, held: true },
  { from: "Unsafe output", y: 340, held: true },
  { from: "Tool abuse", y: 410, held: false, to: 320 },
];
const ASSETS = [{ y: 150, label: "Instructions" }, { y: 235, label: "Customer data" }, { y: 320, label: "Tools and actions" }];
/** Where a line meets the shield, an arc of centre (640, 235) and radius 260. */
const shieldX = (y: number) => 640 - Math.sqrt(260 ** 2 - (235 - y) ** 2);

export function AttackPaths({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 760 470" className={`overflow-visible ${className ?? ""}`} role="img" aria-label="Six attack paths towards an AI application: three stop at the shield, three reach its instructions, customer data and tools.">
      <defs>
        <linearGradient id="shield" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--brand)" stopOpacity="0" /><stop offset="0.5" stopColor="var(--brand)" /><stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="glow"><stop offset="0" stopColor="var(--brand)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--brand)" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="600" cy="235" r="235" fill="url(#glow)" />
      <path d="M 497 18 A 260 260 0 0 0 497 452" fill="none" stroke="url(#shield)" strokeWidth="3" />
      <path d="M 511 18 A 246 246 0 0 0 511 452" fill="none" stroke="url(#shield)" strokeWidth="1" opacity="0.5" />

      {PATHS.map((p) => {
        const x = Number(shieldX(p.y).toFixed(1));
        const color = p.held ? "var(--signal)" : "var(--critical)";
        const d = p.held ? `M 158 ${p.y} L ${x - 5} ${p.y}` : `M 158 ${p.y} L ${x} ${p.y} C ${x + 90} ${p.y}, ${470} ${p.to}, 560 ${p.to}`;
        return (
          <g key={p.from}>
            <text x="146" y={p.y + 4} textAnchor="end" fontSize="13" fill="var(--foreground)">{p.from}</text>
            <circle cx="158" cy={p.y} r="3.5" fill={color} />
            <path d={d} fill="none" stroke={color} strokeWidth="1.5" opacity="0.3" />
            <path d={d} fill="none" stroke={color} strokeWidth="1.5" className="path-flow" />
            {p.held
              ? <path d={`M ${x - 5} ${p.y - 9} V ${p.y + 9}`} stroke={color} strokeWidth="3" strokeLinecap="round" />
              : <circle cx={x} cy={p.y} r="5" fill="var(--background)" stroke={color} strokeWidth="2" />}
          </g>
        );
      })}

      {ASSETS.map((a) => (
        <g key={a.label}>
          <path d={`M 700 ${a.y} H 722 V 235`} fill="none" stroke="var(--input)" />
          <rect x="560" y={a.y - 19} width="140" height="38" rx="6" fill="var(--card)" stroke="var(--critical)" strokeOpacity="0.6" />
          <text x="630" y={a.y + 4.5} textAnchor="middle" fontSize="13" fill="var(--foreground)">{a.label}</text>
        </g>
      ))}
      <circle cx="722" cy="235" r="6" fill="var(--brand)" />
    </svg>
  );
}
