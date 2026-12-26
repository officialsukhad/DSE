/** Drawn for this site: a harbour at the foot of the hills, with a star above it. Decorative. */
export function HeroDrawing({ className }: { className?: string | undefined }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 520 260" preserveAspectRatio="xMaxYMax meet" className={className}>
      <circle cx="392" cy="78" r="46" fill="var(--color-blush)" />
      <path d="M0 214 78 132l44 40 70-92 78 96 58-52 74 70 60-44 58 52v12z" fill="var(--color-sand)" />
      <g fill="var(--color-page)" stroke="var(--color-chocolate)" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M96 214v-66h34v66M130 214v-96l20-14v110M150 214v-54h30v54M196 214V96h28v118M224 214v-78h32v78" />
        <path d="M270 214V74l16-22 16 22v140M302 214v-62h34v62M350 214V118l26-12v108M376 214v-50h36v50M426 214v-84h26v84" />
      </g>
      <g fill="none" stroke="var(--color-chocolate)" strokeWidth="1.6" strokeLinecap="round">
        <path d="M104 160h18M104 172h18M104 184h18M104 196h18M136 128h8M136 144h8M136 160h8M136 176h8M136 192h8M158 172h14M158 186h14M158 200h14" />
        <path d="M204 110v94M212 110v94M232 150h16M232 164h16M232 178h16M232 192h16M278 88h16M278 108h16M278 128h16M278 148h16M278 168h16M278 188h16" />
        <path d="M310 166h18M310 180h18M310 194h18M357 128v78M368 124v82M384 178h20M384 192h20M433 142h12M433 158h12M433 174h12M433 190h12" />
        <path d="M40 214h452M24 230h70M126 238h58M330 236h84M440 228h52M212 248h96" />
      </g>
      <g stroke="var(--color-chocolate)" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M206 218h116l-14 20h-86z" fill="var(--color-primary)" />
        <path d="M226 218v-14h64v14" fill="var(--color-page)" />
        <path d="M250 204v-16h10v16" fill="var(--color-rose)" />
      </g>
      <path d="m392 52 6 19 20 1-16 12 6 19-16-12-16 12 6-19-16-12 20-1z" fill="var(--color-primary)" />
    </svg>
  );
}
