export function Axes({ svgRef }: { svgRef: React.RefObject<SVGSVGElement | null> }) {
  return (
    <svg className="axes" ref={svgRef} viewBox="0 0 65 61" aria-label="三维坐标轴">
      {['X', 'Y', 'Z'].map((a, i) => (
        <g key={a} color={['#e79c97', '#c0e58e', '#86c2df'][i]}>
          <line x1="31" y1="29" stroke="currentColor" strokeWidth="1.5" />
          <text fill="currentColor" textAnchor="middle" fontSize="10">
            {a}
          </text>
        </g>
      ))}
    </svg>
  )
}
