"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ResponsiveContainer, Sankey, type SankeyLinkProps, type SankeyNodeProps, Tooltip } from "recharts";
import type { FlowData, FlowNode } from "@/lib/data/membership";
import { LegendItem, SERIES, Segmented, TooltipBox } from "./chart-bits";

type Range = "year" | "all";
type Side = "source" | "center" | "destination";
interface NodeDatum {
  name: string;
  side: Side;
  count: number;
  id: number | null;
}

const sideColor = (s: Side) =>
  s === "source" ? SERIES.in : s === "destination" ? SERIES.out : "var(--muted-foreground)";

function buildData(f: FlowData, centerName: string) {
  const nodes: NodeDatum[] = [
    ...f.sources.map((n) => ({ name: n.name, side: "source" as const, count: n.count, id: n.id })),
    { name: centerName, side: "center", count: Math.max(f.joined, f.left), id: null },
    ...f.destinations.map((n) => ({ name: n.name, side: "destination" as const, count: n.count, id: n.id })),
  ];
  const center = f.sources.length;
  const links = [
    ...f.sources.map((n, i) => ({ source: i, target: center, value: n.count })),
    ...f.destinations.map((n, i) => ({ source: center, target: center + 1 + i, value: n.count })),
  ];
  return { nodes, links };
}

function NodeShape(props: SankeyNodeProps) {
  const { x, y, width, height, payload } = props;
  const d = payload as unknown as NodeDatum & { value: number };
  const left = d.side === "source";
  const center = d.side === "center";
  return (
    <g>
      <rect x={x} y={y} width={width} height={Math.max(height, 1)} rx={2} fill={sideColor(d.side)} />
      {!center && (
        <text
          x={left ? x - 8 : x + width + 8}
          y={y + height / 2}
          textAnchor={left ? "end" : "start"}
          dominantBaseline="middle"
          fontSize={12}
          fill="var(--foreground)"
        >
          {d.name.length > 26 ? `${d.name.slice(0, 25)}…` : d.name}
          <tspan fill="var(--muted-foreground)" fontFamily="var(--font-geist-mono)">
            {"  "}
            {d.value}
          </tspan>
        </text>
      )}
    </g>
  );
}

function LinkShape(props: SankeyLinkProps) {
  const { sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, payload } = props;
  const toCenter = (payload.target as unknown as NodeDatum).side === "center";
  return (
    <path
      d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke={toCenter ? SERIES.in : SERIES.out}
      strokeOpacity={0.28}
      strokeWidth={Math.max(linkWidth, 1)}
    />
  );
}

function NodeList({ title, nodes, color }: { title: string; nodes: FlowNode[]; color: string }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      <ul className="space-y-1 text-sm">
        {nodes.map((n) => (
          <li key={n.key} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-sm" style={{ background: color }} />
              {n.id ? (
                <Link href={`/corporation/${n.id}`} className="truncate hover:text-primary">
                  {n.name}
                </Link>
              ) : (
                <span className="truncate text-muted-foreground">{n.name}</span>
              )}
            </span>
            <span className="text-xs tabular-nums">{n.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Where do members come from and where do they go" for one corporation. The all-time flows are
 * fetched only when picked: for a big corporation they walk every stint it ever had.
 */
export function FlowSankey({
  year,
  corpId,
  centerName,
}: {
  year: FlowData;
  corpId: number;
  centerName: string;
}) {
  const [range, setRange] = useState<Range>("year");
  const [all, setAll] = useState<FlowData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (range !== "all" || all) return;
    let live = true;
    setError(null);
    fetch(`/api/v2/corporation/${corpId}/flows`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as FlowData;
        if (live) setAll(data);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [range, all, corpId]);

  const pending = range === "all" && !all;
  const f = range === "year" || !all ? year : all;
  const data = buildData(f, centerName);
  const empty = f.sources.length === 0 && f.destinations.length === 0;
  const height = Math.max(260, Math.min(520, Math.max(f.sources.length, f.destinations.length) * 44));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <Segmented<Range>
          value={range}
          onChange={setRange}
          options={[
            { value: "year", label: "12 months" },
            { value: "all", label: "All time" },
          ]}
        />
        {!pending && (
          <>
            <LegendItem color={SERIES.in} label={`Came from (${f.joined} joins)`} />
            <LegendItem color={SERIES.out} label={`Went to (${f.left} departures)`} />
          </>
        )}
      </div>
      {pending ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          {error ? (
            <span className="text-red-700 dark:text-red-400">Failed to load: {error}</span>
          ) : (
            <>
              <LoaderCircleIcon className="size-4 animate-spin text-primary" />
              Reading every join and departure…
            </>
          )}
        </p>
      ) : empty ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No movements in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[640px]" style={{ height }}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
              <Sankey
                data={data}
                node={NodeShape}
                link={LinkShape}
                nodeWidth={10}
                nodePadding={14}
                margin={{ top: 8, bottom: 8, left: 200, right: 200 }}
                iterations={0}
              >
                <Tooltip
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload?.payload as
                      | { source?: NodeDatum; target?: NodeDatum; value?: number; name?: string }
                      | undefined;
                    if (!active || !p) return null;
                    if (p.source && p.target)
                      return (
                        <TooltipBox
                          title={`${p.source.name} → ${p.target.name}`}
                          rows={[{ label: "Characters", value: p.value ?? 0 }]}
                        />
                      );
                    return null;
                  }}
                />
              </Sankey>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      {!pending && (
        <div className="grid gap-6 sm:grid-cols-2">
          <NodeList title="Came from" nodes={f.sources} color={SERIES.in} />
          <NodeList title="Went to" nodes={f.destinations} color={SERIES.out} />
        </div>
      )}
    </div>
  );
}
