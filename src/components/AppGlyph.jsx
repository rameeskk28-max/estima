// iOS-style app icon: a squircle with an Apple system-colour gradient and a white glyph.
// One colour per page, so a tool looks the same on Home, in the menus and in Spotlight.
const PALETTE = {
  blue: ['#5ac8fa', '#007aff'],
  indigo: ['#8e8cff', '#5856d6'],
  purple: ['#da8fff', '#af52de'],
  pink: ['#ff7a9c', '#ff2d55'],
  red: ['#ff7b72', '#ff3b30'],
  orange: ['#ffb340', '#ff8a00'],
  yellow: ['#ffd84d', '#ffb800'],
  green: ['#5fe07c', '#28b84c'],
  mint: ['#63e6d0', '#00b8a9'],
  teal: ['#6ad8f2', '#2aa7c9'],
  cyan: ['#7fd8ff', '#32ade6'],
  brown: ['#c8a27a', '#a2845e'],
  gray: ['#b4b4ba', '#8e8e93'],
  graphite: ['#7c7c82', '#48484a'],
};

const BY_KEY = {
  home: 'graphite',
  quote: 'blue',
  booster: 'teal',
  transfer: 'indigo',
  sump: 'brown',
  vessel: 'orange',
  chw: 'cyan',
  drawing: 'purple',
  'drawing-transfer': 'purple',
  'drawing-sump': 'purple',
  schedule: 'green',
  literature: 'orange',
  compliance: 'mint',
  library: 'brown',
  submittal: 'red',
  selector: 'blue',
  finder: 'indigo',
  drawings: 'purple',
  study: 'pink',
  proforma: 'green',
  orders: 'yellow',
  replies: 'pink',
  converter: 'gray',
  velocity: 'cyan',
  sizer: 'teal',
  friction: 'indigo',
  power: 'yellow',
  affinity: 'orange',
  npsh: 'blue',
  tank: 'mint',
};
const ORDER = Object.keys(PALETTE);

export function glyphColor(key = '') {
  const name = BY_KEY[key] || BY_KEY[String(key).split('/').pop()] || ORDER[[...String(key)].reduce((n, c) => n + c.charCodeAt(0), 0) % ORDER.length];
  return PALETTE[name];
}

/** item: {key, route?, icon}. size in px (64 on Home, 28–32 in lists and menus). */
export function AppGlyph({ item, size = 32, className = '' }) {
  const [a, b] = glyphColor(item.key || item.route);
  const Icon = item.icon;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center text-white ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        background: `linear-gradient(180deg, ${a}, ${b})`,
        boxShadow: 'inset 0 0.5px 0 rgb(255 255 255 / 0.35), 0 1px 2px rgb(0 0 0 / 0.18)',
      }}
      aria-hidden="true"
    >
      {Icon && <Icon size={Math.round(size * 0.56)} strokeWidth={2} />}
    </span>
  );
}
