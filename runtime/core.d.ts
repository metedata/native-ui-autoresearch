export interface FrameInput {
  state: string;
  props?: Record<string, unknown>;
  time: number;
}
export interface Surface {
  ready(): Promise<unknown>;
  render(frame: FrameInput): unknown;
  destroy(): void;
}
export type SurfaceFactory = (container: HTMLElement, options?: Record<string, unknown>) => Surface;
export function registerSurface(id: string, factory: SurfaceFactory): () => boolean;
export function mountSurface(container: HTMLElement, options: { surface: string; [key: string]: unknown }): Surface;
