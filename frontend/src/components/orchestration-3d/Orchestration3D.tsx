"use client";
/**
 * Live 3D orchestration scene (React Three Fiber).
 * Pure view: every node / connection state comes from `snapshot` (see orchestration-graph.ts),
 * which is derived from real agent runs. Particles only travel along a connection whose target
 * step is actually running (or, dimmed, along paths that were completed).
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { BarChart3, BrainCircuit, Check, DollarSign, FileText, Lightbulb, Loader2, Minus, ShieldCheck, Workflow, X } from "lucide-react";
import { durationOf } from "@/components/orchestration";
import { NODE_META, type GraphEdge, type GraphNode, type GraphSnapshot, type NodeId } from "./orchestration-graph";

const ICONS: Record<NodeId, React.ElementType> = {
  plan: BrainCircuit, select: Workflow, data_analyst: BarChart3, financial_analyst: DollarSign,
  review: ShieldCheck, business_strategist: Lightbulb, report: FileText,
};

const TARGET = new THREE.Vector3(-0.1, 0, 0.4);
const BASE_POS = new THREE.Vector3(0.2, 8.6, 12.2);
const UP = new THREE.Vector3(0, 1, 0);
/** Decorative meshes must not catch clicks, so clicking empty space deselects. */
const noRaycast = () => {};

// ------------------------------------------------------------------------------------------ label registry
/**
 * Labels are plain DOM in one overlay (not drei <Html>, whose per-label React roots crash on
 * unmount under React 19). 3D anchors register here; a projector moves the DOM labels each frame.
 */
type Registry = { anchors: Map<string, THREE.Object3D>; labels: Map<string, HTMLElement> };
const anchorRef = (reg: Registry, key: string) => (o: THREE.Object3D | null) => {
  if (o) reg.anchors.set(key, o); else reg.anchors.delete(key);
};

function LabelProjector({ reg }: { reg: Registry }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    reg.labels.forEach((el, key) => {
      const o = reg.anchors.get(key);
      if (!o) { el.style.visibility = "hidden"; return; }
      o.getWorldPosition(v).project(camera);
      if (v.z > 1) { el.style.visibility = "hidden"; return; }
      const x = (v.x + 1) / 2 * size.width;
      const y = (1 - v.y) / 2 * size.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.visibility = "visible";
    });
  });
  return null;
}

// ------------------------------------------------------------------------------------------ curves
const curveCache = new Map<string, THREE.Curve<THREE.Vector3>>();
function curveFor(e: GraphEdge): THREE.Curve<THREE.Vector3> {
  const key = `${e.from}-${e.to}-${e.kind}`;
  const hit = curveCache.get(key);
  if (hit) return hit;
  const a = new THREE.Vector3(...NODE_META[e.from].position);
  const b = new THREE.Vector3(...NODE_META[e.to].position);
  let curve: THREE.Curve<THREE.Vector3>;
  if (e.kind === "revision") {
    // Work sent back: a high arc from the review node over to the specialist.
    const s = a.clone().add(new THREE.Vector3(-0.5, 1.25, 0));
    const t = b.clone().add(new THREE.Vector3(0.5, 1.25, 0));
    const mid = s.clone().lerp(t, 0.5).add(new THREE.Vector3(0, 1.9, 0));
    curve = new THREE.QuadraticBezierCurve3(s, mid, t);
  } else {
    const dir = Math.sign(b.x - a.x) || 1;
    const s = a.clone().add(new THREE.Vector3(0.95 * dir, 0.22, 0));
    const t = b.clone().add(new THREE.Vector3(-0.95 * dir, 0.22, 0));
    const dx = (t.x - s.x) * 0.5;
    curve = new THREE.CubicBezierCurve3(
      s, s.clone().add(new THREE.Vector3(dx, 0.35, 0)), t.clone().add(new THREE.Vector3(-dx, 0.35, 0)), t);
  }
  curveCache.set(key, curve);
  return curve;
}

const EDGE_COLOR = {
  idle: "#dddaf4", active: "#6d5dfc", done: "#a9a3f6", failed: "#f43f5e",
} as const;

