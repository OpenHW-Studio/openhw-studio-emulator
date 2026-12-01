// openhw-mcp3008 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { MCP3008Logic } from './logic';
import { Mcp3008UI, Mcp3008ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: MCP3008Logic,
  Logic: MCP3008Logic,
  UI: Mcp3008UI,
  ContextMenu: Mcp3008ContextMenu,
  BOUNDS,
  validation,
};
