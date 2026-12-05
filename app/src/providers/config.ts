import type {
  AppConfig,
  AskBefore,
  AtmosphereConfig,
  AtmosphereMode,
  ChatWidth,
  ModelInfo,
  ToolsConfig,
} from './types'

/**
 * Returns `base` with `patch` applied, preserving every unrelated section
 * (provider, skills, grants, chat, workspace). Settings surfaces call this
 * before config_set so saving one section never wipes the others.
 */
export function mergeConfig(base: AppConfig | null, patch: AppConfig): AppConfig {
  return { ...(base ?? {}), ...patch }
}

export const CHAT_WIDTHS: Array<{ id: ChatWidth; label: string }> = [
  { id: 'narrow', label: 'Narrow' },
  { id: 'default', label: 'Default' },
  { id: 'wide', label: 'Wide' },
  { id: 'full', label: 'Full' },
]

export const widthOf = (config: AppConfig | null | undefined): ChatWidth =>
  config?.chat?.width ?? 'default'

/** The width setting as stored: 'default' stays explicit so Reset is a real action. */
export function withChatWidth(config: AppConfig | null, width: ChatWidth): AppConfig {
  return mergeConfig(config, { chat: { ...(config?.chat ?? {}), width } })
}

export function withWorkspace(config: AppConfig | null, workspace: string): AppConfig {
  const trimmed = workspace.trim()
  return mergeConfig(config, { workspace: trimmed || undefined })
}

export type Tools = Required<ToolsConfig>

const ASK_BEFORE: AskBefore[] = ['changes', 'commands', 'never']

/** The "Ask before" choices, in the order Settings shows them. */
export const ASK_BEFORE_OPTIONS: Array<{ id: AskBefore; label: string }> = [
  { id: 'changes', label: 'Commands and file changes' },
  { id: 'commands', label: 'Commands only' },
  { id: 'never', label: 'Never' },
]

/**
 * The tool switches with every default filled in. Mirrors the broker's
 * `Policy` (tools.rs): an absent switch is on, and a value that is present but
 * not exactly the schema counts as off — as does a section that is not an
 * object — so a hand-edited config never shows the model a tool the broker
 * refuses.
 */
export function toolsOf(config: AppConfig | null | undefined): Tools {
  const tools = config?.tools
  // A section that is not an object is a hand-edited mistake: nothing runs.
  const broken = tools != null && typeof tools !== 'object'
  const off = (value: unknown) => broken || (!absent(value) && value !== true)
  return {
    network: !off(tools?.network),
    files: broken || (!absent(tools?.files) && tools?.files !== 'write') ? 'read' : 'write',
    shell: !off(tools?.shell),
    askBefore: isOneOf(ASK_BEFORE, tools?.askBefore, 'changes'),
  }
}

/** Absent and null both keep the default; the broker reads them the same way. */
const absent = (value: unknown) => value === undefined || value === null

export function withTools(
  config: AppConfig | null | undefined,
  patch: Partial<ToolsConfig>,
): AppConfig {
  return mergeConfig(config ?? null, { tools: { ...(config?.tools ?? {}), ...patch } })
}

/** The atmosphere mode as stored: absent = 'auto' (the model may suggest). */
export const atmosphereOf = (config: AppConfig | null | undefined): AtmosphereMode =>
  config?.atmosphere?.mode ?? 'auto'

export function withAtmosphere(
  config: AppConfig | null,
  patch: Partial<AtmosphereConfig>,
): AppConfig {
  return mergeConfig(config, { atmosphere: { ...(config?.atmosphere ?? {}), ...patch } })
}

/**
 * The model Settings holds after a discovery: the one already chosen while
 * the endpoint still lists it, otherwise the first model its provider is
 * known to serve, otherwise the first one listed. A model the endpoint did
 * not list is not one it serves — kept, it left the dropdown showing the new
 * model while Save wrote the old one back.
 */
export function modelAfterDiscovery(
  list: ModelInfo[],
  current: string,
  preferred: ModelInfo[] = [],
): string {
  if (list.some((m) => m.id === current)) return current
  return preferred.find((p) => list.some((m) => m.id === p.id))?.id ?? list[0]?.id ?? ''
}

const isOneOf = <T extends string>(allowed: T[], value: T | undefined, fallback: T): T =>
  value !== undefined && allowed.includes(value) ? value : fallback
