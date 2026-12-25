export function Crest({ away }: { away: boolean }) {
  return (
    <svg aria-hidden="true" className="crest" viewBox="0 0 56 56">
      <path
        fill={away ? "#472b83" : "#133f62"}
        stroke={away ? "#ab95ff" : "#55ceff"}
        strokeWidth="2"
        d="M28 3 50 11 48 30Q46 42 28 53 10 42 8 30L6 11Z"
      />
      {away ? (
        <g transform="rotate(-40 27 27)">
          <path fill="#bfa4ff" d="M3 26 38 15 21 24 48 26 20 37 27 32Z" />
          <circle cx="20" cy="29" r="10" fill="white" />
          <path d="M12 30Q20 36 28 25Q26 37 16 36Z" fill="#8251ee" />
        </g>
      ) : (
        <>
          <path
            fill="#5ed2ff"
            d="M1 13 28 19 39 13 36 34 23 45 25 36 8 28 21 29 4 20 21 23Z"
          />
          <path
            fill="white"
            d="M8 12 32 14 41 18 40 21 49 25 45 31 43 27 36 28 28 39 31 29 18 24 29 23Z"
          />
          <path fill="#062746" d="m28 18 10 2-4 3Z" />
        </>
      )}
    </svg>
  );
}
export function Stadium() {
  return (
    <svg
      className="stadium"
      aria-hidden="true"
      viewBox="0 0 650 280"
      preserveAspectRatio="xMaxYMax slice"
    >
      <defs>
        <radialGradient id="sky" cx="75%" cy="75%" r="70%">
          <stop stopColor="#23726c" />
          <stop offset="1" stopColor="#101f30" />
        </radialGradient>
        <radialGradient id="beam">
          <stop stopColor="#edffff" stopOpacity=".74" />
          <stop offset="1" stopColor="#6be0ed" stopOpacity="0" />
        </radialGradient>
        <pattern id="lamp" width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="2.4" fill="white" />
        </pattern>
        <pattern id="crowd" width="45" height="9" patternUnits="userSpaceOnUse">
          <path
            stroke="#4e818a"
            strokeWidth="2"
            strokeDasharray="2 4 1 2 3 3"
            d="M0 3H45"
          />
          <path stroke="#bccfd4" strokeDasharray="1 7 2 11" d="M0 6H45" />
        </pattern>
      </defs>
      <rect width="650" height="280" fill="url(#sky)" />
      {Array.from({ length: 62 }, (_, j) => (
        <rect
          key={j}
          x={j * 11}
          y={132 + Math.sin(j * 31) * 15}
          width="10"
          height="65"
          fill="#122e3c"
        />
      ))}
      {[
        [303, 110, 0.55],
        [450, 94, 0.68],
        [585, 53, 1],
      ].map(([x, y, s], i) => (
        <g
          key={i}
          transform={"translate(" + x + " " + y + ") scale(" + s + ")"}
        >
          <path d="M-5 0 -10 180H10L5 0Z" fill="#0c2736" stroke="#60888e" />
          <path
            d="m-5 25 11 13-12 14 13 16-14 18 15 17-16 18"
            stroke="#54818a"
            fill="none"
          />
          <circle r="91" fill="url(#beam)" />
          <g transform="rotate(9)">
            <rect x="-36" y="-18" width="72" height="36" fill="url(#lamp)" />
          </g>
        </g>
      ))}
      <path d="M0 129Q360 220 650 107V280H0" fill="#0b2432" />
      <path d="M0 139Q387 230 650 118V250H0" fill="url(#crowd)" />
      {[0, 27, 54].map((y) => (
        <path
          key={y}
          transform={"translate(0 " + y + ")"}
          d="M0 130Q390 226 650 110"
          stroke={y ? "#153441" : "#568b91"}
          strokeWidth={y ? 9 : 4}
          fill="none"
        />
      ))}
      <path
        d="M0 186Q390 282 650 166"
        stroke="#8fdad4"
        strokeWidth="2"
        fill="none"
      />
      <ellipse
        cx="374"
        cy="284"
        rx="357"
        ry="61"
        fill="#176453"
        stroke="#143f42"
        strokeWidth="9"
      />
      <ellipse
        cx="374"
        cy="284"
        rx="300"
        ry="52"
        fill="none"
        stroke="#71ac83"
        strokeWidth="1.5"
      />
      <path d="m392 251 48 0 26 29h-91Z" fill="#909866" />
      <path d="M394 256h46" stroke="white" />
    </svg>
  );
}
