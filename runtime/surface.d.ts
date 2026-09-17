export type NoticeState = "rest" | "hover" | "editing" | "error" | "saved";
export type TimelineCue = { at: number; state: NoticeState; duration?: number };
export type SurfaceOptions = {
  surface?: string; state?: string; fixture?: string;
  theme?: "light" | "dark"; backdrop?: "canvas-a" | "canvas-b" | "canvas-c" | "transparent";
  slots?: Record<string, string>; props?: Record<string, string>;
  timeline?: TimelineCue[]; transition?: { duration: number };
  manageBackdrop?: boolean; interactive?: boolean; dismissible?: boolean; saveOutcome?: "error" | "saved"; styles?: boolean;
};
export interface Surface {
  ready(): Promise<Surface>;
  render(frame: {state: string; props?: Partial<SurfaceOptions>; time: number}): unknown;
  setState(state: string, options?: { slots?: Record<string, string>; transition?: {duration: number} }): unknown;
  setProps(props: Partial<SurfaceOptions>): unknown;
  seek(seconds: number): unknown;
  reset(): unknown;
  element(id: string): HTMLElement;
  snapshot(): Record<string, unknown>;
  captureContext(): {stateId: string; fixture: string; theme: string; interaction: string; backdrop: string; time: number};
  destroy(): void;
}
export function mountSurface(container: HTMLElement, options?: SurfaceOptions): Surface;
export function registerSurface(id: string, factory: (container: HTMLElement, options: SurfaceOptions) => Surface): () => boolean;
export function resolveFrame(model?: Partial<SurfaceOptions>, seconds?: number): Readonly<{ state: string; seconds: number; progress: number; contentOpacity: number; contentOffset: number }>;
export const runtimeVersion: string;
export const states: ReadonlyArray<NoticeState>;
export const defaultSlots: Readonly<Record<string,string>>;
