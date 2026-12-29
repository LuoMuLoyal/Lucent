/** Outcome shape returned to an invoke caller (local or remote). */
export type InvokeResultView = {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
};

/** Runner→gateway `invoke.result` frame payload accepted by the application layer. */
export type InboundInvokeResult = {
  type: 'invoke.result';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
};
