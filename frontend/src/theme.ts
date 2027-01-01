import { createTheme } from '@mui/material/styles';
import { color } from './lib/palette.ts';

export const mono = "'Atkinson Hyperlegible Mono Variable', Consolas, monospace";
const focusRing = { outline: `2px solid ${color.ink}`, outlineOffset: '2px' };
const underline = { textDecoration: 'underline', textUnderlineOffset: '.2em' };

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: color.accent, contrastText: color.on },
    error: { main: color.trouble },
    background: { default: color.ground, paper: color.dark },
    text: { primary: color.ink, secondary: color.light, disabled: color.light },
    divider: color.rule,
  },
  shape: { borderRadius: 3 },
  typography: {
    fontFamily: "'Atkinson Hyperlegible Next Variable', 'Segoe UI', sans-serif",
    body1: { fontSize: '1rem', lineHeight: 1.5, letterSpacing: 0 },
    h1: { fontSize: '1.875rem', fontWeight: 700, lineHeight: 1.2, letterSpacing: 0 },
    h2: { fontSize: '1.25rem', fontWeight: 650, lineHeight: 1.3, letterSpacing: 0 },
    h3: { fontSize: '1rem', fontWeight: 650, lineHeight: 1.5, letterSpacing: 0 },
    button: { fontSize: '1rem', fontWeight: 600, lineHeight: 1.5, letterSpacing: 0, textTransform: 'none' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // The space at the bottom keeps a focused control above the message bar on Settings.
        html: {
          colorScheme: 'dark',
          fontSize: '15px',
          scrollPaddingBottom: '4rem',
        },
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
          height: '2.75rem',
          minWidth: 0,
          padding: '0 1.125rem',
          whiteSpace: 'nowrap',
          transition: 'none',
          flex: 'none',
        },
      },
      variants: [
        {
          props: { variant: 'contained' },
          style: {
            background: color.accent,
            color: color.on,
            '&:hover': { background: color.accentHover, color: color.on },
            '&.Mui-disabled': { background: color.raise, color: color.light },
          },
        },
        {
          props: { variant: 'outlined' },
          style: {
            borderColor: color.edge,
            color: color.ink,
            '&:hover': { background: color.rule, borderColor: color.light },
            '&.Mui-disabled': { background: color.raise, borderColor: 'transparent', color: color.light },
          },
        },
        {
          props: { variant: 'text' },
          style: {
            padding: '0 .5rem',
            '&:hover': { background: 'none', ...underline },
            '&.Mui-disabled': { color: color.light },
          },
        },
      ],
    },
    MuiLink: {
      defaultProps: { underline: 'none' },
      styleOverrides: {
        root: { textUnderlineOffset: '.2em', '&:hover': underline, '&:focus-visible': focusRing },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: { gap: '.5rem', flex: 'none' },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          height: '2.25rem',
          padding: '0 .875rem',
          margin: '0 !important',
          border: `1px solid ${color.edge} !important`,
          borderRadius: '3px !important',
          color: color.light,
          textTransform: 'none',
          whiteSpace: 'nowrap',
          '&:hover': { background: 'none', borderColor: `${color.light} !important`, color: color.ink },
          '&.Mui-selected, &.Mui-selected:hover': {
            background: color.main,
            borderColor: `${color.main} !important`,
            color: color.ink,
            fontWeight: 600,
          },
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
          borderRadius: 3,
          '&:hover': { borderColor: color.light },
          '&.Mui-error': { borderColor: color.trouble },
          '&:has(:focus-visible)': focusRing,
        },
        input: {
          boxSizing: 'border-box',
          height: 'calc(2.75rem - 2px)',
          padding: '0 .875rem',
          '&::placeholder': { color: color.light, opacity: 1 },
          '&:focus-visible': { outline: 'none' },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          padding: '.625rem 0',
          borderColor: color.rule,
          fontSize: '1rem',
          fontVariantNumeric: 'tabular-nums',
          letterSpacing: 0,
          lineHeight: 1.5,
        },
        head: { borderColor: color.edge, color: color.light, fontWeight: 400 },
      },
    },
  },
});
