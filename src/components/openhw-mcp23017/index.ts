// openhw-mcp23017 — component v2 registry record (worker-safe).
import manifest from './manifest.json';
import { MCP23017Logic } from './logic';
import { Mcp23017UI, Mcp23017ContextMenu, BOUNDS } from './ui';
import { validation } from './validation';

export default {
  manifest,
  LogicClass: MCP23017Logic,
  Logic: MCP23017Logic,
  UI: Mcp23017UI,
  ContextMenu: Mcp23017ContextMenu,
  BOUNDS,
  validation,
};
