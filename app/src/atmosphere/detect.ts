import { parseBuiPartial } from '../bui/partial'

/**
 * The reply's live atmosphere suggestion: the leading block of the streaming
 * fence, or null. The convention is atmosphere-first, so anything later in
 * the fence is not a suggestion. Cheap on purpose — the room calls this once
 * per token-batch flush while a fence marker is present.
 */
export function liveSuggestion(text: string): string | null {
  if (!text.includes('"atmosphere"')) return null
  const first = parseBuiPartial(text).blocks[0]
  return first?.type === 'atmosphere' ? first.name : null
}
