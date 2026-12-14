/** Interpolação simples de variáveis {{campo}} em mensagens de campanha. */
import type { BroadcastMessageBlock } from './types.js';

const TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function extractVariableTokens(messageText: string): string[] {
  const tokens = new Set<string>();
  for (const match of messageText.matchAll(TOKEN_PATTERN)) {
    tokens.add(match[1]);
  }
  return [...tokens];
}

/** Varre text/caption de todos os blocos (imagem/vídeo têm caption opcional). */
export function extractVariableTokensFromBlocks(blocks: BroadcastMessageBlock[]): string[] {
  const tokens = new Set<string>();
  for (const block of blocks) {
    const text = block.type === 'text' ? block.text : block.type === 'image' || block.type === 'video' ? block.caption : undefined;
    if (!text) continue;
    for (const token of extractVariableTokens(text)) tokens.add(token);
  }
  return [...tokens];
}

export function renderMessageTemplate(messageText: string, variables: Record<string, string>): string {
  return messageText.replace(TOKEN_PATTERN, (_full, token: string) => variables[token] ?? '');
}
