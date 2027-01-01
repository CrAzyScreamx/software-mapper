const shapes = {
  plus: 'M8 3V13M3 8H13',
  minus: 'M3 8H13',
  whole: 'M3 6V3H6M10 3H13V6M13 10V13H10M6 13H3V10',
  right: 'M6 3.5 10.5 8 6 12.5',
  left: 'M10 3.5 5.5 8 10 12.5',
  down: 'M3.5 6 8 10.5 12.5 6',
  close: 'M4 4 12 12M12 4 4 12',
};

type Props = { shape: keyof typeof shapes };

export const Icon = ({ shape }: Props) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    style={{ flex: 'none', width: '1rem', height: '1rem' }}
  >
    <path d={shapes[shape]} />
  </svg>
);
