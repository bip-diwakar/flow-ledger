"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { LABEL_W, TASK_W, TASK_H, DIAMOND, EVENT_R, wrapStepLabel, branchCaption, computeLayout, routeFlow, edgeLabel, renderBpmnXml, renderProcessMapSvg } from "@/lib/processExport";
import type { EnrichedDiagnosis, EnrichedStep } from "@/lib/schema";
import { roleColor, toolName } from "@/lib/ui";

// Swimlane process map drawn as SVG: one lane per role, steps placed left to right
// by their position in the flow, loop-backs drawn as red dashed curves underneath.

export function ProcessMap({
  diagnosis,
  highlight,
  selectedId,
  onFilterChange,
  onSelect,
  problemCount,
}: {
  diagnosis: EnrichedDiagnosis;
  highlight?: string[] | null;
  selectedId?: string | null;
  onFilterChange?: () => void;
  onSelect?: (step: EnrichedStep) => void;
  problemCount?: Map<string, number>;
}) {
  const { lanes, placed, flows, width, height } = useMemo(() => computeLayout(diagnosis), [diagnosis]);
  // Phones start zoomed out so the first steps are visible; the user's own zoom wins after that.
  const isPhone = useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(max-width: 639px)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 639px)").matches,
    () => false,
  );
  const [userZoom, setZoom] = useState<number | null>(null);
  const zoom = userZoom ?? (isPhone ? 0.78 : 0.9);
  const scroller = useRef<HTMLDivElement>(null);

  // When steps are highlighted, scroll the map so the first one is in view.
  useEffect(() => {
    if (!highlight?.length || !scroller.current) return;
    const xs = highlight.map((id) => placed.get(id)?.x).filter((x): x is number => x !== undefined);
    if (xs.length === 0) return;
    scroller.current.scrollTo({ left: Math.max(0, (Math.min(...xs) - LABEL_W - 120) * zoom), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [highlight, placed, zoom]);
  const roleOf = new Map(diagnosis.actors.map((a) => [a.id, a.role]));
  const [chosenFilter,setFilter] = useState("All");
  const filter = highlight?.length ? "All" : chosenFilter;
  const filters = ["All","Problems","Conflicts","Manual steps","Rework loops"];
  const matching = filter==="All" ? [] : filter===filters[1] ? diagnosis.problems.flatMap(p=>p.relatedStepIds)
    : filter===filters[2] ? diagnosis.contradictions.filter(c=>!c.resolutionStatus || c.resolutionStatus==="open").flatMap(c=>c.relatedStepIds)
    : filter===filters[3] ? diagnosis.process.steps.filter(s=>s.isManual || s.tool==="paper").map(s=>s.id)
    : flows.filter(f=>f.isLoopBack).flatMap(f=>[f.from,f.to]);
  const focus = highlight?.length ? new Set(highlight) : filter==="All"?null:new Set(matching);
  const drag = useRef<{x:number;y:number;left:number;top:number}|null>(null);
  useEffect(()=>{
    const el=scroller.current;
    if(!el)return;
    const wheel=(e:WheelEvent)=>{if(e.metaKey||e.ctrlKey){e.preventDefault();setZoom(Math.min(2,Math.max(.15,zoom*(e.deltaY<0?1.12:.9))));}};
    el.addEventListener("wheel",wheel,{passive:false});
    return ()=>el.removeEventListener("wheel",wheel);
  },[zoom]);

  function downloadDiagram(kind: "svg" | "bpmn" | "png") {
    const slug = diagnosis.process.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "process-map";
    if (kind === "png") {
      const svgText = renderProcessMapSvg(diagnosis);
      const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const svgUrl = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((img.naturalWidth || width) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || height) * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.scale(scale, scale);
          ctx.drawImage(img, 0, 0);
          canvas.toBlob((pngBlob) => {
            if (!pngBlob) return;
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement("a");
            a.href = pngUrl;
            a.download = `${slug}.png`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(pngUrl), 1500);
          }, "image/png");
        }
        URL.revokeObjectURL(svgUrl);
      };
      img.onerror = () => URL.revokeObjectURL(svgUrl);
      img.src = svgUrl;
      return;
    }
    const content = kind === "svg" ? renderProcessMapSvg(diagnosis) : renderBpmnXml(diagnosis);
    const mime = kind === "svg" ? "image/svg+xml;charset=utf-8" : "application/xml;charset=utf-8";
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl bg-white ring-1 ring-[#3434311A]">
      <div className="map-tools">
      <div className="flex flex-wrap gap-1">
        {filters.map(f=><button type="button" aria-pressed={f===filter} key={f} onClick={()=>{onFilterChange?.();setFilter(f);}} >{f}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => setZoom(Math.max(0.3, +(zoom - 0.1).toFixed(2)))} className="h-7 w-7 rounded-full text-[16px] font-bold text-charcoal hover:bg-black/5" aria-label="Zoom out">−</button>
        <span className="w-10 text-center text-[12px] font-semibold text-muted">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => setZoom(Math.min(1.4, +(zoom + 0.1).toFixed(2)))} className="h-7 w-7 rounded-full text-[16px] font-bold text-charcoal hover:bg-black/5" aria-label="Zoom in">+</button>
        <button onClick={()=>{setZoom(Math.min(1.4,(scroller.current?.clientWidth ?? width)/width,window.innerHeight*.55/height));scroller.current?.scrollTo(0,0);}}>Fit</button>
        <button onClick={()=>{setZoom(null);scroller.current?.scrollTo(0,0);}}>Reset</button>
        <span className="mx-0.5 h-4 w-px bg-black/10" aria-hidden="true" />
        <button type="button" onClick={() => downloadDiagram("png")} className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-charcoal hover:bg-black/5" title="Download high-resolution PNG image">PNG ↓</button>
        <button type="button" onClick={() => downloadDiagram("svg")} className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-charcoal hover:bg-black/5" title="Download SVG diagram">SVG ↓</button>
        <button type="button" onClick={() => downloadDiagram("bpmn")} className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-charcoal hover:bg-black/5" title="Download BPMN 2.0 XML">BPMN ↓</button>
      </div>
      </div>
      <div ref={scroller} className="max-h-[62vh] overflow-auto" onPointerDown={e=>{
        if(e.pointerType!=="mouse" || (e.target as Element).closest("[data-node]"))return;
        drag.current={x:e.clientX,y:e.clientY,left:e.currentTarget.scrollLeft,top:e.currentTarget.scrollTop};
        e.currentTarget.setPointerCapture(e.pointerId);
      }} onPointerMove={e=>{if(drag.current)e.currentTarget.scrollTo(drag.current.left+drag.current.x-e.clientX,drag.current.top+drag.current.y-e.clientY);}}
      onLostPointerCapture={()=>{drag.current=null;}}>
      <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} className="block font-sans" role="group" aria-label={diagnosis.process.name}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="#635F58" />
          </marker>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="#A5362C" />
          </marker>
          <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="0" stdDeviation="5" floodColor="#A5362C" floodOpacity="0.45" />
          </filter>
        </defs>

        {lanes.map((lane) => {
          const role = roleOf.get(lane.id) ?? lane.id;
          const color = roleColor(role);
          return (
            <g key={lane.id}>
              <rect x={0} y={lane.top} width={width} height={lane.height} fill={lane.index % 2 ? "#F5F4ED" : "#FFFFFF"} />
              <rect x={0} y={lane.top} width={LABEL_W} height={lane.height} fill={color} fillOpacity={0.07} />
              <rect x={0} y={lane.top} width={4} height={lane.height} fill={color} />
              <circle cx={26} cy={lane.top + lane.height / 2} r={5} fill={color} />
              <text x={40} y={lane.top + lane.height / 2 + 5} fontSize={14} fontWeight={600} fill="#343431">
                {role} · {diagnosis.process.steps.filter(s=>s.actorId===lane.id).length}
              </text>
              <line x1={0} x2={width} y1={lane.top + lane.height} y2={lane.top + lane.height} stroke="#DDDAD1" />
            </g>
          );
        })}

        {flows.map((flow, index) => {
          const a = placed.get(flow.from);
          const b = placed.get(flow.to);
          if (!a || !b) return null;
          const dim = focus && !(focus.has(flow.from) && focus.has(flow.to));
          const points=routeFlow(a,b,flow.isLoopBack,lanes.at(-1)!.top+lanes.at(-1)!.height,index);
          const label=edgeLabel(points);
          const pill = flow.label ? branchCaption(flow.label) : null;
          return <g key={flow.id} opacity={dim || (filter==="Rework loops" && !flow.isLoopBack) ? .18:1}>
            <polyline points={points.map(p=>p.join(",")).join(" ")} fill="none" strokeLinejoin="round" strokeWidth="2" stroke={flow.isLoopBack?"#B43B34":a.lane!==b.lane?"#47789B":"#969DA5"} strokeDasharray={flow.isLoopBack?"6 5":undefined} markerEnd="url(#arrow)"/>
            {pill && <g><title>{flow.label}</title><rect x={label.x-pill.width/2} y={label.y-12} width={pill.width} height={16} rx={8} fill="white" stroke="#DED9D0"/><text x={label.x} y={label.y} textAnchor="middle" fontSize="11">{pill.text}</text></g>}
          </g>;
        })}

        {Array.from(placed.values()).map((p) => {
          const { step } = p;
          const color = roleColor(roleOf.get(step.actorId));
          const lit = focus?.has(step.id) ?? false;
          const dim = focus && !lit;
          const selected = selectedId === step.id;
          const problems = problemCount?.get(step.id) ?? 0;
          const stroke = lit || selected ? "#A5362C" : color;
          const conflicts = diagnosis.contradictions.filter(c=>c.relatedStepIds.includes(step.id) && (!c.resolutionStatus || c.resolutionStatus==="open"));
          const issues=diagnosis.problems.filter(p=>p.relatedStepIds.includes(step.id));
          const badges=<><title>{[step.label,step.waitTime,...issues.map(p=>`#${p.rank} ${p.title}`),...conflicts.map(c=>c.topic)].filter(Boolean).join(" · ")}</title>
            {conflicts.length>0 && <text x={p.x} y={p.y-34} textAnchor="middle" fontSize="12" fill="#985800">⚡ {conflicts.length}</text>}</>;
          const common = {
            "data-node":step.id, tabIndex: onSelect ? 0 : undefined, role: onSelect ? "button" : "group",
            "aria-label": [step.label, roleOf.get(step.actorId), step.waitTime, conflicts.length ? `${conflicts.length} open conflicts` : null].filter(Boolean).join(", "),
            "aria-pressed": onSelect ? selected : undefined,
            onKeyDown:(event:React.KeyboardEvent)=>{if(event.key==="Enter" || event.key===" "){event.preventDefault();onSelect?.(step);}},
            onClick: () => onSelect?.(step),
            style: { cursor: onSelect ? "pointer" : "default" },
            opacity: dim ? 0.3 : 1,
          };
          const tool = toolName[step.tool];

          if (step.type === "start" || step.type === "end") {
            return (
              <g key={step.id} {...common}>{badges}
                <circle cx={p.x} cy={p.y} r={EVENT_R} fill="#fff" stroke={step.type==="start"?"#278052":"#28333B"} strokeWidth={step.type==="end"?3:1.5} />
                {step.type === "end" ? <circle cx={p.x} cy={p.y} r={EVENT_R - 5} fill="none" stroke="#28333B" /> : null}
                {wrapStepLabel(step.label, 18).map((line, i) => (
                  <text key={i} x={p.x} y={p.y + EVENT_R + 16 + i * 14} textAnchor="middle" fontSize={12} fill="#494844">
                    {line}
                  </text>
                ))}
              </g>
            );
          }

          if (step.type === "decision") {
            const s = DIAMOND;
            return (
              <g key={step.id} {...common} filter={lit ? "url(#glow)" : undefined}>{badges}
                <path d={`M${p.x} ${p.y - s} L${p.x + s} ${p.y} L${p.x} ${p.y + s} L${p.x - s} ${p.y}Z`} fill="#FFF8EC" stroke={stroke} strokeWidth={selected || lit ? 3 : 2} />
                <text x={p.x} y={p.y + 5} textAnchor="middle" fontSize={15} fontWeight={700} fill={color}>{step.gatewayKind==="parallel"?"+":"×"}</text>
                {wrapStepLabel(step.label, 22).map((line, i) => (
                  <text key={i} x={p.x} y={p.y + s + 16 + i * 14} textAnchor="middle" fontSize={12} fontWeight={500} fill="#343431">
                    {line}
                  </text>
                ))}
                {problems > 0 ? <Badge x={p.x + s - 4} y={p.y - s + 4} n={issues[0]?.rank ?? problems} /> : null}
              </g>
            );
          }

          const left = p.x - TASK_W / 2;
          const top = p.y - TASK_H / 2;
          const lines = wrapStepLabel(step.label);
          const meta = [(["email","whatsapp","phone"].includes(step.tool)?"✉ ":step.isManual?"✋ ":"⚙ ") + (tool || "Task"), step.waitTime ? `⏱ ${step.waitTime}` : ""].filter(Boolean).join("  ·  ");
          return (
            <g key={step.id} {...common} filter={lit ? "url(#glow)" : undefined}>{badges}
              <rect x={left} y={top} width={TASK_W} height={TASK_H} rx={14} fill="#FFFFFF" stroke={stroke} strokeWidth={selected || lit ? 3 : 1.6} strokeDasharray={step.isManual && !lit && !selected ? "5 4" : undefined} />
              <rect x={left} y={top} width={6} height={TASK_H} rx={3} fill={color} />
              {lines.map((line, i) => (
                <text key={i} x={left + 16} y={top + 22 + i * 16} fontSize={13} fontWeight={600} fill="#343431">
                  {line}
                </text>
              ))}
              {meta ? (
                <text x={left + 16} y={top + TASK_H - 10} fontSize={11} fill={step.waitTime ? "#873A19" : "#635F58"}>
                  {meta}
                </text>
              ) : null}
              {problems > 0 ? <Badge x={left + TASK_W - 6} y={top + 6} n={issues[0]?.rank ?? problems} /> : null}
              {!step.evidence.some(e => e.verified) ? (
                <g>
                  <circle cx={problems > 0 ? left + TASK_W - 28 : left + TASK_W - 6} cy={top + 6} r={9} fill="#885110" stroke="#FFFFFF" strokeWidth={2} />
                  <text x={problems > 0 ? left + TASK_W - 28 : left + TASK_W - 6} y={top + 10} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FFFFFF">?</text>
                </g>
              ) : null}
            </g>
          );
        })}
      </svg>
      </div>
    </div>
  );
}

function Badge({ x, y, n }: { x: number; y: number; n: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={10} fill="#A5362C" stroke="#FFFFFF" strokeWidth={2} />
      <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#FFFFFF">
        #{n}
      </text>
    </g>
  );
}

export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-muted">
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-3.5 w-6 rounded-[5px] border-[1.6px] border-muted bg-white" /> Step
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-3.5 w-6 rounded-[5px] border-[1.6px] border-dashed border-muted bg-white" /> Done by hand
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-3 w-3 rotate-45 border-[1.6px] border-muted bg-[#FFF8EC]" /> Decision
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block w-6 border-t-2 border-dashed border-[#A5362C]" /> Sent back (rework)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#A5362C] text-[10px] font-bold text-white">1</span> Problems at this step
      </span>
      <span className="flex items-center gap-1.5">
        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#885110] text-[10px] font-bold text-white">?</span> Inferred (verify)
      </span>
    </div>
  );
}
