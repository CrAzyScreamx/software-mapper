import { createTheme } from '@mui/material/styles';
import { color } from './lib/palette.ts';

export const mono = "'Spline Sans Mono', Consolas, monospace";
const focusRing = { outline: `2px solid ${color.ink}`, outlineOffset: '1px' };
const underline = { textDecoration: 'underline', textUnderlineOffset: '.2em' };

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: color.accent, contrastText: color.on },
    error: { main: color.trouble },
    background: { default: color.ground, paper: color.dark },
    text: { primary: color.ink, secondary: color.light, disabled: color.mute },
    divider: color.rule,
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: "'Public Sans Variable', 'Segoe UI', sans-serif",
    body1: { fontSize: '1rem', lineHeight: 1.5, letterSpacing: 0 },
    h1: { fontSize: '1.15rem', fontWeight: 650, lineHeight: 1.5, letterSpacing: 0 },
    h2: { fontSize: '1.3rem', fontWeight: 650, lineHeight: 1.5, letterSpacing: 0 },
    h3: { fontSize: '1.15rem', fontWeight: 650, lineHeight: 1.5, letterSpacing: 0 },
    button: { fontSize: '1rem', fontWeight: 400, lineHeight: 1.5, letterSpacing: 0, textTransform: 'none' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // The space at the bottom keeps a focused control above the message bar on Settings.
        html: { colorScheme: 'dark', fontSize: 'clamp(14px, .8vw, 21px)', scrollPaddingBottom: '4rem' },
        'a, button, input, select, textarea, [tabindex]': { scrollMargin: '1rem' },
        '*': { scrollbarWidth: 'thin', scrollbarColor: `${color.edge} transparent` },
        ':focus-visible': focusRing,
        '@media (prefers-reduced-motion: reduce)': {
          '*': { transition: 'none !important', animation: 'none !important' },
        },
      },
    },
    MuiButtonBase: {
      defaultProps: { disableRipple: true },
      styleOverrides: { root: { font: 'inherit', '&.Mui-focusVisible, &:focus-visible': focusRing } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          height: '2.3rem',
          minWidth: 0,
          padding: '0 1rem',
          whiteSpace: 'nowrap',
          transition: 'none',
          flex: 'none',
        },
      },
      variants: [
        {
          props: { variant: 'contained' },
          style: {
            fontWeight: 600,
            background: color.accent,
            color: color.on,
            '&:hover': { background: color.accentHover, color: color.on },
            '&.Mui-disabled': { background: color.raise, color: color.light },
          },
        },
        {
          props: { variant: 'outlined' },
          style: {
            background: color.raise,
            borderColor: color.rule,
            color: color.ink,
            '&:hover': { background: color.raise, borderColor: color.edge },
            '&.Mui-disabled': { borderColor: color.rule, color: color.light },
          },
        },
        {
          props: { variant: 'text' },
          style: {
            padding: '0 .3rem',
            '&:hover': { background: 'none', ...underline },
            '&.Mui-disabled': { color: color.light },
          },
        },
      ],
    },
    MuiLink: {
      defaultProps: { underline: 'none' },
      styleOverrides: { root: { lineHeight: '1.7rem', '&:hover': underline, '&:focus-visible': focusRing } },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: { padding: 2, border: `1px solid ${color.rule}`, borderRadius: 7, flex: 'none' },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          height: '1.9rem',
          padding: '0 .75rem',
          margin: '0 !important',
          border: 0,
          borderRadius: '5px !important',
          color: color.light,
          textTransform: 'none',
          whiteSpace: 'nowrap',
          '&:hover': { background: 'none', color: color.ink },
          '&.Mui-selected, &.Mui-selected:hover': { background: color.raise, color: color.ink },
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: {
          width: '100%',
          fontSize: '1rem',
          background: color.dark,
          border: `1px solid ${color.edge}`,
          borderRadius: 6,
          '&.Mui-error': { borderColor: color.trouble },
          '&:has(:focus-visible)': focusRing,
        },
        input: {
          boxSizing: 'border-box',
          height: 'calc(2.3rem - 2px)',
          padding: '0 .75rem',
          '&::placeholder': { color: color.light, opacity: 1 },
          '&:focus-visible': { outline: 'none' },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          padding: '.62rem .7rem',
          borderColor: color.rule,
          fontSize: '1rem',
          fontVariantNumeric: 'tabular-nums',
          letterSpacing: 0,
          lineHeight: 1.5,
        },
        head: { color: color.light, fontWeight: 400 },
      },
    },
  },
});
