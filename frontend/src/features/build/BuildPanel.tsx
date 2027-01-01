import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import type { Build, Repository } from 'shared/api';
import { Fact } from '../../components/Connections.tsx';
import { Meter } from '../../components/Meter.tsx';
import { StatusIcon } from '../../components/StatusIcon.tsx';
import { count, money } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { buildText, isRunning, leftOut, lostText, partsText, stepsOf, type Step } from './buildText.ts';

const Amount = ({ label, children }: { label: string; children: ReactNode }) => (
  <Fact label={label} width="7rem">
    <Box component="span" sx={{ display: 'block', textAlign: 'right' }}>
      {children}
    </Box>
  </Fact>
);

const StepRow = ({ step: { name, at, detail }, running }: { step: Step; running: boolean }) => (
  <Box
    component="li"
    {...(at === 'now' && { 'aria-current': 'step' })}
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: '.75rem',
      height: '2.5rem',
      color: at === 'now' ? color.ink : color.light,
    }}
  >
    <Box component="span" sx={{ display: 'flex', ...(at === 'now' && running && { color: color.accent }) }}>
      <StatusIcon
        status={at === 'done' ? 'ready' : at === 'later' ? 'waiting' : running ? 'building' : 'stopped'}
      />
    </Box>
    <Box component="span" sx={{ fontWeight: at === 'now' ? 600 : 400 }}>
      {name}
    </Box>
    <Box component="span" sx={{ ml: 'auto', color: color.light }}>
      {detail}
    </Box>
  </Box>
);

type Props = {
  build: Build;
  /** An update that ended before its turn. The build is then the one before it. */
  lost: Repository | null;
  problem: ReactNode;
  action: ReactNode;
};

export function BuildPanel({ build, lost, problem, action }: Props) {
  const { title, note } = lost ? lostText(lost.status) : buildText(build);
  const { state, percent, spent, limit, minutesLeft, weeklyUse } = build;
  // Before an update has its turn, the amounts are still those of the build before it.
  const counted = !lost && (state !== 'queued' || percent > 0);
  return (
    <Box
      component="aside"
      aria-label="Build"
      sx={{ overflow: 'auto', p: '1.75rem 1.5rem', borderLeft: `1px solid ${color.rule}` }}
    >
      <Typography variant="h2" sx={{ overflowWrap: 'anywhere' }}>
        {title}
      </Typography>
      {counted && (
        <>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', m: '.75rem 0 .5rem' }}>
            <span>{build.map.components.length > 0 && `${partsText(build)} parts`}</span>
            <Box component="span" sx={{ color: color.light }}>
              {Math.floor(percent)}%
            </Box>
          </Box>
          <Meter label="Build progress" percent={percent} />
        </>
      )}
      <Typography sx={{ m: '.875rem 0 1.5rem', color: color.light }}>{note}</Typography>
      {problem}
      {action}
      {counted && (
        <>
          <Box sx={{ mt: '1.75rem', borderTop: `1px solid ${color.rule}` }}>
            <Amount label="Spent">
              {money(spent)} of {money(limit)}
            </Amount>
            {isRunning(build) && minutesLeft !== null && (
              <Amount label="Time left">About {count(Math.max(1, Math.ceil(minutesLeft)), 'minute')}</Amount>
            )}
            {isRunning(build) && weeklyUse !== null && (
              <Amount label="Weekly use">{Math.round(weeklyUse * 100)}% of your Claude week</Amount>
            )}
          </Box>
          <Box component="ol" sx={{ listStyle: 'none', m: '1.25rem 0 0', p: 0 }}>
            {stepsOf(build).map((step) => (
              <StepRow key={step.name} step={step} running={isRunning(build)} />
            ))}
          </Box>
          {leftOut(build).map((text) => (
            <Typography key={text} sx={{ mt: '1rem', color: color.light }}>
              {text}
            </Typography>
          ))}
        </>
      )}
    </Box>
  );
}
