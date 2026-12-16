import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { apiService } from '../lib/api';
import { GraphControls } from './GraphControls';

interface SimNode extends d3.SimulationNodeDatum {
  id: string;
  name: string;
  popularity: number;
  connections: string[];
  x: number;
  y: number;
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  source: string | SimNode;
  target: string | SimNode;
}

interface GraphPanelProps {
  selectedId?: string | null;
  approvedGenreIds?: Set<string>;
  onSelect?: (id: string) => void;
}

export const GraphPanel: React.FC<GraphPanelProps> = ({
  selectedId,
  approvedGenreIds,
  onSelect,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedIdRef = useRef<string | null | undefined>(selectedId);
  const approvedRef = useRef<Set<string>>(approvedGenreIds || new Set());
  const onSelectRef = useRef<((id: string) => void) | undefined>(onSelect);
  const nodeRectsRef = useRef<d3.Selection<SVGRectElement, SimNode, SVGGElement, unknown> | null>(null);
  const linkLinesRef = useRef<d3.Selection<SVGLineElement, SimLink, SVGGElement, unknown> | null>(null);

  const [nodes, setNodes] = useState<SimNode[]>([]);
  const [links, setLinks] = useState<SimLink[]>([]);

  selectedIdRef.current = selectedId;
  approvedRef.current = approvedGenreIds || new Set();
  onSelectRef.current = onSelect;

  useEffect(() => {
    let active = true;
    const load = async () => {
      const data = await apiService.getGraph();
      if (!active) return;

      const width = containerRef.current?.clientWidth || 720;
      const height = containerRef.current?.clientHeight || 620;
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) * 0.34;

      const simNodes: SimNode[] = data.nodes.map((node, idx) => {
        const angle = (2 * Math.PI * idx) / Math.max(1, data.nodes.length);
        const startX =
          typeof node.x === 'number' ? cx + node.x * (radius * 0.55) : cx + Math.cos(angle) * radius;
        const startY =
          typeof node.y === 'number' ? cy - node.y * (radius * 0.55) : cy + Math.sin(angle) * radius;
        return {
          id: node.id,
          name: node.name.toUpperCase(),
          popularity: node.popularity,
          connections: node.connections || [],
          x: startX,
          y: startY,
        };
      });

      const simLinks: SimLink[] = data.links.map((l) => ({
        source: l.source,
        target: l.target,
      }));

      setNodes(simNodes);
      setLinks(simLinks);
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  // Build D3 force simulation once when topology loads (does NOT reset on selection change)
  useEffect(() => {
    if (nodes.length === 0 || !svgRef.current || !containerRef.current) return;

    const width = containerRef.current.clientWidth || 720;
    const height = containerRef.current.clientHeight || 620;

    const simNodes = nodes.map((n) => ({ ...n }));
    const simLinks = links.map((l) => ({ ...l }));

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const g = svg.append('g');

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.45, 3.5])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        g.attr('transform', event.transform.toString());
      });

    svg.call(zoom).on('dblclick.zoom', null);

    const simulation = d3
      .forceSimulation<SimNode>(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance(145)
          .strength(0.28),
      )
      .force('charge', d3.forceManyBody<SimNode>().strength(-620))
      .force('center', d3.forceCenter(width / 2, height / 2).strength(0.08))
      .force('collision', d3.forceCollide<SimNode>().radius(74).strength(1))
      .alphaDecay(0.025)
      .velocityDecay(0.55);

    const linkElements = g
      .selectAll<SVGLineElement, SimLink>('line')
      .data(simLinks)
      .enter()
      .append('line')
      .attr('stroke', '#000000')
      .attr('stroke-width', 2.5)
      .attr('stroke-opacity', 0.28)
      .attr('class', 'pointer-events-none');

    linkLinesRef.current = linkElements;

    let dragMoved = false;

    const drag = d3
      .drag<SVGGElement, SimNode>()
      .on('start', (event, d) => {
        dragMoved = false;
        if (!event.active) simulation.alphaTarget(0.25).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        dragMoved = true;
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    const nodeGroups = g
      .selectAll<SVGGElement, SimNode>('g.node')
      .data(simNodes, (d) => d.id)
      .enter()
      .append('g')
      .attr('class', 'node')
      .style('cursor', 'grab')
      .call(drag);

    const nodeRects = nodeGroups
      .append('rect')
      .attr('width', 114)
      .attr('height', 42)
      .attr('x', -57)
      .attr('y', -21)
      .attr('rx', 2)
      .attr('stroke', '#000000')
      .attr('stroke-width', 4)
      .style('cursor', 'pointer')
      .on('click', (event: MouseEvent, d: SimNode) => {
        if (!dragMoved) {
          event.stopPropagation();
          onSelectRef.current?.(d.id);
        }
      })
      .on('mouseenter', function () {
        d3.select(this).attr('fill', '#CCFF00');
      })
      .on('mouseleave', function (_event, d: SimNode) {
        const cur = selectedIdRef.current;
        const isSelected = cur === d.id;
        const isNeighbor = Boolean(cur && d.connections.includes(cur));
        const isApproved = approvedRef.current.has(d.id);
        d3.select(this).attr(
          'fill',
          isSelected ? '#FF00FF' : isNeighbor ? '#CCFF00' : isApproved ? '#FF6600' : '#FFFFFF',
        );
      });

    nodeRectsRef.current = nodeRects;

    nodeGroups
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('fill', '#000000')
      .attr('font-size', '10px')
      .attr('font-weight', 700)
      .attr('font-family', '"Space Grotesk", sans-serif')
      .style('pointer-events', 'none')
      .style('user-select', 'none')
      .text((d) => d.name);

    const applySelectionStyles = (curId: string | null | undefined) => {
      nodeRects
        .attr('fill', (d) => {
          if (curId === d.id) return '#FF00FF';
          if (curId && d.connections.includes(curId)) return '#CCFF00';
          if (approvedRef.current.has(d.id)) return '#FF6600';
          return '#FFFFFF';
        })
        .style('filter', (d) =>
          curId === d.id
            ? 'drop-shadow(7px 7px 0px rgba(0,0,0,1))'
            : 'drop-shadow(4px 4px 0px rgba(0,0,0,1))',
        );

      linkElements
        .attr('stroke', (d) => {
          const s = typeof d.source === 'string' ? d.source : d.source.id;
          const t = typeof d.target === 'string' ? d.target : d.target.id;
          return curId && (s === curId || t === curId) ? '#FF00FF' : '#000000';
        })
        .attr('stroke-width', (d) => {
          const s = typeof d.source === 'string' ? d.source : d.source.id;
          const t = typeof d.target === 'string' ? d.target : d.target.id;
          return curId && (s === curId || t === curId) ? 4 : 2.5;
        })
        .attr('stroke-opacity', (d) => {
          const s = typeof d.source === 'string' ? d.source : d.source.id;
          const t = typeof d.target === 'string' ? d.target : d.target.id;
          return curId && (s === curId || t === curId) ? 0.95 : 0.25;
        });
    };

    applySelectionStyles(selectedIdRef.current);

    simulation.on('tick', () => {
      linkElements
        .attr('x1', (d) => (d.source as SimNode).x)
        .attr('y1', (d) => (d.source as SimNode).y)
        .attr('x2', (d) => (d.target as SimNode).x)
        .attr('y2', (d) => (d.target as SimNode).y);

      nodeGroups.attr('transform', (d) => `translate(${d.x},${d.y})`);
    });

    // Run 60 warmup ticks immediately so initial render is well-spaced and settled
    for (let i = 0; i < 60; i++) simulation.tick();
    linkElements
      .attr('x1', (d) => (d.source as SimNode).x)
      .attr('y1', (d) => (d.source as SimNode).y)
      .attr('x2', (d) => (d.target as SimNode).x)
      .attr('y2', (d) => (d.target as SimNode).y);
    nodeGroups.attr('transform', (d) => `translate(${d.x},${d.y})`);

    // Auto-fit initial viewport so peripheral nodes are never clipped
    const xs = simNodes.map((n) => n.x);
    const ys = simNodes.map((n) => n.y);
    const minX = Math.min(...xs) - 85;
    const maxX = Math.max(...xs) + 85;
    const minY = Math.min(...ys) - 60;
    const maxY = Math.max(...ys) + 60;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const fitScale = Math.min(0.95, Math.max(0.55, Math.min((width - 40) / bw, (height - 40) / bh)));
    const tx = width / 2 - ((minX + maxX) / 2) * fitScale;
    const ty = height / 2 - ((minY + maxY) / 2) * fitScale;
    svg.call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(fitScale));

    return () => {
      simulation.stop();
    };
  }, [nodes, links]);

  // Lightweight selection style update without restarting simulation or resetting zoom
  useEffect(() => {
    const nodeRects = nodeRectsRef.current;
    const linkElements = linkLinesRef.current;
    if (!nodeRects || !linkElements) return;

    nodeRects
      .attr('fill', (d) => {
        if (selectedId === d.id) return '#FF00FF';
        if (selectedId && d.connections.includes(selectedId)) return '#CCFF00';
        if (approvedRef.current.has(d.id)) return '#FF6600';
        return '#FFFFFF';
      })
      .style('filter', (d) =>
        selectedId === d.id
          ? 'drop-shadow(7px 7px 0px rgba(0,0,0,1))'
          : 'drop-shadow(4px 4px 0px rgba(0,0,0,1))',
      );

    linkElements
      .attr('stroke', (d) => {
        const s = typeof d.source === 'string' ? d.source : d.source.id;
        const t = typeof d.target === 'string' ? d.target : d.target.id;
        return selectedId && (s === selectedId || t === selectedId) ? '#FF00FF' : '#000000';
      })
      .attr('stroke-width', (d) => {
        const s = typeof d.source === 'string' ? d.source : d.source.id;
        const t = typeof d.target === 'string' ? d.target : d.target.id;
        return selectedId && (s === selectedId || t === selectedId) ? 4 : 2.5;
      })
      .attr('stroke-opacity', (d) => {
        const s = typeof d.source === 'string' ? d.source : d.source.id;
        const t = typeof d.target === 'string' ? d.target : d.target.id;
        return selectedId && (s === selectedId || t === selectedId) ? 0.95 : 0.25;
      });
  }, [selectedId, approvedGenreIds]);

  const selectedNode = nodes.find((n) => n.id === selectedId);

  return (
    <div className="h-full w-full flex flex-col bg-brutal-gray overflow-hidden">
      <div className="p-6 bg-brutal-black text-brutal-white">
        <h2 className="text-4xl leading-none">GRAPHIC MAP</h2>
        <div className="flex items-center gap-3 mt-2 font-mono text-xs opacity-80 flex-wrap">
          <span>ACTIVE: PINK</span>
          <span>CONNECTED: LIME</span>
          <span>APPROVED: ORANGE</span>
          <span>DRAG / ZOOM</span>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 relative bg-brutal-gray overflow-hidden">
        <svg
          ref={svgRef}
          className="w-full h-full"
          style={{ background: '#E5E5E5', cursor: 'grab' }}
        />
        <GraphControls />
      </div>

      <div className="p-4 border-t-4 border-brutal-black bg-brutal-pink text-brutal-white font-mono text-[10px] font-bold">
        NODES: {nodes.length} | LINKS: {links.length} | SELECTED:{' '}
        {selectedNode ? `${selectedNode.name} (#${selectedNode.id})` : 'NONE'} | INTERACTIVE: ON
      </div>
    </div>
  );
};
