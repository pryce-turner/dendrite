"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { FeedSettings } from "@/lib/types";
import { api } from "./api";
import { domainLabel } from "./domain";
import { ArrowLeftIcon } from "./icons";
import NoteModal from "./NoteModal";

interface GraphNodeView {
  id: string;
  title: string;
  domain: string;
  isConcept: boolean;
  seen: boolean;
  mastery: number;
  reviews: number;
}

interface GraphEdgeView {
  from: string;
  to: string;
  weight: number;
}

interface GraphResponse {
  nodes: GraphNodeView[];
  edges: GraphEdgeView[];
  domains: string[];
  settings: FeedSettings;
}

interface Point {
  x: number;
  y: number;
}

function hash(input: string): number {
  let value = 2166136261;
  for (let i = 0; i < input.length; i++) {
    value ^= input.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const FULL_VIEW: ViewBox = { x: 0, y: 0, width: 900, height: 660 };

/** Crop the canvas to the nodes (plus room for labels, which extend right). */
function fitView(positions: Record<string, Point>): ViewBox {
  const points = Object.values(positions);
  if (points.length === 0) return FULL_VIEW;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs) - 24;
  const y = Math.min(...ys) - 24;
  return { x, y, width: Math.max(...xs) + 140 - x, height: Math.max(...ys) + 30 - y };
}

function layout(nodes: GraphNodeView[], domains: string[]): Record<string, Point> {
  const width = 900;
  const height = 660;
  const positions: Record<string, Point> = {};
  const byDomain = new Map<string, GraphNodeView[]>();
  for (const node of nodes) {
    const list = byDomain.get(node.domain) ?? [];
    list.push(node);
    byDomain.set(node.domain, list);
  }
  const domainList = domains.length > 0 ? domains : [...byDomain.keys()];
  const center = { x: width / 2, y: height / 2 };
  const clusterRadius = domainList.length <= 1 ? 0 : Math.min(240, 120 + domainList.length * 34);
  domainList.forEach((domain, domainIndex) => {
    const list = byDomain.get(domain) ?? [];
    const domainAngle = (domainIndex / Math.max(1, domainList.length)) * Math.PI * 2 - Math.PI / 2;
    const cluster = { x: center.x + Math.cos(domainAngle) * clusterRadius, y: center.y + Math.sin(domainAngle) * clusterRadius };
    // One domain has the whole canvas to itself, so let a large vault spread out
    // instead of piling every label on top of each other in a 125-unit circle.
    const localRadius = domainList.length <= 1 ? Math.min(300, 48 + Math.sqrt(list.length) * 30) : Math.min(125, 48 + list.length * 9);
    list.forEach((node, nodeIndex) => {
      const jitter = (hash(node.id) % 1000) / 1000;
      const angle = (nodeIndex / Math.max(1, list.length)) * Math.PI * 2 + jitter * 0.8 + domainIndex * 0.4;
      const radius = localRadius * (0.55 + jitter * 0.45);
      positions[node.id] = {
        x: Math.min(width - 40, Math.max(40, cluster.x + Math.cos(angle) * radius)),
        y: Math.min(height - 40, Math.max(40, cluster.y + Math.sin(angle) * radius * 0.82)),
      };
    });
  });
  return positions;
}

export default function GraphView() {
  const [data, setData] = useState<GraphResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<GraphResponse>("/api/graph")
      .then((response) => {
        if (!cancelled) setData(response);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load graph");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const positions = useMemo(() => (data ? layout(data.nodes, data.domains) : {}), [data]);
  const view = useMemo(() => fitView(positions), [positions]);
  const seenCount = data?.nodes.filter((node) => node.seen).length ?? 0;
  const mastered = data?.nodes.filter((node) => node.mastery >= 0.6).length ?? 0;
  const color = (node: GraphNodeView) => {
    if (!node.seen) return "#d6d3d1";
    if (node.mastery >= 0.6) return "#14746f";
    if (node.mastery >= 0.25) return "#4f9a94";
    return "#d4a24a";
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[rgba(247,244,238,0.85)] backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1000px] items-center gap-2 px-3 sm:px-5">
          <Link href="/" className="-ml-1 inline-flex h-10 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-stone-500 transition hover:text-stone-900">
            <ArrowLeftIcon className="h-4 w-4" />Feed
          </Link>
          <span className="ml-1 font-serif text-[17px] font-semibold tracking-tight text-stone-900">Connectome</span>
          <div className="ml-auto flex items-center gap-3 text-[11px] text-stone-500">
            <span className="tabular-nums">{seenCount} seen</span>
            <span className="tabular-nums">{mastered} high plasticity</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1000px] px-3 py-4 sm:px-5">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-stone-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-stone-300" /> Unseen</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Seen, building</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" /> High plasticity</span>
          <span className="sm:ml-auto">Thicker lines = stronger link · tap a node to read</span>
        </div>

        {error && <div className="rounded-2xl border border-red-200 bg-red-50/80 px-4 py-3 text-[12.5px] text-red-700">{error}</div>}
        {!data && !error && <div className="skeleton h-[520px] w-full rounded-3xl" />}

        {data && (
          <div className="overflow-hidden rounded-3xl border border-[var(--line)] bg-white/45 shadow-sm">
            <svg viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} className="h-auto w-full" role="group" aria-label="Connectome of vault notes">
              <defs>
                <radialGradient id="graph-glow" cx="50%" cy="40%" r="65%">
                  <stop offset="0%" stopColor="#14746f" stopOpacity="0.07" />
                  <stop offset="100%" stopColor="#14746f" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect x={view.x} y={view.y} width={view.width} height={view.height} fill="url(#graph-glow)" />
              {data.edges.map((edge, index) => {
                const from = positions[edge.from];
                const to = positions[edge.to];
                if (!from || !to) return null;
                const active = hovered === edge.from || hovered === edge.to;
                return <line key={`edge-${index}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={active ? "#14746f" : "#a8a29e"} strokeOpacity={active ? 0.55 : 0.22} strokeWidth={Math.max(1, edge.weight * 0.55)} />;
              })}
              {data.nodes.map((node) => {
                const point = positions[node.id];
                if (!point) return null;
                const isHovered = hovered === node.id;
                return (
                  <g
                    key={node.id}
                    transform={`translate(${point.x} ${point.y})`}
                    onMouseEnter={() => setHovered(node.id)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => setSelected(node.id)}
                    onFocus={() => setHovered(node.id)}
                    onBlur={() => setHovered(null)}
                    className="cursor-pointer outline-none"
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.title}, ${domainLabel(node.domain)}${node.seen ? "" : ", unseen"}`}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      setSelected(node.id);
                    }}
                  >
                    {/* Invisible, finger-sized hit area around the dot. */}
                    <circle r={16} fill="transparent" />
                    <circle r={node.isConcept ? 9 : 7} fill={color(node)} stroke={isHovered ? "#0d4f4b" : "#ffffff"} strokeWidth={isHovered ? 2.5 : 1.8} opacity={node.seen ? 1 : 0.85} />
                    {node.mastery >= 0.6 && <circle r={13} fill="none" stroke="#14746f" strokeOpacity="0.25" strokeWidth="1" />}
                    <text x={12} y={3.5} fontSize={9.5} fill={node.seen ? "#44403c" : "#a8a29e"} className="select-none">{node.title.length > 26 ? `${node.title.slice(0, 25)}…` : node.title}</text>
                    {isHovered && <text x={12} y={16} fontSize={8} fill="#a8a29e" className="select-none">{domainLabel(node.domain)}{node.reviews > 0 ? ` · ${node.reviews} reviews` : ""}</text>}
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        <p className="px-1 pt-3 text-[10.5px] leading-relaxed text-stone-500">The connectome is generated from <code>[[wikilinks]]</code> in your vault. Unseen nodes are grey; colour shifts toward teal as plasticity grows.</p>
      </main>

      {selected && <NoteModal noteId={selected} onClose={() => setSelected(null)} onOpenNote={(id) => setSelected(id)} />}
    </div>
  );
}
