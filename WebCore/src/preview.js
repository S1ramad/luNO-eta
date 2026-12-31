// Only the local preview server supplies this configuration.
const local = typeof location !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
export const preview = local && globalThis.LUNETA_PREVIEW?.enabled ? {
  base: location.origin + "/__mock",
  stremioMock: globalThis.LUNETA_PREVIEW.stremioMock === true,
} : null;
