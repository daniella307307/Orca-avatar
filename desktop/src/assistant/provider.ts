import type Anthropic from '@anthropic-ai/sdk';
import type { ChatProblem } from '../../../src/platform/contract';
import type { Usage } from './history';

/** One request: the frozen prefix, then the whole conversation so far. */
export interface ProviderRequest {
  readonly system: readonly Anthropic.Beta.BetaTextBlockParam[];
  readonly tools: readonly Anthropic.Beta.BetaTool[];
  readonly messages: readonly Anthropic.Beta.BetaMessageParam[];
}

export interface ProviderReply {
  /** The assistant message, already in the form it must be sent back in on every later request. */
  readonly content: Anthropic.Beta.BetaContentBlockParam[];
  readonly stopReason: Anthropic.Beta.BetaStopReason | null;
  readonly usage: Usage;
  /** The API's own usage object, stored with the message. */
  readonly rawUsage: unknown;
}

export interface ReplyOptions {
  readonly signal: AbortSignal;
  /** The reply's text so far, whole each time: a retried request starts it again. */
  readonly onText: (text: string) => void;
}

/** Where her replies come from: Claude in the app, a script in tests. */
export interface Provider {
  reply(request: ProviderRequest, options: ReplyOptions): Promise<ProviderReply>;
}

/** A request that failed, sorted into the problem the chat shows. */
export class ProviderError extends Error {
  constructor(
    readonly problem: ChatProblem,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProviderError';
  }
}

/** A reply's text blocks as the chat shows them: one line per non-empty block, a blank line between. */
export const joinTexts = (texts: readonly string[]): string =>
  texts
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n\n');

export const replyText = (content: readonly Anthropic.Beta.BetaContentBlockParam[]): string =>
  joinTexts(content.flatMap((block) => (block.type === 'text' ? [block.text] : [])));
