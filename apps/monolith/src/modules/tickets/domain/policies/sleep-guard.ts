/**
 * Prompt fragment for any wake-dispatch model call (Assessor / light Worker).
 * Matches SuperAgent prototype: never hold a session open waiting for events.
 */
export const WAKE_SLEEP_GUARD = [
  'You are woken for one short turn, then you stop.',
  'Never sleep, poll, wait for messages, or ask the runtime to idle.',
  'Do not schedule follow-up waits; emit a decision or report and end.',
].join(' ');
