/** Optional surface registry. No app, state, renderer or animation assumptions. */
const factories = new Map();

export function registerSurface(id, factory) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(id)) throw new Error("Invalid surface ID");
  if (typeof factory !== "function" || factories.has(id)) throw new Error("Surface factory must be unique and callable");
  factories.set(id, factory);
  return () => factories.delete(id);
}

/** The factory owns rendering; every frame must derive from explicit inputs. */
export function mountSurface(container, options = {}) {
  if (!container?.ownerDocument) throw new TypeError("mountSurface requires a DOM container");
  const factory = factories.get(options.surface);
  if (!factory) throw new Error(`Unsupported surface: ${options.surface}`);
  const surface = factory(container, options);
  for (const method of ["ready", "render", "destroy"]) {
    if (typeof surface?.[method] !== "function") {
      surface?.destroy?.();
      throw new Error(`Surface ${options.surface} is missing ${method}()`);
    }
  }
  return surface;
}
