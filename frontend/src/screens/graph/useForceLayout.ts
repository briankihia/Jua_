import { useEffect, useRef, useState } from "react";
import type { GraphLink, GraphNode } from "@/types";

export type Placed = GraphNode & { x: number; y: number };
type Sim = Placed & { vx: number; vy: number };

const W = 500;
const H = 400;
const MIN_DIST = 85;
const LINK_DIST = 110;

/**
 * Force layout on a ref + requestAnimationFrame. The positions live in a
 * mutable ref and are published to React at most once per frame, so the
 * O(n^2) repulsion pass never runs inside a setState updater.
 */
export function useForceLayout(nodes: GraphNode[], links: GraphLink[]) {
  const simRef = useRef<Sim[]>([]);
  const [placed, setPlaced] = useState<Placed[]>([]);

  useEffect(() => {
    if (nodes.length === 0) {
      simRef.current = [];
      setPlaced([]);
      return;
    }

    simRef.current = nodes.map((n) => ({
      ...n,
      x: W / 2 + (Math.random() - 0.5) * 100,
      y: H / 2 + (Math.random() - 0.5) * 100,
      vx: 0,
      vy: 0,
    }));

    const depts = Array.from(
      new Set(nodes.map((n) => n.department_id).filter((id): id is number => id != null)),
    );

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let ticks = 0;
    // Settle and stop — a layout that never rests is motion that explains nothing (§10).
    const MAX_TICKS = reduce ? 240 : 420;

    const step = () => {
      const ns = simRef.current;
      for (const n of ns) {
        n.vx = 0;
        n.vy = 0;
      }

      for (let i = 0; i < ns.length; i++) {
        for (let j = i + 1; j < ns.length; j++) {
          const a = ns[i];
          const b = ns[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist < MIN_DIST) {
            const f = (MIN_DIST - dist) * 0.25;
            const fx = (dx / dist) * f;
            const fy = (dy / dist) * f;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }
      }

      for (const l of links) {
        const s = ns.find((n) => n.id === l.source);
        const t = ns.find((n) => n.id === l.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.hypot(dx, dy) || 1;
        const f = (dist - LINK_DIST) * 0.035;
        const fx = (dx / dist) * f;
        const fy = (dy / dist) * f;
        s.vx += fx;
        s.vy += fy;
        t.vx -= fx;
        t.vy -= fy;
      }

      // Cluster by scope, so the picture carries the access model.
      for (const n of ns) {
        let tx = W / 2;
        let ty = H * 0.7;
        if (n.visibility === "private") {
          tx = W * 0.22;
          ty = H * 0.22;
        } else if (n.visibility === "management") {
          tx = W * 0.78;
          ty = H * 0.22;
        } else if (n.visibility === "department" && n.department_id != null) {
          const idx = depts.indexOf(n.department_id);
          const angle = (idx / (depts.length || 1)) * 2 * Math.PI;
          tx = W / 2 + Math.cos(angle) * 125;
          ty = H / 2 + Math.sin(angle) * 125 + 30;
        }
        n.vx += (tx - n.x) * 0.015;
        n.vy += (ty - n.y) * 0.015;
      }

      for (const n of ns) {
        n.x = Math.max(25, Math.min(W - 25, n.x + n.vx));
        n.y = Math.max(25, Math.min(H - 25, n.y + n.vy));
      }

      setPlaced(ns.map((n) => ({ ...n })));

      ticks += 1;
      if (ticks < MAX_TICKS) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [nodes, links]);

  return { placed, width: W, height: H };
}
