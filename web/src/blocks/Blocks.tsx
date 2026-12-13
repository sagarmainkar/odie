import { useContext, useRef, useState, type ReactNode } from "react";
import { ChartBlock } from "../components/ChartBlock";
import { Icon } from "../components/Icon";
import { Badge, Bar, Button, Callout, Divider, Heading, LinkLine, Picture, Text } from "./Atoms";
import { Calculator } from "./Calculator";
import { ChatActions } from "./ChatActions";
import { Checklist } from "./Checklist";
import { Columns, Grid, Row, Section, Tabs } from "./Containers";
import { Calendar } from "./Calendar";
import { BoardDetailsPanel } from "./Details";
import { DetailsBoard } from "./DetailsBoard";
import { useDetails } from "./useDetails";
import { DrawBlocks } from "./detailsContext";
import { ItemPeek, StripPeeks } from "./ItemPeek";
import { CalendarAdd, Person, Quote, Weather } from "./People";
import { Photos } from "./Photos";
import { UpNext } from "./UpNext";
import { Result, Suggestions, Tasks } from "./Work";
import { fenceAsText } from "./fenceText";
import { Flip } from "./Flip";
import { Form } from "./Form";
import { Heatmap } from "./Heatmap";
import { FenceValues, startingValues } from "./fenceValues";
import { List } from "./List";
import { Progress, Streak, Tiles, Timeline } from "./Rich";
import { Table } from "./Table";
import { KpiCard, Kpis } from "./Kpis";
import type { Block } from "./parse";
import type { ItemInfo } from "./parse/info";

function Actions({ items }: { items: { label: string; run: string }[] }) {
  const { send, busy } = useContext(ChatActions);
  return (
    <div className="flex flex-wrap gap-2 my-2">
      {items.map((a) => (
        <button key={a.label} type="button" disabled={busy} onClick={() => send(a.run)} className="pill pill-solid h-10 text-ui shadow-none disabled:opacity-40">
          <Icon name="spark" size={16} /> {a.label}
        </button>
      ))}
    </div>
  );
}

function Source({ text, url }: { text: string; url?: string }) {
  if (!url) return <div className="text-caption text-dim my-1.5">{text}</div>;
  return <div className="text-caption text-dim my-1.5"><a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{text}</a></div>;
}

/** A chart, and under it, when it carries details by point (point_info), a row of its x labels that have them, each
 *  with its ⓘ; they open after the row. (hermes-genui opens a point's details from the point itself; Odie's charts
 *  draw on a canvas without per-point buttons, so the labels stand in.) */
function ChartWithPoints({ block }: { block: Extract<Block, { type: "chart" }> }) {
  const points = Object.entries(block.pointInfo ?? {});
  if (!points.length) return <ChartBlock spec={block.spec} />;
  return (
    <div className="chart-with-points">
      <ChartBlock spec={block.spec} />
      <StripPeeks has>
        <div className="flex flex-wrap gap-1.5 -mt-1 mb-2" aria-label="Details by point">
          {points.map(([label, info]) => <PointChip key={label} label={label} info={info} chart={block.spec.title} />)}
        </div>
      </StripPeeks>
    </div>
  );
}

function PointChip({ label, info, chart }: { label: string; info: Block[]; chart?: string }) {
  const details = useDetails({ info, title: label, meta: chart });
  return (
    <>
      <span className="inline-flex items-center gap-0.5 rounded-full border border-line bg-surface-2 pl-2.5 pr-0.5 text-caption font-semibold cursor-pointer" onClick={details.open}>
        {label}{details.mark}
      </span>
      <ItemPeek peek={details.peek} />
    </>
  );
}

/** What a block's own details are called: its title when it has one, else its kind.
 *  a chart titled "Cost" → "Cost";  a weather block → "Weather";  an untitled table → "Table" */