// ------------------------------------------------------------------------------------------ particles
function Particles({ curve, active, color, reduced }: { curve: THREE.Curve<THREE.Vector3>; active: boolean; color: string; reduced: boolean }) {
  const count = active ? 5 : 2;
  const speed = active ? 0.38 : 0.08;
  const refs = useRef<(THREE.Group | null)[]>([]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const t = reduced ? 0 : clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const g = refs.current[i];
      if (!g) continue;
      const u = (i / count + t * speed) % 1;
      curve.getPointAt(u, tmp);
      g.position.copy(tmp);
      if (active) {
        // Fade in/out at the ends so particles appear to leave one node and arrive at the next.
        const k = Math.min(1, u / 0.12, (1 - u) / 0.12);
        g.scale.setScalar(0.4 + 0.6 * k);
      }
    }
  });
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <group key={i} ref={(el) => { refs.current[i] = el; }}>
          <mesh raycast={noRaycast}>
            <sphereGeometry args={[active ? 0.085 : 0.05, 16, 16]} />
            <meshBasicMaterial color={active ? "#ffffff" : color} toneMapped={false} />
          </mesh>
          <mesh raycast={noRaycast}>
            <sphereGeometry args={[active ? 0.2 : 0.1, 16, 16]} />
            <meshBasicMaterial color={color} transparent opacity={active ? 0.45 : 0.3} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
  );
}

const Pipe = memo(function Pipe({ edge, reduced }: { edge: GraphEdge; reduced: boolean }) {
  const curve = curveFor(edge);
  const revision = edge.kind === "revision";
  const geom = useMemo(() => new THREE.TubeGeometry(curve, 72, revision ? 0.028 : 0.04, 10, false), [curve, revision]);
  useEffect(() => () => geom.dispose(), [geom]);
  const color = revision && edge.visual !== "failed" ? (edge.visual === "active" ? "#f59e0b" : "#f6c77a") : EDGE_COLOR[edge.visual];
  return (
    <group>
      <mesh geometry={geom} raycast={noRaycast}>
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={edge.visual === "active" ? 0.55 : 0.08}
          roughness={0.35} transparent opacity={edge.visual === "idle" ? 0.75 : 1} />
      </mesh>
      {(edge.visual === "active" || edge.visual === "done") && (
        <Particles curve={curve} active={edge.visual === "active"} color={revision ? "#f59e0b" : "#6d5dfc"} reduced={reduced} />
      )}
    </group>
  );
});

// ------------------------------------------------------------------------------------------ nodes
const MUTED = new Set(["pending", "skipped", "notReached"]);

function StatusBadge({ node }: { node: GraphNode }) {
  const v = node.visual;
  const base = "flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold shadow-sm";
  if (v === "done") return <div className="flex size-6 items-center justify-center rounded-full bg-[#22c55e] text-white shadow-[0_4px_10px_-2px_rgba(34,197,94,0.6)]"><Check className="size-3.5" strokeWidth={3} /></div>;
  if (v === "failed") return <div className="flex size-6 items-center justify-center rounded-full bg-[#f43f5e] text-white shadow-[0_4px_10px_-2px_rgba(244,63,94,0.6)]"><X className="size-3.5" strokeWidth={3} /></div>;
  if (v === "running") return <div className={`${base} bg-[#5b4ff0] text-white`}><Loader2 className="size-3 animate-spin" />Running</div>;
  if (v === "selected") return <div className={`${base} border border-[#c7c2ff] bg-white text-[#4f46e5]`}>Selected</div>;
  if (v === "skipped") return <div className={`${base} bg-[#ecebf3] text-[#8b8aa0]`}><Minus className="size-3" />Not selected</div>;
  if (v === "notReached") return <div className={`${base} bg-[#ecebf3] text-[#8b8aa0]`}>Did not run</div>;
  return null;
}

function subtitleOf(node: GraphNode) {
  const v = node.visual;
  if (v === "running") return node.attempts > 1 ? "Revising…" : "Working…";
  if (v === "done") return (node.run && durationOf(node.run)) || "Done";
  if (v === "failed") return "Failed";
  if (v === "selected") return "Queued";
  if (v === "skipped") return "Not needed for this data";
  if (v === "notReached") return "Not reached";
  return "Waiting";
}

function NodeLabels({ node, isSelected, onSelect, reg }: { node: GraphNode; isSelected: boolean; onSelect: (id: NodeId) => void; reg: Registry }) {
  const v = node.visual;
  const faded = v === "skipped" || v === "notReached";
  const Icon = ICONS[node.id];
  const labelRef = (key: string) => (el: HTMLElement | null) => {
    if (el) { el.style.visibility = "hidden"; reg.labels.set(key, el); } else reg.labels.delete(key);
  };
  const pos = "absolute top-0 left-0 will-change-transform";
  return (
    <>
      <div ref={labelRef(`${node.id}:icon`)} className={`${pos} pointer-events-none`}>
        <Icon className="size-6 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)]" strokeWidth={2.2} />
      </div>
      <div ref={labelRef(`${node.id}:badge`)} className={`${pos} pointer-events-none`}>
        <StatusBadge node={node} />
      </div>
      <button ref={labelRef(`${node.id}:label`)} type="button" onClick={() => onSelect(node.id)}
        className={`${pos} pointer-events-auto min-w-[112px] whitespace-nowrap rounded-xl border px-3 py-1.5 text-center shadow-[0_6px_16px_-8px_rgba(60,50,160,0.35)] backdrop-blur transition-colors ${isSelected ? "border-[#a99dff] bg-white" : "border-white/80 bg-white/90 hover:bg-white"}`}>
        <div className={`text-[12px] font-semibold leading-tight ${faded ? "text-[#9a99ad]" : "text-[#18181b]"}`}>{node.step}. {node.title}</div>
        <div className={`mt-0.5 text-[11px] leading-tight ${v === "failed" ? "text-[#e11d48]" : v === "running" ? "text-[#4f46e5]" : "text-[#71717a]"}`}>
          {subtitleOf(node)}{node.attempts > 1 && v !== "running" ? ` · ${node.attempts} attempts` : ""}
        </div>
      </button>
    </>
  );
}

