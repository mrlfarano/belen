import type { ChatMessage, ToolCallRef } from '../providers/types'
import type { Block, RoomState } from './types'

/** How many turns — a user message, or one of her answers — a send replays. */
export const HISTORY_TURNS = 20

/** Arguments are kept whole up to this size; past it the trace keeps a note. */
export const TRACE_ARGUMENT_CHARS = 1024

const OMITTED = JSON.stringify({ omitted: 'arguments too large, or not a JSON object' })

/**
 * The arguments a trace keeps. A replayed call has to parse — chat templates
 * read the arguments of the calls in their history — so a clipped string is
 * never stored: the model's own JSON when it is an object of a sane size,
 * otherwise a small object that says so.
 */
export function traceArguments(raw: string, max = TRACE_ARGUMENT_CHARS): string {
  const text = raw.trim() ? raw : '{}'
  if (text.length <= max) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return text
    } catch {
      /* not JSON: the note stands in */
    }
  }
  return OMITTED
}

/**
 * What a replayed call gets back: the preview the room kept, wrapped the way
 * the run wrapped a failure. A tool caught mid-flight loads as interrupted.
 */
function replayedResult(tool: Block): string {
  const output = tool.meta?.output
  switch (tool.meta?.status) {
    case 'ok':
      return output ?? ''
    case 'denied':
      return JSON.stringify({ error: 'denied by the user' })
    case 'error':
      return JSON.stringify({ error: output || 'tool failed' })
    default:
      return JSON.stringify({ error: 'interrupted' })
  }
}

/** The calls of one answer, when every one of them has a result to answer it. */
function replayable(calls: ToolCallRef[], results: Map<string, Block>): ToolCallRef[] {
  if (!calls.every((call) => results.has(call.id))) return []
  return calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments }))
}

/**
 * What a send replays of the room: the last turns in document order. A user
 * turn is her message. An assistant turn is her answer — and, when it called
 * tools, the calls with what came back, the way the run itself carried them.
 * Fed prose alone, a small model saw itself announce a command and then
 * answer out of nowhere, and stopped calling anything.
 */
export function roomHistory(
  room: Pick<RoomState, 'order' | 'byId'>,
  turns = HISTORY_TURNS,
): ChatMessage[] {
  // A call finds its result wherever the room laid the tool block.
  const results = new Map<string, Block>()
  const seen = new Set<string>()
  const taken: Block[] = []
  for (const id of room.order) {
    // A room saved before ids stopped colliding can list a block twice.
    if (seen.has(id)) continue
    seen.add(id)
    const block = room.byId[id]
    if (!block || block.forkOf) continue
    if (block.kind === 'tool' && block.meta?.callId) results.set(block.meta.callId, block)
    const spoke = !!block.text?.trim()
    if (block.kind === 'user' && spoke) taken.push(block)
    else if (block.kind === 'assistant' && (spoke || block.toolCalls?.length)) taken.push(block)
  }

  const out: ChatMessage[] = []
  for (const block of taken.slice(-turns)) {
    if (block.kind === 'user') {
      out.push({ role: 'user', content: block.text ?? '' })
      continue
    }
    const calls = replayable(block.toolCalls ?? [], results)
    if (!calls.length && !block.text?.trim()) continue
    out.push({
      role: 'assistant',
      content: block.text ?? '',
      ...(calls.length ? { toolCalls: calls } : {}),
    })
    for (const call of calls) {
      const tool = results.get(call.id)
      if (!tool) continue
      out.push({
        role: 'tool',
        content: replayedResult(tool),
        toolCallId: call.id,
        name: call.name,
      })
    }
  }
  return out
}
