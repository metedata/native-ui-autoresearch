/** Compatibility entry point for the original notice-card examples.
 * New app surfaces can use core.js or export their own mount function directly.
 */
import { mountSurface as mountRegisteredSurface, registerSurface } from "./core.js";
import { mountNoticeCard } from "../examples/website/notice-card.js";
export { runtimeVersion, states, defaultSlots, resolveFrame } from "../examples/website/notice-card.js";
export { registerSurface } from "./core.js";
registerSurface("notice-card", mountNoticeCard);
export function mountSurface(container, options = {}) {
  return mountRegisteredSurface(container, { ...options, surface: options.surface || "notice-card" });
}
