const strokes = {
  shield: "M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 12l3 3 5-6",
  history: "M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l4 2",
  location: "M12 22C9 19 4 14 4 10a8 8 0 1 1 16 0c0 4-5 9-8 12z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  tags: "M3 4h8l10 10-7 7L3 10z M8 8h.1",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  plus: "M12 5v14 M5 12h14",
  receipt: "M5 3h14v18l-4-2-3 2-3-2-4 2z M9 8h6 M9 12h6",
  hold: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M10 9v6 M14 9v6",
  workspace: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  sales: "M2 3h3l3 13h11l3-10H6 M10 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0 M20 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0",
  box: "M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5",
  truck: "M2 17V5h12v12H8m-4 0H2m12-9h4l4 5v4h-2m-4 0h-2 M8 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M20 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  wallet: "M20 8H5a2 2 0 0 1 0-4h13v4 M3 6v12a2 2 0 0 0 2 2h15V8 M21 12h-5a2 2 0 0 0 0 4h5z",
  people: "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M16 4a4 4 0 0 1 0 7 M18 14a5 5 0 0 1 4 5v2",
  settings: "M3 6h4m4 0h10 M3 12h10m4 0h4 M3 18h4m4 0h10 M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  panel: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2 M9 3v18",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  close: "M6 6l12 12M18 6 6 18",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6",
  right: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  card: "M3 5h18v14H3z M3 10h18 M7 15h3",
  building: "M4 21V3h12v18 M16 9h5v12H2 M8 7h4 M8 11h4 M8 15h4",
  account: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1",
  bell: "M18 9a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8 M10 20q2 3 4 0",
  checklist: "M4 6l2 2 3-4 M12 6h8 M4 13l2 2 3-4 M12 13h8 M4 20h16",
  layers: "M12 3l10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5",
  chart: "M4 20V9m8 11V4m8 16v-7",
  upload: "M12 16V3 M6 9l6-6 6 6 M3 16v5h18v-5",
};
export type IconName = keyof typeof strokes;
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={strokes[name]} /></svg>;
}
