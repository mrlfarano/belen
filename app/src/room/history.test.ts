import { describe, expect, it } from 'vitest'
import { roomHistory, traceArguments } from './history'
import type { Block } from './types'

let clock = 0
const user = (text: string, id: string): Block => ({ id, kind: 'user', text, createdAt: ++clock })
const said = (text: string, id: string, toolCalls?: Block['toolCalls']): Block => ({
  id,
  kind: 'assistant',
  text,
  createdAt: ++clock,
  toolCalls,
})
const tool = (callId: string, meta: Record<string, string>, id: string): Block => ({
  id,
  kind: 'tool',
  createdAt: ++clock,
  meta: { callId, ...meta },
})
const roomOf = (...blocks: Block[]) => ({
  order: blocks.map((b) => b.id),
  byId: Object.fromEntries(blocks.map((b) => [b.id, b])),
})

describe('roomHistory', () => {
  it('keeps the last twenty turns, in the order the room says them', () => {
    const turns = Array.from({ length: 25 }, (_, i) => user(`turn ${i}`, `u${i}`))
    const history = roomHistory(roomOf(...turns))
    expect(history).toHaveLength(20)
    expect(history[0]).toEqual({ role: 'user', content: 'turn 5' })
    expect(history[19]).toEqual({ role: 'user', content: 'turn 24' })
  })

  it("replays an answer's calls with the result each tool block kept", () => {
    const room = roomOf(
      user('list the files', 'u1'),
      said('Listing now.', 'a1', [{ id: 'c1', name: 'workspace_list', arguments: '{}' }]),
      tool('c1', { status: 'ok', output: '{"entries":["notes.txt"]}' }, 't1'),
      said('One file: notes.txt.', 'a2'),
    )

    expect(roomHistory(room)).toEqual([
      { role: 'user', content: 'list the files' },
      {
        role: 'assistant',
        content: 'Listing now.',
        toolCalls: [{ id: 'c1', name: 'workspace_list', arguments: '{}' }],
      },
      { role: 'tool', content: '{"entries":["notes.txt"]}', toolCallId: 'c1', name: 'workspace_list' },
      { role: 'assistant', content: 'One file: notes.txt.' },
    ])
  })

  it('answers a denied, failed or interrupted call the way the run answered it', () => {
    const room = roomOf(
      user('go', 'u1'),
      said('', 'a1', [
        { id: 'c1', name: 'workspace_edit', arguments: '{"path":"a"}' },
        { id: 'c2', name: 'run_command', arguments: '{"command":"ls"}' },
        { id: 'c3', name: 'web_fetch', arguments: '{"url":"https://x"}' },
        { id: 'c4', name: 'web_search', arguments: '{"query":"x"}' },
      ]),
      tool('c1', { status: 'denied', output: 'denied by the user' }, 't1'),
      tool('c2', { status: 'error', output: 'cancelled' }, 't2'),
      tool('c3', { status: 'error', output: 'the page did not load (HTTP 404 Not Found)' }, 't3'),
      tool('c4', { status: 'interrupted' }, 't4'),
    )

    const history = roomHistory(room)
    // An answer that only called tools is a turn of its own.
    expect(history[1]).toMatchObject({ role: 'assistant', content: '', toolCalls: expect.any(Array) })
    expect(history.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual([
      '{"error":"denied by the user"}',
      '{"error":"cancelled"}',
      '{"error":"the page did not load (HTTP 404 Not Found)"}',
      '{"error":"interrupted"}',
    ])
  })

  it('leaves out a call that has no result to answer it', () => {
    const calls = [{ id: 'c1', name: 'workspace_read', arguments: '{"path":"a"}' }]
    // The wire needs every call answered, so the trace is not replayed at all.
    expect(roomHistory(roomOf(user('go', 'u1'), said('', 'a1', calls)))).toEqual([
      { role: 'user', content: 'go' },
    ])
    expect(roomHistory(roomOf(user('go', 'u1'), said('Reading.', 'a1', calls)))).toEqual([
      { role: 'user', content: 'go' },
      { role: 'assistant', content: 'Reading.' },
    ])
  })

  it('skips forks, blank turns and a block the room lists twice', () => {
    const forked: Block = { ...said('A copy.', 'f1'), forkOf: 'a1' }
    const room = roomOf(user('go', 'u1'), said('', 'blank'), said('Done.', 'a1'), forked)
    room.order.push('u1')

    expect(roomHistory(room)).toEqual([
      { role: 'user', content: 'go' },
      { role: 'assistant', content: 'Done.' },
    ])
  })
})

describe('traceArguments', () => {
  it("keeps the model's JSON when it is an object that fits", () => {
    expect(traceArguments('{"path":"notes.txt"}')).toBe('{"path":"notes.txt"}')
    // No arguments at all is an empty object on the wire, not an empty string.
    expect(traceArguments('')).toBe('{}')
  })

  it('stands a note in for anything that would not parse on the way back', () => {
    const note = (raw: string) => JSON.parse(traceArguments(raw))
    expect(note('not json')).toEqual({ omitted: expect.any(String) })
    expect(note('[1,2]')).toEqual({ omitted: expect.any(String) })
    expect(note('42')).toEqual({ omitted: expect.any(String) })
    // A file write carries its whole content: a megabyte of it stays out.
    const write = JSON.stringify({ path: 'big.txt', content: 'x'.repeat(1_000_000) })
    expect(traceArguments(write).length).toBeLessThan(120)
  })

  it('keeps an object up to the limit, whole', () => {
    const atLimit = JSON.stringify({ path: 'a.txt', content: 'y'.repeat(990) })
    expect(atLimit.length).toBeLessThanOrEqual(1024)
    expect(traceArguments(atLimit)).toBe(atLimit)
    expect(JSON.parse(traceArguments(JSON.stringify({ q: 'z'.repeat(1100) })))).toHaveProperty('omitted')
  })
})
