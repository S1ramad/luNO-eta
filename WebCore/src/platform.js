// Bundlers replace this module with the host's platform bridge.
const unavailable = () => { throw new Error("A platform bridge is required"); };
export const KIND = "";
export const system = unavailable;
export const Store = { get: unavailable, set: unavailable };
export const Secret = { get: unavailable, set: unavailable };
export const Credentials = { get: unavailable, set: unavailable };
