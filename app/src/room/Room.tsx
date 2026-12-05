import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { invoke } from '@tauri-apps/api/core'
import { createRoomStore } from './store'
import { createTokenBatcher } from './stream'
import { clockLine } from './clock'
import {
  WINDOW_INITIAL,
  WINDOW_STEP,
  anchorOnUnfollow,
  distanceToBottom,
  hasMoreHistory,
  prependShift,
  shouldFollow,
  shouldLoadMore,
  visibleWindow,
} from './scroll-model'
import { lastAppliedUpdate } from '../update/update'
import BlockView from './BlockView'
import Composer from './Composer'
import FindPanel from './FindPanel'
import Settings from '../settings/Settings'
import {
  cancelStream,
  loadConfig,
  loadDefaultWorkspace,
  saveConfig,
  streamChat,
} from '../providers/client'
import { resolveSpec } from '../providers/auth'
import {
  afterRound,
  createToolSession,
  MAX_TOOL_ROUNDS,
  nextRoundMessages,
  refusedTools,
  type Approval,
  type BrokerResult,
} from '../providers/toolLoop'
import { toolsFor, type ToolSchema } from '../providers/tools'
import { atmosphereOf, toolsOf, widthOf, withAtmosphere } from '../providers/config'
import { applyMode, modeFor } from '../providers/modes'
import {
  atmosphereDirective,
  atmosphereLine,
  toolPrompt,
  workspaceLine,
} from './prompt'
import { approvalPreview } from './approval'
import { roomHistory, traceArguments } from './history'
import type {
  AppConfig,
  AtmosphereConfig,
  ChatMessage,
  ProviderSpec,
} from '../providers/types'
import type { BuiPayload } from '../bui/schema'
import { extractBui } from '../bui/extract'
import { liveSuggestion } from '../atmosphere/detect'
import { resolve, ATMOSPHERES } from '../atmosphere/registry'
import { atmosphere } from '../atmosphere/runtime'
import { CATALOG } from '../skills/catalog'
import { skills } from '../skills/runtime'
import { startSubAgent, type AgentRun } from '../skills/agent'
import type { Manifest } from '../skills/types'
import CommandPalette, { type CommandId } from '../command/CommandPalette'

const DEMO =
  'Here is the comparison. Context is the first axis: Aurelia 3 reaches 1M tokens, ' +
  'Kestrel 2 sits at 256K, and Lantern 1.5 at 128K. Price follows context in this case — ' +
  'Lantern is the cheapest per million tokens and also the fastest to first token. ' +
  'If your work is long-document reasoning, Aurelia pays for itself; if it is high-volume ' +
  'chat, Lantern wins on both axes. The table below is live: sort it, filter it, pin it.'

const TABLE: BuiPayload = {
  v: 1,
  blocks: [
    {
      type: 'table',
      columns: ['Model', 'Context', 'Price / 1M', 'TTFT'],
      rows: [
        ['Aurelia 3', '1M', '$2.40', '210 ms'],
        ['Kestrel 2', '256K', '$0.90', '95 ms'],
        ['Lantern 1.5', '128K', '$0.35', '48 ms'],
      ],
    },
  ],
}

const CHART: BuiPayload = {
  v: 1,
  blocks: [
    {
      type: 'chart',
      chart: 'bar',
      title: 'Price per 1M tokens',
      unit: 'USD',
      categories: ['Aurelia 3', 'Kestrel 2', 'Lantern 1.5'],
      series: [{ name: 'Price', points: [2.4, 0.9, 0.35] }],
    },
  ],
}

const SYSTEM = [
  'You are BELEN, a chat interface. Answer in prose.',
  'When a comparison, metric, code sample, form, timeline or chart would be clearer as a component, include exactly one fenced block:',
  '```bui',
  '{"v":1,"blocks":[{"type":"table","columns":["Model","Context"],"rows":[["A","1M"]]}]}',
  '```',
  'To propose a chart, use a chart block: {"type":"chart","chart":"bar|line|area|pie|donut","title":"Price per 1M","unit":"USD","categories":["A","B"],"series":[{"name":"price","points":[2.4,0.9]}]} — every series carries exactly one number per category. Use bar for comparing magnitudes, line or area for a trend over ordered categories, pie or donut for shares of a whole.',
  'Allowed block types: text, table, code, metric, form, timeline, worker, chart. Keep all prose outside the fence. Never emit HTML.',
].join('\n')

