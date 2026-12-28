import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import type { CodeMap, Component } from 'shared/api';
import { number, shortNames } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { Canvas } from './Canvas.tsx';
import { linksOf } from './links.ts';
import { Node } from './Node.tsx';
import { ZoneBox } from './ZoneBox.tsx';
import { sure } from '../../lib/sure.ts';

const FIRST_FILES = 40;
const MOST_NEIGHBORS = 8;

type Props = {
  map: Pick<CodeMap, 'systems' | 'components' | 'links' | 'files'>;
  component: Component;
  selectedFile: string | null;
  /** Focus the selected file, because the box that opened this component is gone. */
  takeFocus: boolean;
  onPickFile: (id: string) => void;
  onPickComponent: (id: string) => void;
};

/** Only the selected component is open. Its neighbors stay closed at the sides. */
export function FilesMap({ map, component, selectedFile, takeFocus, onPickFile, onPickComponent }: Props) {
  const [showAll, setShowAll] = useState(false);
  const all = map.files.filter((file) => file.componentId === component.id);
  const names = shortNames(all.map((file) => file.path));
  const picked = all.findIndex((file) => file.id === selectedFile);
  const files = showAll || picked >= FIRST_FILES ? all : all.slice(0, FIRST_FILES);
  const links = linksOf(map.links, component.id);
  const closed = (ids: string[]) =>
    ids.slice(0, MOST_NEIGHBORS).flatMap((id) => map.components.find((c) => c.id === id) ?? []);
  const sides = [
    { title: 'Used by', items: closed(links.usedBy), left: 0.02, dashed: true },
    { title: 'Uses', items: closed(links.uses), left: 0.79, dashed: false },
  ];
  const systemName = (id: string) => map.systems.find((system) => system.id === id)?.name ?? '';
  return (
    <Canvas label={`Files of ${component.name}`}>
      {({ width, height, em }) => {
        const boxHeight = 4 * em;
        const header = 2.7 * em;
        const least = boxHeight + em;
        const step = Math.max(least, Math.min(19 * em, (height - header - em) / Math.max(1, files.length)));
        const more = files.length < all.length ? 3.4 * em : 0;
        const zone = {
          id: component.id,
          x: width * 0.35,
          y: 0,
          w: width * 0.3,
          h: header + Math.max(1, files.length) * step + 0.6 * em + more,
        };
        const sideHeight = Math.max(MOST_NEIGHBORS * least + header, Math.min(height, zone.h));
        const sideStep = (n: number) =>
          Math.max(least, Math.min(19 * em, (Math.min(height, sideHeight) - header) / n));
        const placed = sides.map((side) => ({
          ...side,
          boxes: side.items.map((item, i) => {
            const pitch = sideStep(side.items.length);
            return {
              item,
              place: {
                x: width * side.left,
                y: header + i * pitch + (pitch - boxHeight) / 2,
                w: width * 0.19,
                h: boxHeight,
              },
            };
          }),
        }));
        const bottom = Math.max(
          zone.h,
          ...placed.flatMap((side) => side.boxes.map(({ place }) => place.y + place.h + em)),
        );
        return {
          height: bottom,
          content: (
            <>
              {/* Lines end at the component, because facts about single files aren't part of the map. */}
              <ZoneBox
                zone={{ ...zone, h: Math.max(zone.h, Math.min(bottom, height)) }}
                name={component.name}
              />
              <svg aria-hidden="true" width="100%" height={bottom} style={{ position: 'absolute', inset: 0 }}>
                {placed.flatMap((side) =>
                  side.boxes.map(({ item, place }) => {
                    const y = place.y + place.h / 2;
                    const [from, to] = side.dashed ? [place.x + place.w, zone.x] : [zone.x + zone.w, place.x];
                    return (
                      <path
                        key={side.title + item.id}
                        d={`M${from} ${y}H${to}`}
                        stroke={color.accent}
                        strokeWidth="2"
                        strokeDasharray={side.dashed ? '4 4' : undefined}
                      />
                    );
                  }),
                )}
              </svg>
              {placed.map(
                (side) =>
                  side.boxes.length > 0 && (
                    <Box
                      key={side.title}
                      sx={{ position: 'absolute', top: '.65rem', color: color.light, fontWeight: 600 }}
                      style={{ left: width * side.left }}
                    >
                      {side.title}
                    </Box>
                  ),
              )}
              {sure(placed[0]).boxes.map(({ item, place }) => (
                <Node
                  key={item.id}
                  name={item.name}
                  detail={systemName(item.systemId)}
                  tone="near"
                  place={place}
                  onPick={() => {
                    onPickComponent(item.id);
                  }}
                />
              ))}
              {files.map((file, i) => (
                <Node
                  key={file.id}
                  name={sure(names[i])}
                  title={file.path}
                  detail={`${number(file.lines)} lines`}
                  tone="plain"
                  selected={file.id === selectedFile}
                  // Also the first of the files that take the place of "Show all".
                  autoFocus={(takeFocus && file.id === selectedFile) || (showAll && i === FIRST_FILES)}
                  place={{
                    x: width * 0.38,
                    y: header + i * step + (step - boxHeight) / 2,
                    w: width * 0.24,
                    h: boxHeight,
                  }}
                  onPick={() => {
                    onPickFile(file.id);
                  }}
                />
              ))}
              {more > 0 && (
                <Button
                  variant="outlined"
                  onClick={() => {
                    setShowAll(true);
                  }}
                  sx={{ position: 'absolute' }}
                  style={{ left: width * 0.38, top: header + files.length * step }}
                >
                  Show all {number(all.length)}
                </Button>
              )}
              {sure(placed[1]).boxes.map(({ item, place }) => (
                <Node
                  key={item.id}
                  name={item.name}
                  detail={systemName(item.systemId)}
                  tone="near"
                  place={place}
                  onPick={() => {
                    onPickComponent(item.id);
                  }}
                />
              ))}
            </>
          ),
        };
      }}
    </Canvas>
  );
}
