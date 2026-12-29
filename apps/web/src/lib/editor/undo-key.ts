/** Whether a key press asks for undo or redo, by the letter it types, or by the key's place where it types none of the Latin alphabet. */
export function undoKey(
  event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'key' | 'code'>,
): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const typed = event.key.toLowerCase();
  const letter = /^[a-z]$/u.test(typed) ? typed : event.code.replace(/^Key/u, '').toLowerCase();
  if (letter === 'z') return event.shiftKey ? 'redo' : 'undo';
  return letter === 'y' && !event.shiftKey ? 'redo' : null;
}
