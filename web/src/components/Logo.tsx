import { color } from '../lib/palette.ts';

export const Logo = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 20 20"
    fill="none"
    style={{ flex: 'none', width: '1.45em', height: '1.45em' }}
  >
    <path d="M5 5H15M5 5V15H15" stroke={color.edge} strokeWidth="1.5" />
    <rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill={color.accent} />
    <rect x="12" y="2" width="6" height="6" rx="1.5" fill={color.light} />
    <rect x="12" y="12" width="6" height="6" rx="1.5" fill={color.light} />
  </svg>
);
