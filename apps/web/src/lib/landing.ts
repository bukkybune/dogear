// The landing page's interactive previews: pure state, so it can be tested.
// Every name here is made-up sample data: it never touches the API or a
// database.

export const BOARD_COLUMNS = ["applied", "interview", "offer"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const BOARD_COLUMN_LABELS: Record<BoardColumn, string> = { applied: "Applied", interview: "Interview", offer: "Offer" };

export type SampleCard = { id: string; role: string; company: string };
export const SAMPLE_CARDS: Record<string, SampleCard> = {
  analyst: { id: "analyst", role: "Product Analyst", company: "Contoso" },
  intern: { id: "intern", role: "Backend Intern", company: "Tailspin" },
  engineer: { id: "engineer", role: "Software Engineer", company: "Northwind Labs" },
  data: { id: "data", role: "Data Engineer", company: "Fabrikam" },
};
// The card shown lifted and tilted, as if mid-drag.
export const LIFTED_CARD = "engineer";

export type BoardState = Record<BoardColumn, string[]>;
export const INITIAL_BOARD: BoardState = { applied: ["analyst", "intern"], interview: ["engineer"], offer: ["data"] };

export const columnOf = (board: BoardState, id: string): BoardColumn | null =>
  BOARD_COLUMNS.find((c) => board[c].includes(id)) ?? null;

// Move a card to a column (at the end). Same column or unknown card: unchanged.
export function moveCard(board: BoardState, id: string, to: BoardColumn): BoardState {
  const from = columnOf(board, id);
  if (!from || from === to) return board;
  return { ...board, [from]: board[from].filter((c) => c !== id), [to]: [...board[to], id] };
}

// Enter, Space or a tap: the next column, wrapping from Offer back to Applied.
export function nextColumn(column: BoardColumn): BoardColumn {
  return BOARD_COLUMNS[(BOARD_COLUMNS.indexOf(column) + 1) % BOARD_COLUMNS.length]!;
}
export function moveToNext(board: BoardState, id: string): BoardState {
  const from = columnOf(board, id);
  return from ? moveCard(board, id, nextColumn(from)) : board;
}

export const columnCounts = (board: BoardState): Record<BoardColumn, number> =>
  Object.fromEntries(BOARD_COLUMNS.map((c) => [c, board[c].length])) as Record<BoardColumn, number>;

const cards = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
export function moveAnnouncement(board: BoardState, id: string): string {
  const column = columnOf(board, id);
  const card = SAMPLE_CARDS[id];
  if (!column || !card) return "";
  return `${card.role} moved to ${BOARD_COLUMN_LABELS[column]}. ${BOARD_COLUMN_LABELS[column]} has ${cards(board[column].length)}.`;
}

// Work authorization preview: between jobs or working (sample numbers).
export type OptMode = "between" | "working";
export const OPT_SAMPLE = {
  between: { label: "Unemployment days used", value: "34 of 90" },
  working: { label: "Permit ends Jun 14, 2027", value: "167 days left" },
} as const;

// Done (calendar) and Added (outreach) toggles: a set of ids that are on.
export function toggle(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

// Analytics preview: the four bars and the readout for one.
export const FUNNEL = [
  { key: "applied", label: "Applied", count: 24 },
  { key: "screen", label: "Screen", count: 11 },
  { key: "interview", label: "Interview", count: 6 },
  { key: "offer", label: "Offer", count: 2 },
] as const;
export const funnelReadout = (label: string, count: number) => `${label}: ${count} ${count === 1 ? "application" : "applications"}`;