const Node3D = memo(function Node3D({ node, isSelected, onSelect, reduced, reg }: {
  node: GraphNode; isSelected: boolean; onSelect: (id: NodeId) => void; reduced: boolean; reg: Registry;
}) {
  const block = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const v = node.visual;
  const faded = v === "skipped" || v === "notReached";
  const blockColor = v === "failed" ? "#f43f5e" : faded ? "#d9d8e4" : v === "pending" ? "#c8c4ec" : node.color;

  useFrame(({ clock }) => {
    const t = reduced ? 0 : clock.elapsedTime;
    if (block.current) block.current.position.y = 0.82 + (v === "running" ? Math.sin(t * 2.6) * 0.07 : 0);
    if (ring.current) { ring.current.rotation.z = t * 1.4; ring.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.9) * 0.25; }
    if (halo.current) { const s = v === "running" ? 1 + (Math.sin(t * 3) + 1) * 0.1 : 1; halo.current.scale.set(s, s, s); }
  });

  useEffect(() => () => { document.body.style.cursor = ""; }, []);

  return (
    <group position={node.position}
      onClick={(e) => { e.stopPropagation(); onSelect(node.id); }}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}>
      {(v === "running" || isSelected || hover) && (
        <mesh ref={halo} rotation-x={-Math.PI / 2} position-y={0.012} raycast={noRaycast}>
          <circleGeometry args={[1.45, 48]} />
          <meshBasicMaterial color={v === "running" ? node.color : "#6d5dfc"} transparent opacity={v === "running" ? 0.2 : isSelected ? 0.16 : 0.08} depthWrite={false} />
        </mesh>
      )}
      <RoundedBox args={[1.8, 0.3, 1.8]} radius={0.12} smoothness={4} position-y={0.15}>
        <meshStandardMaterial color={isSelected || hover ? "#ffffff" : "#f4f3ff"} roughness={0.4} metalness={0.02}
          transparent opacity={faded ? 0.6 : 1} />
      </RoundedBox>
      <group ref={block} position-y={0.82}>
        <RoundedBox args={[0.92, 0.92, 0.92]} radius={0.2} smoothness={4}>
          <meshStandardMaterial color={blockColor} emissive={blockColor}
            emissiveIntensity={v === "running" ? 0.42 : MUTED.has(v) ? 0 : 0.12} roughness={0.28} metalness={0.08}
            transparent opacity={faded ? 0.55 : 1} />
        </RoundedBox>
        {v === "running" && (
          <mesh ref={ring} raycast={noRaycast}>
            <torusGeometry args={[0.86, 0.022, 12, 72]} />
            <meshBasicMaterial color={node.color} transparent opacity={0.75} toneMapped={false} />
          </mesh>
        )}
        <group ref={anchorRef(reg, `${node.id}:icon`)} />
      </group>
      <group ref={anchorRef(reg, `${node.id}:badge`)} position={[0, 1.72, 0]} />
      <group ref={anchorRef(reg, `${node.id}:label`)} position={[0, -0.02, 1.38]} />
    </group>
  );
});

// ------------------------------------------------------------------------------------------ floor
function Floor({ agentsRunning, reduced }: { agentsRunning: boolean; reduced: boolean }) {
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    rings.current.forEach((m, i) => {
      if (!m) return;
      const moving = agentsRunning && !reduced;
      const p = moving ? (clock.elapsedTime * 0.28 + i / 3) % 1 : (i + 1) / 3.2;
      const s = 1.6 + p * 3.2;
      m.scale.set(s, s, 1);
      (m.material as THREE.MeshBasicMaterial).opacity = moving ? (1 - p) * 0.4 : 0.14;
    });
  });
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.002} raycast={noRaycast}>
        <circleGeometry args={[11, 64]} />
        <meshBasicMaterial color="#eceafe" transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <group position={[-1.5, 0.004, 0]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} ref={(el) => { rings.current[i] = el; }} rotation-x={-Math.PI / 2} raycast={noRaycast}>
            <ringGeometry args={[0.985, 1, 96]} />
            <meshBasicMaterial color="#7c6dff" transparent opacity={0.14} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </>
  );
}

