import React, { useState } from 'react';
import type { NetworkEdge, NetworkNode } from '../lib/types';

interface NetworkMapProps {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  targetLabel?: string;
}

const GROUP_COLOR: Record<NetworkNode['group'], string> = {
  target: '#00ff88',
  identity: '#22d3ee',
  infrastructure: '#a855f7',
  exposure: '#f59e0b',
  protection: '#34d399',
};

const GROUP_TEXT: Record<NetworkNode['group'], string> = {
  target: 'Primary Target',
  identity: 'Identity Signal',
  infrastructure: 'Infrastructure',
  exposure: 'Exposure Vector',
  protection: 'Privacy Control',
};

export const NetworkMap: React.FC<NetworkMapProps> = ({ nodes, edges, targetLabel }) => {
  const [selectedId, setSelectedId] = useState<string>(nodes[0]?.id ?? 'target');
  const selected = nodes.find((n) => n.id === selectedId) ?? nodes[0] ?? null;

  const nodeById = new Map<string, NetworkNode>();
  nodes.forEach((n) => nodeById.set(n.id, n));

  return (
    <section
      aria-label="Digital footprint network map"
      className="dg-hud-card rounded-xl overflow-hidden flex flex-col"
    >
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5 bg-[#05090d]">
        <div>
          <h3 className="font-display text-sm font-semibold tracking-wide text-slate-100">
            Digital Footprint Network Map
          </h3>
          <p className="font-mono text-[11px] text-slate-400">
            {targetLabel ? `Connected risk vectors for ${targetLabel}` : 'Run a scan to map identifier relationships'}
          </p>
        </div>
        <span className="font-mono text-[11px] dg-accent-text tabular-nums shrink-0">
          {nodes.length} nodes · {edges.length} links
        </span>
      </div>

      <div className="relative h-[320px] w-full bg-[#04070b] overflow-hidden">
        <img
          src="/src/assets/images/network_topology_art_1798564448041.jpg"
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#050709] via-[#050709]/45 to-[#050709]/65" />

        {nodes.length === 0 ? (
          <div className="relative z-10 flex h-full items-center justify-center p-6 text-center">
            <p className="max-w-sm text-sm text-slate-400">
              Submit an email, username, or domain above to generate an interactive graph linking identity, credential, and infrastructure exposure vectors.
            </p>
          </div>
        ) : (
          <svg
            viewBox="0 0 180 78"
            preserveAspectRatio="xMidYMid meet"
            className="relative z-10 h-full w-full"
            role="img"
            aria-label="Interactive network node graph"
          >
            {edges.map((edge, idx) => {
              const from = nodeById.get(edge.from);
              const to = nodeById.get(edge.to);
              if (!from || !to) return null;
              const isHighlighted = selectedId === from.id || selectedId === to.id;
              const fx = 16 + (from.x / 100) * 148;
              const fy = 8 + (from.y / 100) * 58;
              const tx = 16 + (to.x / 100) * 148;
              const ty = 8 + (to.y / 100) * 58;
              const pathD = `M ${fx} ${fy} L ${tx} ${ty}`;
              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isHighlighted ? '#00ff88' : 'rgba(34,211,238,0.34)'}
                    strokeWidth={isHighlighted ? 0.55 : 0.3}
                    strokeDasharray="1.8 1.8"
                    className="dg-edge-flow"
                  />
                  {/* Travelling glowing signal packet */}
                  <circle r={isHighlighted ? 0.9 : 0.6} fill={isHighlighted ? '#00ff88' : '#22d3ee'} opacity={isHighlighted ? 0.95 : 0.7}>
                    <animateMotion
                      dur={`${2.4 + (idx % 3) * 0.7}s`}
                      repeatCount="indefinite"
                      path={pathD}
                    />
                  </circle>
                </g>
              );
            })}

            {nodes.map((node) => {
              const active = node.id === selected?.id;
              const color = GROUP_COLOR[node.group];
              const radius = node.group === 'target' ? 3.8 : 2.8;
              const nx = 16 + (node.x / 100) * 148;
              const ny = 8 + (node.y / 100) * 58;
              const labelW = Math.max(22, node.label.length * 1.55 + 4);
              return (
                <g
                  key={node.id}
                  onClick={() => setSelectedId(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(node.id);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`Inspect node ${node.label}, score ${node.risk}`}
                  className="cursor-pointer focus:outline-none"
                >
                  {node.group === 'target' && (
                    <circle
                      cx={nx}
                      cy={ny}
                      r={3.8}
                      fill="none"
                      stroke={color}
                      strokeWidth={0.45}
                      className="dg-sonar-ring"
                    />
                  )}
                  {active && (
                    <circle
                      cx={nx}
                      cy={ny}
                      r={radius + 2.3}
                      fill="none"
                      stroke={color}
                      strokeOpacity={0.65}
                      strokeWidth={0.45}
                      strokeDasharray="1.5 1.5"
                    />
                  )}
                  <circle
                    cx={nx}
                    cy={ny}
                    r={radius}
                    fill="#060a0f"
                    stroke={color}
                    strokeWidth={active ? 0.9 : 0.6}
                  />
                  <circle cx={nx} cy={ny} r={radius * 0.4} fill={color} />
                  <rect
                    x={nx - labelW / 2}
                    y={ny + radius + 1.4}
                    width={labelW}
                    height={4.8}
                    rx={1.2}
                    fill="rgba(5, 8, 12, 0.9)"
                    stroke={active ? color : 'rgba(148,163,184,0.24)'}
                    strokeWidth={0.22}
                  />
                  <text
                    x={nx}
                    y={ny + radius + 4.7}
                    textAnchor="middle"
                    fill={active ? '#f8fafc' : '#cbd5e1'}
                    fontSize="2.45"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {selected && (
        <div className="border-t border-white/10 bg-[#05090d] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <span style={{ color: GROUP_COLOR[selected.group] }}>{GROUP_TEXT[selected.group]}</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-200 font-semibold">{selected.label}</span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">{selected.detail}</p>
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-white shrink-0">
            {selected.risk}
            <span className="text-xs font-normal text-slate-500"> / 100</span>
          </div>
        </div>
      )}
    </section>
  );
};