function ownTitle(block: Block): string {
  if (block.type === "chart" && block.spec.title) return block.spec.title;
  const named = block as { title?: unknown };
  if (typeof named.title === "string" && named.title) return named.title;
  const kind = block.type.replace("_", " ");
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

/** A block that carries details of its own (on the block, not on an item): drawn as usual, with its ⓘ over its
 *  top-right corner and the open details right after it. */
function WithOwnDetails({ block, children }: { block: Block; children: ReactNode }) {
  const own = block as ItemInfo;
  const details = useDetails({ info: own.info, infoTitle: own.infoTitle, title: ownTitle(block) });
  if (!details.has) return children;
  return (
    <>
      <div className="relative block-with-details">
        {children}
        <div className="absolute top-1.5 right-1.5 z-[1]">{details.mark}</div>
      </div>
      {details.peek}
    </>
  );
}

// Each kind and how it is drawn. Containers draw their children with drawAll, which comes back through this map.
type Drawers = { [K in Block["type"]]: (block: Extract<Block, { type: K }>) => ReactNode };
const DRAW: Drawers = {
  chart: (b) => <ChartWithPoints block={b} />,
  kpis: (b) => <Kpis items={b.items} />,
  actions: (b) => <Actions items={b.items} />,
  source: (b) => <Source text={b.text} url={b.url} />,
  tiles: (b) => <Tiles items={b.items} />,
  progress: (b) => <Progress {...b} />,
  streak: (b) => <Streak {...b} />,
  timeline: (b) => <Timeline {...b} />,
  flip: (b) => <Flip {...b} />,
  heatmap: (b) => <Heatmap {...b} />,
  callout: (b) => <Callout {...b} />,
  table: (b) => <Table {...b} />,
  list: (b) => <List {...b} />,
  checklist: (b) => <Checklist {...b} />,
  calculator: (b) => <Calculator {...b} />,
  form: (b) => <Form {...b} />,
  heading: (b) => <Heading text={b.text} />,
  text: (b) => <Text text={b.text} />,
  badge: (b) => <Badge text={b.text} tone={b.tone} />,
  button: (b) => <Button {...b} />,
  link: (b) => <LinkLine text={b.text} url={b.url} />,
  image: (b) => <Picture url={b.url} caption={b.caption} />,
  stat: (b) => <div className="my-2"><KpiCard item={b} /></div>,
  bar: (b) => <Bar {...b} />,
  divider: () => <Divider />,
  row: (b) => <Row kinds={b.children.map((c) => c.type)}>{drawAll(b.children)}</Row>,
  section: (b) => <Section title={b.title} collapsed={b.collapsed}>{drawAll(b.children)}</Section>,
  grid: (b) => <Grid>{drawAll(b.children)}</Grid>,
  columns: (b) => <Columns>{drawAll(b.children)}</Columns>,
  tabs: (b) => <Tabs labels={b.tabs.map((t) => t.label)} panel={(i) => drawAll(b.tabs[i].children)} />,
  images: (b) => <Photos title={b.title} images={b.images} />,
  upnext: (b) => <UpNext title={b.title} items={b.items} />,
  calendar: (b) => <Calendar date={b.date} title={b.title} events={b.events} week={b.week} ask={b.ask} />,
  calendar_add: (b) => <CalendarAdd {...b} />,
  weather: (b) => <Weather {...b} />,
  person: (b) => <Person {...b} />,
  quote: (b) => <Quote {...b} />,
  suggestions: (b) => <Suggestions title={b.title} items={b.items} />,
  tasks: (b) => <Tasks title={b.title} items={b.items} />,
  result: (b) => <Result {...b} />,
};

function BlockView({ block }: { block: Block }) {
  const draw = DRAW[block.type] as (b: Block) => ReactNode;
  const own = block as ItemInfo;
  if (!own.info?.length) return draw(block);
  return <WithOwnDetails block={block}>{draw(block)}</WithOwnDetails>;
}

function drawAll(blocks: Block[]): ReactNode[] {
  return blocks.map((b, i) => <BlockView key={i} block={b} />);
}

/** A skill's visual reply: each block drawn from the shared kit, in order, on one board that holds at most one open
 *  detail (DetailsBoard.tsx); on a wide board the open details float in the board's panel, its last child. When
 *  nothing in the fence could be drawn, a small note says so, and `source` (the fence's text) can be read as plain
 *  lines instead. */
export function Blocks({ blocks, source }: { blocks: Block[]; source?: string }) {
  const board = useRef<HTMLDivElement | null>(null);
  if (!blocks.length) return <CouldNotDraw source={source} />;
  return (
    <ValuesOfFence blocks={blocks}>
      <DrawBlocks.Provider value={drawAll}>
        <DetailsBoard boardRef={board}>
          <div ref={board} className="blocks relative">
            {drawAll(blocks)}
            <BoardDetailsPanel />
          </div>
        </DetailsBoard>
      </DrawBlocks.Provider>
    </ValuesOfFence>
  );
}

/** The fence's shared values: each calculator input starts at the model's value; a slider the user moved keeps its
 *  own. Not saved: a reload starts again from the model's values. */
function ValuesOfFence({ blocks, children }: { blocks: Block[]; children: ReactNode }) {
  const [moved, setMoved] = useState<Record<string, number>>({});
  const values = startingValues(blocks);
  for (const [id, value] of Object.entries(moved)) {
    if (values.has(id)) values.set(id, value);
  }
  const set = (id: string, value: number) => setMoved((before) => ({ ...before, [id]: value }));
  return <FenceValues.Provider value={{ values, set }}>{children}</FenceValues.Provider>;
}

function CouldNotDraw({ source }: { source?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="blocks">
      <div className="my-2 rounded-control bg-well px-3.5 py-2.5 text-ui text-muted">
        <div className="flex items-center gap-2">
          <Icon name="alert" size={16} />
          <span className="flex-1">Couldn’t draw this</span>
          {source && (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="hit font-semibold text-ink-2">
              {open ? "Hide text" : "Show as text"}
            </button>
          )}
        </div>
        {open && source && <div className="mt-2 whitespace-pre-wrap text-ui leading-[20px] text-ink-2">{fenceAsText(source)}</div>}
      </div>
    </div>
  );
}
