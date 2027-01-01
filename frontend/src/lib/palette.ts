/** Every color comes from one main color. The formula is in plan.md, under Design. */
function palette(main: string) {
  const n = parseInt(main.slice(1), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const value = Math.max(r, g, b);
  const spread = value - Math.min(r, g, b);
  const saturation = value ? spread / value : 0;
  const sector =
    value === r ? ((g - b) / spread + 6) % 6 : value === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  const hue = spread ? 60 * sector : 0;
  const hsb = (h: number, s: number, v: number) => {
    const turn = ((h % 360) + 360) % 360;
    const channel = (k: number) => {
      const q = (k + turn / 60) % 6;
      const level = v * (1 - s * Math.max(0, Math.min(q, 4 - q, 1)));
      return Math.round(255 * level)
        .toString(16)
        .padStart(2, '0');
    };
    return `#${channel(5)}${channel(3)}${channel(1)}`;
  };
  const accent = hsb(hue - 137.5, saturation, 0.95);
  return {
    main,
    accent,
    accentHover: `color-mix(in srgb, ${accent} 82%, white)`,
    light: hsb(hue, saturation * 0.382, 0.81),
    dark: hsb(hue, saturation, value * 0.382),
    trouble: hsb(hue + 137.5, saturation * 0.75, 0.95),
    ground: hsb(hue, saturation, value * 0.382 * 0.382),
    raise: hsb(hue, saturation, value * 0.5),
    rule: hsb(hue, saturation, value * 0.618),
    edge: hsb(hue, saturation * 0.618, 0.62),
    ink: hsb(hue, 0.04, 0.96),
    on: hsb(hue, saturation, value * 0.382 * 0.382),
  };
}

export const color = palette('#3b6ea8');
