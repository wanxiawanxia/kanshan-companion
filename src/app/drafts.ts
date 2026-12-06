export type DraftMap = Readonly<Record<string, string>>;

export function draftForCard(drafts: DraftMap, cardId: string): string | null {
  return Object.prototype.hasOwnProperty.call(drafts, cardId) ? drafts[cardId] ?? null : null;
}

export function setCardDraft(
  drafts: DraftMap,
  cardId: string,
  value: string
): Record<string, string> {
  if (cardId.length === 0) {
    throw new Error("经验标识不能为空");
  }
  return { ...drafts, [cardId]: value };
}

export function removeCardDraft(drafts: DraftMap, cardId: string): Record<string, string> {
  const next = { ...drafts };
  delete next[cardId];
  return next;
}