// ------------------------------------------------------------------------------------------ camera
type Controls = React.ComponentRef<typeof OrbitControls>;

function CameraRig({ controls, resetKey, reduced }: { controls: React.RefObject<Controls | null>; resetKey: number; reduced: boolean }) {
  const { camera, size } = useThree();
  const interacted = useRef(false);
  const base = useRef(BASE_POS.clone());
  const offset = useMemo(() => new THREE.Vector3(), []);

  // Fit the whole flow to the card: back the camera off on narrow aspect ratios.
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const k = Math.pow(Math.max(1, 2.55 / aspect), 0.9);
    base.current = BASE_POS.clone().sub(TARGET).multiplyScalar(k).add(TARGET);
    camera.position.copy(base.current);
    camera.lookAt(TARGET);
    const c = controls.current;
    if (c) { c.target.copy(TARGET); c.update(); }
    interacted.current = false;
  }, [size.width, size.height, resetKey, camera, controls]);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const stop = () => { interacted.current = true; };
    c.addEventListener("start", stop);
    return () => c.removeEventListener("start", stop);
  }, [controls]);

  // Very slow idle sway; stops for good as soon as the user drags or zooms (until Reset view).
  useFrame(({ clock }) => {
    if (reduced || interacted.current) return;
    offset.copy(base.current).sub(TARGET).applyAxisAngle(UP, Math.sin(clock.elapsedTime * 0.12) * 0.07);
    camera.position.copy(TARGET).add(offset);
    camera.lookAt(TARGET);
  });
  return null;
}

// ------------------------------------------------------------------------------------------ scene
export type Orchestration3DProps = {
  snapshot: GraphSnapshot; selectedId: NodeId | null; onSelect: (id: NodeId | null) => void;
  reducedMotion: boolean; resetKey: number;
};

function Orchestration3D({ snapshot, selectedId, onSelect, reducedMotion, resetKey }: Orchestration3DProps) {
  const controls = useRef<Controls | null>(null);
  const reg = useMemo<Registry>(() => ({ anchors: new Map(), labels: new Map() }), []);
  const nodes = Object.values(snapshot.nodes);
  const agentsRunning = snapshot.nodes.data_analyst.visual === "running" || snapshot.nodes.financial_analyst.visual === "running";
  return (
    <div className="relative h-full w-full">
    <Canvas dpr={[1, 2]} camera={{ position: BASE_POS.toArray(), fov: 34, near: 0.1, far: 120 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      frameloop={reducedMotion ? "demand" : "always"}
      onPointerMissed={() => onSelect(null)}>
      <ambientLight intensity={0.95} />
      <hemisphereLight args={["#ffffff", "#c9c3ff", 0.55]} />
      <directionalLight position={[4, 11, 7]} intensity={1.15} />
      <directionalLight position={[-6, 5, -4]} intensity={0.25} color="#b9b2ff" />
      <Floor agentsRunning={agentsRunning} reduced={reducedMotion} />
      <ContactShadows position={[0, 0.001, 0]} scale={[24, 14]} resolution={512} blur={2.6} far={3} opacity={0.32} color="#3b2fb8" />
      {snapshot.edges.map((e) => <Pipe key={e.id} edge={e} reduced={reducedMotion} />)}
      {nodes.map((n) => <Node3D key={n.id} node={n} isSelected={selectedId === n.id} onSelect={onSelect} reduced={reducedMotion} reg={reg} />)}
      <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping dampingFactor={0.08}
        minDistance={7} maxDistance={28} minPolarAngle={0.25} maxPolarAngle={1.32} rotateSpeed={0.6} zoomSpeed={0.7} />
      <CameraRig controls={controls} resetKey={resetKey} reduced={reducedMotion} />
      <LabelProjector reg={reg} />
    </Canvas>
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {nodes.map((n) => <NodeLabels key={n.id} node={n} isSelected={selectedId === n.id} onSelect={onSelect} reg={reg} />)}
    </div>
    </div>
  );
}

export default memo(Orchestration3D, (p, n) =>
  p.snapshot.signature === n.snapshot.signature && p.selectedId === n.selectedId && p.reducedMotion === n.reducedMotion
  && p.resetKey === n.resetKey && p.onSelect === n.onSelect);
