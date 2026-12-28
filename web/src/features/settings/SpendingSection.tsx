import { zodResolver } from '@hookform/resolvers/zod';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useForm } from 'react-hook-form';
import type { Settings } from 'shared/api';
import { z } from 'zod';
import { Field } from '../../components/Field.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { amount } from '../../lib/amount.ts';
import { api } from '../../lib/api.ts';
import { money, monthName } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { Note, Section } from './Section.tsx';

const schema = z.object({ limit: amount });

type Props = { settings: Settings; onChange: (settings: Settings, note: string) => void };

export function SpendingSection({ settings, onChange }: Props) {
  const { month, spent, limit } = settings.spending;
  const { busy, error, run } = useAction();
  const { register, handleSubmit, reset, formState } = useForm({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: { limit: limit.toFixed(2) },
  });
  const save = handleSubmit((values) => {
    run(async () => {
      const next = await api.put<Settings>('/settings/limit', { limit: Number(values.limit) });
      reset({ limit: next.spending.limit.toFixed(2) });
      onChange(next, 'Limit saved.');
    });
  });
  const used = limit > 0 ? Math.min(100, (spent / limit) * 100) : 100;
  return (
    <Section id="spending" title="Spending">
      <Box sx={{ maxWidth: '34rem' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>
            {money(spent)} spent in {monthName(month)}
          </span>
          <Box component="span" sx={{ color: color.light }}>
            {money(limit)} limit
          </Box>
        </Box>
        <Box
          aria-hidden="true"
          sx={{ height: '4px', m: '.6rem 0 1.4rem', borderRadius: '2px', background: color.rule }}
        >
          <Box
            sx={{ height: '100%', borderRadius: '2px', background: color.light }}
            style={{ width: `${used}%` }}
          />
        </Box>
      </Box>
      <form onSubmit={(event) => void save(event)} noValidate>
        <Field
          id="limit"
          label="Monthly limit ($)"
          decimal
          maxWidth="16rem"
          field={register('limit')}
          error={formState.errors.limit?.message ?? error}
        >
          <Button variant="outlined" type="submit" disabled={busy}>
            Save
          </Button>
        </Field>
      </form>
      <Note>
        At the limit, builds and updates stop. Finished parts are kept, and agents can still use the map.
      </Note>
      {settings.claude.active === 'subscription' && (
        <Note>With a subscription, these amounts are estimates, not charges.</Note>
      )}
    </Section>
  );
}