export default function Room() {
  const store = createRoomStore()
  const {
    room,
    append,
    appendText,
    addToolCall,
    setText,
    setMeta,
    appendOutput,
    setActive,
    togglePin,
    fork,
  } = store
  const [visibleCount, setVisibleCount] = createSignal(WINDOW_INITIAL)
  /** True while the transcript follows new content; false while reading history. */
  const [following, setFollowing] = createSignal(true)
  /** Frozen oldest visible index while reading history; 0 when following. */
  const [anchor, setAnchor] = createSignal(0)
  const [config, setConfig] = createSignal<AppConfig | null>(null)
  /** The workspace when none is chosen in Settings: the user's home folder. */
  const [defaultWorkspace, setDefaultWorkspace] = createSignal('')
  const [settingsOpen, setSettingsOpen] = createSignal(false)
  const [settingsTab, setSettingsTab] = createSignal<'provider' | 'chat' | 'skills' | 'about'>(
    'provider',
  )
  const [paletteOpen, setPaletteOpen] = createSignal(false)
  const [findOpen, setFindOpen] = createSignal(false)
  /** The match the find pane points at, tinted while it does. */
  const [hitId, setHitId] = createSignal<string | null>(null)
  /** What the find pane last asked; reopened, it resumes there. */
  let findQuery = ''
  const runs = new Map<string, AgentRun>()
  let scroller: HTMLDivElement | undefined
  let composerInput: HTMLTextAreaElement | undefined
  let contentEl: HTMLDivElement | undefined
  let observer: ResizeObserver | undefined
  let streamTimer: number | undefined
  let artifactTimer: number | undefined
  let saveTimer: number | undefined
  let streaming = false
  let perfMode = false
  /** Bumped on every stop/new send; stale stream callbacks drop themselves. */
  let runSeq = 0
  let liveStreamId = ''
  let liveSession: ReturnType<typeof createToolSession> | null = null
  /** Gated calls waiting for the user in the live run, by call id. */
  let liveApprovals: Map<string, (decision: Approval) => void> | null = null
  /** `provider:model` whose server refused the tool table this session. */
  let toolsRefusedFor = ''

  /** A tool block in one of these states belongs to a run that is still going. */
  const IN_FLIGHT = new Set(['queued', 'running', 'awaiting'])

  /** How long a round's `done` may trail the end of its stream before the run
   *  is written off as ended without one. */
  const DONE_GRACE_MS = 250
  /** Blocks kept above a block the find pane lands on. Two is enough to read
   *  it in context, and few enough to fit on screen — blocks out of view are
   *  only estimated until they lay out (see `jumpToBlock`). */
  const JUMP_CONTEXT = 2
  /** Where the landed block sits below the top of the transcript, in px. Low
   *  enough that even two one-line blocks above it leave the scroller clear
   *  of the zone where it asks for older blocks. */
  const JUMP_LEAD = 96

  const chatWidth = () => widthOf(config())

  const pinToBottom = () => {
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }

  /** Open-room, import, new-room: land on the newest message and resume following. */
  const resetScroll = () => {
    setFollowing(true)
    setAnchor(0)
    setVisibleCount(WINDOW_INITIAL)
    queueMicrotask(pinToBottom)
  }

  const scheduleSave = () => {
    if (perfMode) return
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      const json = JSON.stringify(store.snapshot())
      void invoke('room_save', { roomId: room.id, json }).catch(() => {})
    }, 500)
  }

  // Run before the updater restarts the process — the debounced save would
  // otherwise never fire.
  const flushSave = () => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    if (perfMode) return
    const json = JSON.stringify(store.snapshot())
    void invoke('room_save', { roomId: room.id, json }).catch(() => {})
  }

  const applyTheme = (theme: 'light' | 'dark') => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('belen-theme', theme)
  }

  const toggleTheme = () => {
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
    applyTheme(current === 'light' ? 'dark' : 'light')
  }

  /** Close the find pane. The transcript is taller again, so a room that was
   *  following stays on its newest message. */
  const dismissFind = () => {
    setFindOpen(false)
    queueMicrotask(() => {
      if (following()) pinToBottom()
    })
  }

  // In the capture phase, so that it runs before an open layer's own key
  // handler. In the bubbling phase the palette closed itself first, and this
  // handler, finding nothing open, stopped the stream as well.
  const onGlobalKey = (e: KeyboardEvent) => {
    if (e.isComposing) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      if (findOpen()) dismissFind()
      setPaletteOpen((open) => !open)
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !settingsOpen()) {
      e.preventDefault()
      setPaletteOpen(false)
      setFindOpen(true)
      return
    }
    if (e.key !== 'Escape') return
    // Claimed here, whatever happens next: an `Escape` that reaches a text
    // field un-prevented is handed back by WebKit as keydown after keydown —
    // three unclaimed presses logged 143 — and every later one finds the
    // layer that took the first already gone.
    e.preventDefault()
    // The palette and Settings take `Escape` themselves and dismiss their own
    // layer. The find pane is dismissed here, and the hand goes back to the
    // composer. With nothing open, the stream stops.
    if (settingsOpen() || paletteOpen()) return
    if (findOpen()) {
      dismissFind()
      composerInput?.focus()
      return
    }
    stopStream()
  }

  // One live atmosphere suggestion per reply: the fence's leading block,
  // detected while tokens stream so the room re-dresses before the reply ends.
  let liveSuggested = false

  const suggestFromStream = (text: string) => {
    if (liveSuggested) return
    const name = liveSuggestion(text)
    if (!name) return
    liveSuggested = true
    suggestAtmosphere(name).catch((e) =>
      append('system', `Atmosphere check failed: ${String(e)}`),
    )
  }

  const suggestAtmosphere = async (name: string) => {
    const before = atmosphere.currentName()
    await atmosphere.candidate(name)
    const after = atmosphere.currentName()
    if (after === before) return
    const label = after ? (resolve(after)?.label ?? after) : 'Base'
    append(
      'system',
      `Atmosphere: ${label} — suggested by the reply. Pin it: ⌘K → "Pin this feel". Stop adapting: ⌘K → "Stop adapting".`,
    )
    scheduleSave()
  }

  /** Provenance: a block keeps the atmosphere it was born in. */
  const stamp = () => {
    const name = atmosphere.currentName()
    return name ? { meta: { atmosphere: name } } : {}
  }

  const batcher = createTokenBatcher((delta) => {
    if (!room.activeId) return
    appendText(room.activeId, delta)
    suggestFromStream(room.byId[room.activeId]?.text ?? '')
  })

  const stopStream = () => {
    if (streamTimer) {
      clearInterval(streamTimer)
      streamTimer = undefined
    }
    if (artifactTimer) {
      clearInterval(artifactTimer)
      artifactTimer = undefined
    }
    streaming = false
    runSeq++
    liveSession?.cancel()
    liveSession = null
    liveApprovals = null
    const sid = liveStreamId
    liveStreamId = ''
    // Abort the HTTP stream in Rust; late events are dropped via runSeq.
    if (sid) void cancelStream(sid).catch(() => {})
    // Keep whatever the last frame received; flush while the block is still
    // active, or the activeId guard below would drop it.
    batcher.flush()
    if (room.activeId) setActive(null)
    scheduleSave()
  }

  const systemPrompt = () => {
    const extra = skills
      .installed()
      .filter((m) => m.kind === 'skill' && m.instructions)
      .map((m) => m.instructions as string)
    return [SYSTEM, ...extra].join('\n\n')
  }

  /**
   * One assistant turn. When the provider supports tools and the user has
   * switched at least one class on, streamed tool calls are validated,
   * dispatched through the Rust broker, and answered with structured results
   * (matched by call id), then a follow-up round lets the model speak. Bounded
   * by MAX_TOOL_ROUNDS.
   */
  const streamReal = async () => {
    const provider = config()?.provider
    if (!provider) return

    // resolveSpec can fail (expired OAuth, missing key) — surface it like any
    // provider error instead of leaking an unhandled rejection.
    let spec: ProviderSpec
    try {
      spec = await resolveSpec(provider)
    } catch (e) {
      append('system', `Provider error: ${String(e)}`)
      stopStream()
      return
    }
    // The mounted atmosphere's mode rides this send: knobs on the spec, the
    // model where the provider's own goes. In-flight streams keep their mode.
    const mode = modeFor(atmosphere.currentName(), provider)
    spec = applyMode(spec, mode)
    const model = mode?.model ?? provider.model
    const seq = ++runSeq
    const alive = () => seq === runSeq
    const streamId = `stream-${seq}-${Date.now()}`

    const workspace = config()?.workspace
    // What the model is shown follows the switches; the broker re-checks them.
    // A model whose server refused the tool table this session is asked without it.
    const toolKey = `${provider.id}:${model}`
    const tools = toolsRefusedFor === toolKey ? [] : toolsFor(config(), provider.kind)
    const withTools = tools.length > 0
    // The calls come back too: fed prose alone, a small model learned to
    // announce a command and then answer out of nowhere — and to stop calling.
    const base = roomHistory(room)
    const system = [
      // Per send: "now" must belong to the message it rides with.
      clockLine(),
      // With no folder chosen, the broker works in the home folder.
      withTools ? workspaceLine(workspace || defaultWorkspace()) : '',
      // Adaptation: how to suggest, and the tone while one is mounted.
      atmosphereDirective(atmosphereOf(config()) === 'auto'),
      atmosphereLine(atmosphere.currentName()),
      [systemPrompt(), toolPrompt(config(), tools)].filter(Boolean).join(' '),
    ]
      .filter(Boolean)
      .join('\n\n')

    const id = append('assistant', '', stamp())
    liveSuggested = false
    setActive(id)
    streaming = true

    // call id → transcript block, so tool activity surfaces in the room.
    const toolBlocks = new Map<string, string>()
    // Gated calls waiting for the user: call id → where the decision goes.
    const approvals = new Map<string, (decision: Approval) => void>()
    const session = withTools
      ? createToolSession(
          (name, argsJson, callId, approved) =>
            invoke<BrokerResult>('tool_exec', {
              workspaceRoot: workspace,
              name,
              callId,
              argsJson,
              streamId,
              approved,
            }),
          {
            onCallStart: (callId, summary) => {
              const blockId = toolBlocks.get(callId)
              if (!blockId) return
              setMeta(blockId, 'label', summary)
              setMeta(blockId, 'status', 'running')
            },
            onCallDone: (callId, status, preview, ms) => {
              const blockId = toolBlocks.get(callId)
              if (!blockId) return
              setMeta(blockId, 'status', status)
              setMeta(blockId, 'output', preview)
              setMeta(blockId, 'ms', `${ms} ms`)
              scheduleSave()
            },
            requestApproval: (callId, name, args) =>
              new Promise<Approval>((resolve) => {
                const blockId = toolBlocks.get(callId)
                if (!blockId) {
                  resolve('deny')
                  return
                }
                approvals.set(callId, (decision) => {
                  approvals.delete(callId)
                  if (decision !== 'deny') setMeta(blockId, 'status', 'running')
                  resolve(decision)
                })
                setMeta(blockId, 'preview', approvalPreview(name, args))
                setMeta(blockId, 'status', 'awaiting')
                scheduleSave()
              }),
          },
          toolsOf(config()).askBefore,
        )
      : null
    liveSession = session
    liveApprovals = approvals
    liveStreamId = streamId

    const doneRounds = new Set<number>()
    let rounds = 0
    // What the current round was sent; each tool round appends its exchange.
    // (runRound's own `messages` is the argument it is given from here.)
    let sent = base

    const onDone = async (blockId: string) => {
      batcher.flush()
      const streamedText = room.byId[blockId]?.text ?? ''
      const extracted = extractBui(streamedText)
      if (extracted) {
        setText(blockId, extracted.prose)
        append('artifact', '', { component: extracted.payload, ...stamp() })
      }
      if (!alive()) return
      if (!session) {
        stopStream()
        return
      }
      // Tools — approvals included — finish before the round is judged.
      await session.pending
      if (!alive()) return
      const round = session.takeRound()
      if (afterRound(round, rounds) !== 'again') {
        if (round.calls.length > 0) {
          append('system', `Paused after ${MAX_TOOL_ROUNDS} tool rounds.`)
        }
        stopStream()
        return
      }
      sent = nextRoundMessages(sent, extracted ? extracted.prose : streamedText, round)
      const nextId = append('assistant', '', stamp())
      setActive(nextId)
      await runRound(sent, nextId)
    }

    /**
     * One round. Resolves `'refused'` when the server turned the tool table
     * away before reading a token; the caller then asks once more without it.
     */
    const runRound = async (
      messages: ChatMessage[],
      blockId: string,
      roundTools: ToolSchema[] = tools,
    ): Promise<'refused' | undefined> => {
      rounds++
      const thisRound = rounds
      let refused = false
      await streamChat(
        spec,
        model,
        messages,
        system,
        (event) => {
          if (!alive()) return
          if (event.type === 'token') {
            batcher.push(event.text)
          } else if (event.type === 'toolCall') {
            // Kept on the answer's block: a later send replays the call and
            // what came back, the way this run does.
            addToolCall(blockId, {
              id: event.callId,
              name: event.name,
              arguments: traceArguments(event.arguments),
            })
            const toolBlockId = append('tool', '', {
              meta: { status: 'queued', callId: event.callId, name: event.name },
            })
            toolBlocks.set(event.callId, toolBlockId)
            void session?.handle(event)
          } else if (event.type === 'done') {
            if (doneRounds.has(thisRound)) return
            doneRounds.add(thisRound)
            void onDone(blockId)
          } else if (event.type === 'error') {
            batcher.flush()
            if (roundTools.length > 0 && refusedTools(event.message)) {
              refused = true
              return
            }
            append('system', `Provider error: ${event.message}`)
            stopStream()
          }
        },
        roundTools,
        streamId,
      )
      return refused ? 'refused' : undefined
    }

    try {
      // A server that refuses the tool table gets the same round once more
      // without it, and nothing with tools for the rest of the session.
      if ((await runRound(base, id)) === 'refused' && alive()) {
        toolsRefusedFor = toolKey
        append(
          'system',
          "The model's server refused the tools, so this answer runs without them.",
        )
        await runRound(base, id, [])
      }
      // A round ending is not the run ending. When the model called tools,
      // `onDone` is still waiting on them and starts the next round itself.
      // Stopping here unconditionally, as this used to, ended the run before
      // that round could begin — the tool result never reached the model.
      // Only a stream that ended without reporting it is stopped from here.
      await new Promise<void>((resolve) => window.setTimeout(resolve, DONE_GRACE_MS))
      if (alive() && streaming && doneRounds.size === 0) stopStream()
    } catch (e) {
      batcher.flush()
      if (alive()) {
        append('system', `Provider error: ${String(e)}`)
        stopStream()
      }
    }
  }

  /** The demo's stand-in for a model-proposed component, typed out like a stream. */
  const streamArtifact = (payload: BuiPayload) => {
    const artifactId = append('artifact', '', stamp())
    const json = JSON.stringify(payload)
    let i = 0
    artifactTimer = window.setInterval(() => {
      if (i >= json.length) {
        if (artifactTimer) clearInterval(artifactTimer)
        artifactTimer = undefined
        return
      }
      appendText(artifactId, json.slice(i, i + 24))
      i += 24
    }, 22)
  }

  const streamDemo = () => {
    const id = append('assistant', '', stamp())
    setActive(id)
    const words = DEMO.split(/(?<= )/)
    let i = 0
    streamTimer = window.setInterval(() => {
      if (i >= words.length) {
        stopStream()
        return
      }
      batcher.push(words[i++])
    }, 22)
  }

  const runAgent = async (manifest: Manifest, input: string) => {
    const provider = config()?.provider
    if (!provider) {
      append('system', 'Configure a provider before running a sub-agent.')
      return
    }

    let spec: ProviderSpec
    try {
      spec = await resolveSpec(provider)
    } catch (e) {
      append('system', `Provider error: ${String(e)}`)
      return
    }
    const workerId = append('worker', manifest.name, {
      meta: { status: 'running', output: '' },
    })

    const run = startSubAgent({
      manifest,
      input,
      // Recent turns ahead of the command, so agents like critic can see the
      // answer they are reviewing. The command itself is re-sent as the input.
      context: roomHistory(room).slice(0, -1),
      model: provider.model,
      spec,
      handlers: {
        onToken: (text) => appendOutput(workerId, text),
        onStatus: (status, detail) =>
          setMeta(workerId, 'status', detail ? `${status}: ${detail}` : status),
      },
    })
    runs.set(workerId, run)
    await run.finished
    runs.delete(workerId)
    scheduleSave()
  }

  const cancelAgent = (id: string) => {
    runs.get(id)?.cancel()
    setMeta(id, 'status', 'cancelled')
    scheduleSave()
  }

  /** The user's answer to a tool call waiting in the room. */
  const decide = (callId: string, decision: Approval) => {
    liveApprovals?.get(callId)?.(decision)
  }

  const send = (text: string) => {
    stopStream()

    if (/^\/new\s*$/i.test(text)) {
      store.clear()
      resetScroll()
      scheduleSave()
      return
    }

    const command = text.match(/^\/([a-z0-9-]+)\s+([\s\S]+)$/i)
    if (command) {
      const manifest = skills
        .installed()
        .find((m) => m.id === command[1].toLowerCase() && m.kind === 'sub-agent')
      if (manifest) {
        append('user', text, stamp())
        void runAgent(manifest, command[2])
        return
      }
    }

    append('user', text, stamp())
    scheduleSave()

    if (config()?.provider) {
      void streamReal()
    } else {
      // Only the demo has no model to propose a component, so only the demo
      // types a canned one. With a provider it arrived whatever she answered.
      if (/chart|graph|trend|price|plot|visual/i.test(text)) {
        streamArtifact(CHART)
      } else if (/compare/i.test(text)) {
        streamArtifact(TABLE)
      }
      streamDemo()
    }
  }

  const pin = (id: string) => {
    togglePin(id)
    scheduleSave()
  }

  const forkBlock = (id: string) => {
    fork(id)
    scheduleSave()
  }

  const toMarkdown = () => {
    const lines: string[] = [`# ${room.title}`, '']
    for (const id of room.order) {
      const block = room.byId[id]
      if (!block) continue
      if (block.kind === 'user') lines.push('## You', '', block.text ?? '', '')
      else if (block.kind === 'assistant') lines.push('## BELEN', '', block.text ?? '', '')
      else if (block.kind === 'worker')
        lines.push(
          `### ${block.text ?? 'Worker'} — ${block.meta?.status ?? ''}`,
          '',
          block.meta?.output ?? '',
          '',
        )
      else if (block.kind === 'artifact')
        lines.push('```json', JSON.stringify(block.component ?? block.text, null, 2), '```', '')
      else if (block.kind === 'system') lines.push(`> ${block.text ?? ''}`, '')
    }
    return lines.join('\n')
  }

  const exportRoom = async (kind: 'md' | 'json') => {
    const contents =
      kind === 'md' ? toMarkdown() : JSON.stringify(store.snapshot(), null, 2)
    const name = kind === 'md' ? 'belen-room.md' : 'belen-room.json'
    try {
      const path = await invoke<string>('export_file', { name, contents })
      const file = path.split(/[\\/]/).pop() ?? path
      append('system', `Exported ${file} → data/exports`)
      scheduleSave()
    } catch (e) {
      append('system', `Export failed: ${String(e)}`)
    }
  }

  const importRoom = (json: string) => {
    try {
      const parsed = JSON.parse(json)
      if (!Array.isArray(parsed?.order) || !parsed?.byId) {
        throw new Error('not a BELEN room')
      }
      store.hydrate(parsed)
      resetScroll()
      scheduleSave()
      append('system', 'Room imported.')
    } catch (e) {
      append('system', `Import failed: ${String(e)}`)
    }
  }

  const handleCommand = (id: CommandId) => {
    switch (id) {
      case 'settings':
        setSettingsTab('provider')
        setSettingsOpen(true)
        break
      case 'skills':
        setSettingsTab('skills')
        setSettingsOpen(true)
        break
      case 'update':
        setSettingsTab('about')
        setSettingsOpen(true)
        break
      case 'find':
        setFindOpen(true)
        break
      case 'export-md':
        void exportRoom('md')
        break
      case 'export-json':
        void exportRoom('json')
        break
      case 'new-room':
        stopStream()
        store.clear()
        resetScroll()
        scheduleSave()
        break
      case 'theme':
        toggleTheme()
        break
      case 'pin-atmosphere': {
        const current = atmosphere.currentName()
        if (current) void setAtmosphereConfig({ mode: 'pinned', pinned: current })
        break
      }
      case 'stop-atmosphere':
        void setAtmosphereConfig({ mode: 'off' })
        break
      default:
        break
    }
  }

  /** Persist an atmosphere choice; the sync effect drives the service. */
  const setAtmosphereConfig = async (patch: Partial<AtmosphereConfig>) => {
    const next = withAtmosphere(config(), patch)
    setConfig(next)
    await saveConfig(next)
  }

  // Config → service: a choice in Settings or the palette reaches the mount
  // here, and a saved mode is restored on load.
  createEffect(() => {
    const atmo = config()?.atmosphere
    void atmosphere.setMode(atmo?.mode ?? 'auto', atmo?.pinned)
  })

  // Follow streamed text and late layout changes while the user is at the
  // bottom. The effect tracks content growth (new blocks, token appends into
  // the active or last block, worker output); the ResizeObserver catches
  // everything height-related that happens after render (components, images,
  // expanded details).
  createEffect(() => {
    void room.order.length
    const activeId = room.activeId
    if (activeId) void room.byId[activeId]?.text?.length
    if (activeId) void room.byId[activeId]?.meta?.output?.length
    const lastId = room.order[room.order.length - 1]
    if (lastId) {
      void room.byId[lastId]?.text?.length
      void room.byId[lastId]?.meta?.output?.length
    }
    if (!following()) return
    queueMicrotask(pinToBottom)
  })

  const onScroll = () => {
    if (!scroller) return
    const el = scroller
    const distance = distanceToBottom(el.scrollTop, el.scrollHeight, el.clientHeight)
    const next = shouldFollow(distance)
    if (next !== following()) {
      setFollowing(next)
      if (next) {
        setAnchor(0)
      } else {
        // Freeze the window so appended blocks never shift the reader's view.
        setAnchor(anchorOnUnfollow(room.order.length, visibleCount()))
      }
    }

    if (!following() && shouldLoadMore(el.scrollTop) && hasMoreHistory(anchor())) {
      const before = el.scrollHeight
      const start = Math.max(0, anchor() - WINDOW_STEP)
      if (start === anchor()) return
      setAnchor(start)
      setVisibleCount((v) => v + WINDOW_STEP)
      queueMicrotask(() => {
        if (scroller) scroller.scrollTop += prependShift(before, scroller.scrollHeight)
      })
    }
  }

  const jumpToLatest = () => {
    setFollowing(true)
    setAnchor(0)
    pinToBottom()
  }

  /** Land the room on a block, however far up it sits: the reading window
   *  starts two blocks above it, and the block settles just below the top of
   *  the transcript with that much context above. Older blocks load as they
   *  do on any scroll up. */
  const jumpToBlock = (id: string) => {
    const index = room.order.indexOf(id)
    if (index < 0) return
    setFollowing(false)
    setAnchor(Math.max(0, index - JUMP_CONTEXT))
    setHitId(id)
    const land = () => {
      const el = contentEl?.querySelector<HTMLElement>(`[data-b-id="${CSS.escape(id)}"]`)
      const box = scroller
      if (!el || !box) return
      const top =
        el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
      box.scrollTop = top - JUMP_LEAD
    }
    // After the render flush, when the block is in the document; then once
    // more after the frame has laid out, when the blocks above it have their
    // real height instead of an estimate.
    queueMicrotask(land)
    requestAnimationFrame(() => window.setTimeout(land, 0))
  }

  onCleanup(() => {
    if (streamTimer) clearInterval(streamTimer)
    if (artifactTimer) clearInterval(artifactTimer)
    if (saveTimer) clearTimeout(saveTimer)
    observer?.disconnect()
    window.removeEventListener('keydown', onGlobalKey, true)
    if (!perfMode) {
      const json = JSON.stringify(store.snapshot())
      void invoke('room_save', { roomId: room.id, json }).catch(() => {})
    }
  })

  onMount(async () => {
    try {
      const loaded = await loadConfig()
      setConfig(loaded)
      if (!loaded.provider) setSettingsOpen(true)

      // Before anyone has chosen skills, every built-in one is hers.
      await skills.restore(loaded.skills, loaded.grants, CATALOG)
    } catch {
      /* first run */
    }

    const savedTheme = localStorage.getItem('belen-theme')
    applyTheme(
      savedTheme === 'light' || savedTheme === 'dark'
        ? savedTheme
        : matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark',
    )

    perfMode = await invoke<boolean>('perf_mode').catch(() => false)
    void loadDefaultWorkspace().then(
      (home) => setDefaultWorkspace(home),
      () => {},
    )

    if (!perfMode) {
      try {
        const savedRoom = await invoke<string | null>('room_load', { roomId: 'room-1' })
        if (savedRoom) {
          const parsed = JSON.parse(savedRoom)
          if (Array.isArray(parsed?.order) && parsed?.byId) {
            store.hydrate(parsed)
            // A run never survives a restart: a tool caught mid-flight, or
            // still waiting for an answer, was cut off rather than finished.
            for (const id of room.order) {
              const block = room.byId[id]
              if (block?.kind === 'tool' && block.meta?.status && IN_FLIGHT.has(block.meta.status)) {
                setMeta(id, 'status', 'interrupted')
              }
            }
            resetScroll()
          }
        }
      } catch {
        /* no database yet */
      }

      // After the restore, not before it: the restore replaces the room, and
      // the confirmation of an update belongs to the room it comes back to.
      try {
        const applied = await lastAppliedUpdate()
        if (applied) {
          append('system', `BELEN ${applied} installed.`)
          scheduleSave()
        }
      } catch {
        /* no pending update marker */
      }
    }

    // Late layout (webfont swap, component hydration) must not strand the
    // transcript above the newest message while following.
    if (typeof ResizeObserver !== 'undefined' && contentEl) {
      observer = new ResizeObserver(() => {
        if (following()) pinToBottom()
      })
      observer.observe(contentEl)
    }

    window.addEventListener('keydown', onGlobalKey, true)

    ;(window as unknown as { __belen: unknown }).__belen = {
      push: batcher.push,
      append,
      appendText,
      setActive,
      room,
      store,
    }
  })

  const visibleOrder = () => {
    const w = visibleWindow(room.order.length, visibleCount(), anchor(), following())
    return room.order.slice(w.start, w.start + w.count)
  }

  const chatWidthClass = () => {
    const w = chatWidth()
    return w === 'default' ? 'room' : `room width-${w}`
  }

  return (
    <div class={chatWidthClass()} classList={{ finding: findOpen() }}>
      <header class="masthead">
        <span class="wordmark">BELEN</span>
        <span class="masthead-right">
          <span class="meta">{config()?.provider?.model ?? 'No provider'}</span>
          <button
            class="block-action"
            onClick={() => {
              setSettingsTab('chat')
              setSettingsOpen(true)
            }}
          >
            Chat
          </button>
          <button
            class="block-action"
            onClick={() => {
              setSettingsTab('provider')
              setSettingsOpen(true)
            }}
          >
            Settings
          </button>
        </span>
      </header>

      <Show when={findOpen()}>
        <FindPanel
          roomId={room.id}
          byId={room.byId}
          initialQuery={findQuery}
          onQuery={(query) => (findQuery = query)}
          onSelect={(id) => (id ? jumpToBlock(id) : setHitId(null))}
          onResize={() => {
            if (following()) pinToBottom()
          }}
        />
      </Show>

      <main class="measure" ref={scroller} onScroll={onScroll}>
        <div class="measure-content" ref={contentEl}>
          <For each={visibleOrder()}>
            {(id) => (
              <BlockView
                block={room.byId[id]}
                active={room.activeId === id}
                hit={hitId() === id}
                onPin={pin}
                onFork={forkBlock}
                onCancel={cancelAgent}
                onDecide={decide}
              />
            )}
          </For>

          <Show when={room.order.length === 0}>
            <div class="empty-room">
              <p class="eyebrow">Room 01</p>
              <h1 class="lede">
                The interface
                <br />
                is the conversation.
              </h1>
              <p class="body dim">
                Pick a provider and the room starts answering. Ask for a comparison and the
                answer becomes a table.
              </p>
              <p class="body dim">Try: “compare the three models”.</p>
              <Show
                when={skills.installed().filter((m) => m.kind === 'sub-agent').length > 0}
              >
                <p class="body dim">
                  Sub-agents:{
                    skills
                      .installed()
                      .filter((m) => m.kind === 'sub-agent')
                      .map((m) => ` /${m.id}`)
                      .join(' ·')
                  }{' '}
                  &lt;prompt&gt;
                </p>
              </Show>
            </div>
          </Show>
        </div>

        <Show when={!following() && room.order.length > 0}>
          <button class="jump-latest" onClick={jumpToLatest}>
            Jump to latest ↓
          </button>
        </Show>
      </main>

      <Composer onSend={send} ref={(el) => (composerInput = el)} />

      <Show when={settingsOpen()}>
        <Settings
          config={config()}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => {
            setConfig(next)
            setSettingsOpen(false)
          }}
          onChange={(next) => setConfig(next)}
          initialTab={settingsTab()}
          onBeforeRestart={flushSave}
          autoCheck={settingsTab() === 'about'}
        />
      </Show>

      <Show when={paletteOpen()}>
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onCommand={handleCommand}
          onImport={importRoom}
        />
      </Show>
    </div>
  )
}
