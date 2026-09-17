import { mountSurface } from "../../runtime/surface.js";
export const duration = 8;
export const timeline = Object.freeze([{at:0,state:"rest"},{at:1.5,state:"hover",duration:.25},{at:3,state:"editing",duration:.25},{at:5,state:"error",duration:.25},{at:6.5,state:"saved",duration:.3}]);
/** Presentation transforms stay outside the faithful component's layout. */
export function choreographyAt(seconds) {
 if (!Number.isFinite(seconds) || seconds < 0) throw new Error("Invalid video time");
 const t = Math.min(seconds,duration), reveal = Math.min(1,t/.65), exit = Math.min(1,Math.max(0,(duration-t)/.5));
 const ease = 1 - (1-reveal)**3;
 return { opacity: Math.min(ease,exit), y: (1-ease)*30, scale: .96 + .04*ease };
}
export async function mountComposition(container, options = {}) {
 container.parentElement.classList.add("nui-backdrop"); container.parentElement.dataset.nuiBackdrop="canvas-a";
 const surface = mountSurface(container, { surface:"notice-card", state:"rest", timeline, fixture:"launch-demo", theme:options.theme || "light", backdrop:"canvas-a", interactive:false });
 await surface.ready();
 const frame = surface.element("surface-frame");
 const seek = seconds => { const presentation=choreographyAt(seconds); surface.seek(seconds); frame.style.opacity=String(presentation.opacity); frame.style.transform="translateY("+presentation.y+"px) scale("+presentation.scale+")"; return {time:seconds,presentation,surface:surface.snapshot()}; };
 const composition = { duration, surface, seek, reset:()=>seek(0), ready:()=>surface.ready(), destroy:()=>surface.destroy() };
 seek(0); return composition;
}
