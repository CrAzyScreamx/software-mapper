import Box from '@mui/material/Box';
import InputBase from '@mui/material/InputBase';
import type { ReactNode } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { color } from '../lib/palette.ts';
import { Problem } from './Problem.tsx';

type Props = {
  id: string;
  label: string;
  field: UseFormRegisterReturn;
  error?: string | undefined;
  hint?: string;
  placeholder?: string;
  type?: string;
  decimal?: boolean;
  maxWidth?: string;
  /** The button beside the box. */
  children?: ReactNode;
};

export function Field({
  id,
  label,
  field,
  error,
  hint,
  placeholder,
  type = 'text',
  decimal,
  maxWidth = 'none',
  children,
}: Props) {
  const { ref, ...input } = field;
  return (
    <Box sx={{ mb: '1.25rem' }}>
      <Box component="label" htmlFor={id} sx={{ display: 'block', mb: '.375rem', fontWeight: 600 }}>
        {label}
      </Box>
      <Box sx={{ display: 'flex', gap: '.75rem', maxWidth }}>
        <InputBase
          id={id}
          type={type}
          autoComplete="off"
          error={!!error}
          {...(placeholder && { placeholder })}
          inputRef={ref}
          {...input}
          slotProps={{
            input: {
              ...(decimal && { inputMode: 'decimal' }),
              spellCheck: false,
              'aria-describedby': error || hint ? `${id}-note` : undefined,
            },
          }}
        />
        {children}
      </Box>
      {error ? (
        <Problem id={`${id}-note`}>{error}</Problem>
      ) : (
        hint && (
          <Box id={`${id}-note`} sx={{ mt: '.4rem', color: color.light }}>
            {hint}
          </Box>
        )
      )}
    </Box>
  );
}
