import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputBase from '@mui/material/InputBase';
import { useState } from 'react';
import type { CodeMap, Component } from 'shared/api';
import { number, shortNames } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { Canvas, item } from './Canvas.tsx';
import { MOST_STEP } from './layout.ts';
import { line } from './line.ts';
import { linksOf } from './links.ts';
import { Node } from './Node.tsx';
import { ZoneBox } from './ZoneBox.tsx';
import { sure } from '../../lib/sure.ts';

const FIRST_FILES = 20;
const MORE_FILES = 100;
const MOST_NEIGHBORS = 8;

type Props = {
  map: Pick<CodeMap, 'systems' | 'components' | 'links' | 'files'>;
  component: Component;
  above: number;
  selectedFile: string | null;
  /** Focus the selected file, because the box that opened this component is gone. */
  takeFocus: boolean;
  onPickFile: (id: string) => void;
  onPickComponent: (id: string) => void;
};

/** Only the selected component is open. Its neighbors stay closed at the sides. */
export function FilesMap({
  map,
  component,
  above,
  selectedFile,
  takeFocus,
  onPickFile,
  onPickComponent,
}: Props) {
  const [pages, setPages] = useState(0);
  /** Null until the owner types something. */
  const [filter, setFilter] = useState<string | null>(null);
  const all = map.files.filter((file) => file.componentId === component.id);
  const allNames = shortNames(all.map((file) => file.path));
  const names = new Map(all.map((file, i) => [file.id, sure(allNames[i])]));
  const q = filter?.trim().toLowerCase() ?? '';
  const found = q ? all.filter((file) => file.path.toLowerCase().includes(q)) : all;
  const files = found.slice(0, FIRST_FILES + pages * MORE_FILES);
  const firstNew = pages > 0 ? found[FIRST_FILES + (pages - 1) * MORE_FILES]?.id : undefined;
  // A file opened from a question or a lookup can be far down the list.
  const picked = found.find((file) => file.id === selectedFile);
  if (picked && !files.includes(picked)) files.unshift(picked);
  const filterable = all.length > FIRST_FILES;
  const links = linksOf(map.links, component.id);
  const closed = (ids: string[]) =>
    ids.slice(0, MOST_NEIGHBORS).flatMap((id) => map.components.find((c) => c.id === id) ?? []);
  const sides = [
    { title: 'Used by', items: closed(links.usedBy), left: 0.012, into: true },
    { title: 'Uses', items: closed(links.uses), left: 0.788, into: false },
  ];
  const systemName = (id: string) => map.systems.find((system) => system.id === id)?.name ?? '';
  return (
    <Canvas label={`Files of ${component.name}`} above={above} selected={selectedFile}>
      {({ width, height, em }) => {
        const boxHeight = 4 * em;
        const longest = Math.max(0, ...sides.flatMap((side) => side.items.map(({ name }) => name.length)));
        const sideBox = (longest * 0.6 * em > width * 0.2 - 1.75 * em ? 5.3 : 4) * em;
        const sideLeast = sideBox + em;
        const header = 2.7 * em;
        const top = header + (filterable ? 2.9 * em : 0);
        const least = boxHeight + em;
        const step = Math.max(
          least,
          Math.min(MOST_STEP * em, (height - top - em) / Math.max(1, files.length)),
        );
        const more = files.length < found.length ? 3.4 * em : 0;
        const zone = {
          id: component.id,
          x: width * 0.28,
          y: 0,
          w: width * 0.44,
          h: top + Math.max(1, files.length) * step + 0.6 * em + more,
        };
        const sideHeight = Math.max(MOST_NEIGHBORS * sideLeast + header, Math.min(height, zone.h));
        const sideStep = (n: number) =>
          Math.max(sideLeast, Math.min(MOST_STEP * em, (Math.min(height, sideHeight) - header) / n));
        const placed = sides.map((side) => ({
          ...side,
          boxes: side.items.map((item, i) => {
            const pitch = sideStep(side.items.length);
            return {
              item,
              place: {
                x: width * side.left,
                y: header + i * pitch + (pitch - sideBox) / 2,
                w: width * 0.2,
                h: sideBox,
              },
            };
          }),
        }));
        const bottom = Math.max(
          zone.h,
          ...placed.flatMap((side) => side.boxes.map(({ place }) => place.y + place.h + em)),
        );
        const middle = { x: zone.x + 1.5 * em, w: zone.w - 3 * em };
        const neighbors = (side: (typeof placed)[number]) => [
          item(
            side.title,
            { x: width * side.left, y: 0.65 * em, w: width * 0.2, h: 1.5 * em },
            <Box sx={{ color: color.light, fontWeight: 600 }}>
              {side.title}
              {side.boxes.length === 0 && (
                <Box component="span" sx={{ display: 'block', fontWeight: 400 }}>
                  Nothing
                </Box>
              )}
            </Box>,
          ),
          ...side.boxes.map((box) =>
            item(
              `${side.title} ${box.item.id}`,
              box.place,
              <Node
                name={box.item.name}
                detail={systemName(box.item.systemId)}
                tone="near"
                onPick={() => {
                  onPickComponent(box.item.id);
                }}
              />,
            ),
          ),
        ];
        return {
          height: bottom,
          items: [
            item(
              component.id,
              { ...zone, h: Math.max(zone.h, Math.min(bottom, height)) },
              <ZoneBox name={component.name} />,
              -1,
            ),
            ...neighbors(sure(placed[0])),
            ...(filterable
              ? [
                  item(
                    'filter',
                    { ...middle, y: header, h: 2.75 * em },
                    // `nopan`, so that dragging selects text.
                    <InputBase
                      className="nopan"
                      type="search"
                      value={filter ?? ''}
                      onChange={(event) => {
                        setFilter(event.target.value);
                        setPages(0);
                      }}
                      placeholder="Filter by path"
                      slotProps={{ input: { 'aria-label': 'Filter files by path' } }}
                    />,
                  ),
                ]
              : []),
            ...(found.length === 0 && q
              ? [
                  item(
                    'none',
                    { ...middle, y: top + em, h: 1.5 * em },
                    <Box role="status" sx={{ color: color.light }}>
                      No path contains that.
                    </Box>,
                  ),
                ]
              : []),
            ...files.map((file, i) =>
              item(
                file.id,
                { ...middle, y: top + i * step + (step - boxHeight) / 2, h: boxHeight },
                <Node
                  name={sure(names.get(file.id))}
                  title={file.path}
                  detail={`${number(file.lines)} lines`}
                  tone="plain"
                  selected={file.id === selectedFile}
                  // Also the first of the files that take the place of "Show more". Never while a filter is typed.
                  autoFocus={
                    (takeFocus && filter === null && file.id === selectedFile) || file.id === firstNew
                  }
                  onPick={() => {
                    onPickFile(file.id);
                  }}
                />,
              ),
            ),
            ...(more > 0
              ? [
                  item(
                    'more',
                    { ...middle, y: top + files.length * step, h: 2.75 * em },
                    <Button
                      variant="outlined"
                      onClick={() => {
                        setPages(pages + 1);
                      }}
                    >
                      Show more of {number(found.length)}
                    </Button>,
                  ),
                ]
              : []),
            ...neighbors(sure(placed[1])),
          ],
          // Lines end at the component, because facts about single files aren't part of the map.
          lines: placed.flatMap(({ title, into, boxes }) =>
            boxes.map(({ item: { id }, place }) => {
              const y = place.y + place.h / 2;
              const other = `${title} ${id}`;
              return into
                ? line(
                    other,
                    component.id,
                    [
                      [place.x + place.w, y],
                      [zone.x, y],
                    ],
                    'lit',
                  )
                : line(
                    component.id,
                    other,
                    [
                      [zone.x + zone.w, y],
                      [place.x, y],
                    ],
                    'lit',
                  );
            }),
          ),
        };
      }}
    </Canvas>
  );
}
