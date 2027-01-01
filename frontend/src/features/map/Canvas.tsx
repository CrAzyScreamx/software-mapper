import Box from '@mui/material/Box';
import {
  Background,
  BaseEdge,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node as FlowNode,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { useEffect, type FocusEvent, type ReactNode } from 'react';
import { useSize, type Size } from '../../hooks/useSize.ts';
import { color } from '../../lib/palette.ts';
import { Controls } from './Controls.tsx';
import { moveFocus } from './moveFocus.ts';
import { moveInto, type Frame, type Place } from './view.ts';

type Item = FlowNode<{ content: ReactNode }, 'item'>;
type Line = Edge<{ path: string }, 'line'>;
export type Drawing = { height: number; items: Item[]; lines: Line[] };

const NONE = { visibility: 'hidden' } as const;
/** React Flow draws a line only between two of these. Ours start and end where the route says. */
const ends = (['source', 'target'] as const).map((type) => ({ type, position: Position.Left, x: 0, y: 0 }));

const ItemNode = ({ data }: NodeProps<Item>) => (
  <>
    <Handle type="source" position={Position.Left} isConnectable={false} style={NONE} />
    <Handle type="target" position={Position.Left} isConnectable={false} style={NONE} />
    {data.content}
  </>
);
const RouteLine = ({ data, style = {}, markerEnd }: EdgeProps<Line>) => (
  <BaseEdge
    path={data?.path ?? ''}
    style={style}
    interactionWidth={0}
    {...(markerEnd !== undefined && { markerEnd })}
  />
);
const nodeTypes = { item: ItemNode };
const edgeTypes = { line: RouteLine };

/** Something at a place on the map. A `layer` below 0 is behind the lines. */
export const item = (id: string, { x, y, w, h }: Place, content: ReactNode, layer = 0): Item => ({
  id,
  type: 'item',
  position: { x, y },
  width: w,
  height: h,
  zIndex: layer,
  handles: ends,
  data: { content },
});

type Props = {
  label: string;
  /** Free space for what lies on top of the map, in the page's text size. */
  above: number;
  /** The item to keep in sight. */
  selected?: string | null;
  children: (size: Size) => Drawing;
};

const SIDE = 0.75;
/** On a wide screen the map stays this wide, in the middle, instead of stretching its boxes. */
const WIDEST = 84;
const BELOW = 5.25;

/** A map that can be moved and zoomed. The layout and the routes of the lines are ours. */
export function Canvas({ children, ...props }: Props) {
  const [ref, size] = useSize();
  return (
    <Box ref={ref} sx={{ position: 'relative', height: '100%' }}>
      {size && size.width > 0 && (
        <ReactFlowProvider>
          <Flow {...props} size={size} draw={children} />
        </ReactFlowProvider>
      )}
    </Box>
  );
}

type FlowProps = Omit<Props, 'children'> & { size: Size; draw: Props['children'] };

function Flow({ label, above, selected = null, size, draw }: FlowProps) {
  const { em, width, height } = size;
  const side = Math.max(SIDE * em, (width - WIDEST * em) / 2);
  const [top, bottom] = [above * em, BELOW * em];
  const inner = { width: width - 2 * side, height: height - top - bottom, em };
  const { items, lines, height: drawn } = draw(inner);
  const whole = { width, height: Math.max(height, top + drawn + bottom) };
  const frame: Frame = { width, height, side, top, bottom, whole };
  // All of the map, clear of what lies on top of it.
  const zoom = Math.min(1, inner.height / drawn);
  const all = {
    x: width / 2 - (width / 2 - side) * zoom,
    y: height / 2 - (whole.height / 2 - top) * zoom,
    zoom,
  };
  const flow = useReactFlow();

  const show = (id: string) => {
    const found = items.find((one) => one.id === id);
    if (!found) return;
    const { position, width: w = 0, height: h = 0 } = found;
    const now = flow.getViewport();
    const next = moveInto(now, { ...position, w, h }, frame);
    if (next !== now) void flow.setViewport(next, { duration: 250 });
  };
  useEffect(() => {
    if (selected) show(selected);
    // Only when the selection moves, not on each redraw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  const onFocus = ({ target }: FocusEvent<HTMLElement>) => {
    const id = target.closest('.react-flow__node')?.getAttribute('data-id');
    if (id && target.matches(':focus-visible')) show(id);
  };
  return (
    <>
      <Box
        role="group"
        aria-label={label}
        onKeyDown={moveFocus}
        onFocus={onFocus}
        sx={{
          height: '100%',
          '& .react-flow__node > *': { pointerEvents: 'auto' },
          // React Flow asks to keep its name on the map unless one subscribes.
          '& .react-flow__attribution': { p: '.125rem .5rem', background: color.ground },
          '& .react-flow__attribution a': { color: color.light, textDecoration: 'none' },
        }}
      >
        <ReactFlow
          nodes={items}
          edges={lines}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultViewport={{ x: side, y: top, zoom: 1 }}
          minZoom={zoom}
          translateExtent={[
            [-side, -top],
            [whole.width - side, whole.height - top],
          ]}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          disableKeyboardA11y
          panActivationKeyCode={null}
          selectionKeyCode={null}
          deleteKeyCode={null}
          panOnScroll
          zoomOnDoubleClick={false}
        >
          <Background bgColor={color.ground} color={color.rule} gap={20} size={2} />
        </ReactFlow>
      </Box>
      <Controls whole={all} />
    </>
  );
}
