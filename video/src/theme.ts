// The design system. Colour means a role, never a person:
//   blue  = SubQ Savant (memory: the cached logbook, looking back)
//   amber = Snap (attention: routing, checks, inboxes)
//   green = the goal (criteria, evidence, met)
//   white and greys = code, agents and everything neutral.
export const C = {
  bg: "#0b0b0e",
  panel: "#121318",
  row: "#16181d",
  line: "#2c2f37",
  white: "#ECECEC",
  text: "#D6D8DE",
  muted: "#8A8D96",
  faint: "#55585f",
  savant: "#58C4DD",
  snap: "#F0AC5F",
  goal: "#83C167",
};

// One type scale. Serif for what is said, mono for names, labels and calls.
export const T = { title: 120, subtitle: 34, h: 30, body: 19, label: 15, small: 13, caption: 28 };
export const SERIF = "Georgia, 'Times New Roman', serif";
export const MONO = "Menlo, 'DejaVu Sans Mono', monospace";

// One stroke and corner vocabulary.
export const S = { panel: 2, row: 1.25, hi: 2.5, r: 12, rRow: 5 };

/** How lit a part is when it is not the subject of the current beat. */
export const DIM = 0.3;
