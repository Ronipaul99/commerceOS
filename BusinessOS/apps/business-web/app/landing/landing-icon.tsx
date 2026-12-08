const paths = {
  arrow: "M4 12h15m-6-6 6 6-6 6",
  chevron: "m7 10 5 5 5-5",
  previous: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
  play: "m10 8 6 4-6 4V8Z M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  bolt: "m13 2-9 12h7l-1 8 10-12h-7l1-8Z",
  check: "m5 12 4 4L19 6",
  cart: "M2 4h3l3 11h10l3-8H6m4 12h.01M18 19h.01",
  box: "m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10 9-5m-9 5L3 7m9 5v10m-4.5-17.5 9 5",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-4-12a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  store: "M3 11v9h18v-9M2 11l2-7h16l2 7m-20 0a3 3 0 0 0 6 0 4 4 0 0 0 8 0 3 3 0 0 0 6 0m-12 9v-5h4v5",
  shield: "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4",
  chart: "M4 20v-5h4v5m2 0V10h4v10m2 0V4h4v16M2 21h20",
  wallet: "M3 6a2 2 0 0 1 2-2h13v4m-15-2v12a2 2 0 0 0 2 2h15V8H5a2 2 0 0 1 0-4m15 8h-6v5h6m-3-2.5h.01",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  branch: "M12 8v4m-6 4v-4h12v4M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6z",
  apparel: "m8 4-5 3 2 5 3-1v9h8v-9l3 1 2-5-5-3a4 4 0 0 1-8 0Z",
  jewel: "m6 4-4 6 10 10 10-10-4-6H6Zm-4 6h20m-14 0 4 10 4-10-2-6m-4 0-2 6",
  home: "m3 10 9-7 9 7v10H3V10Zm6 10v-6h6v6",
  leaf: "M20 4c-8-1-14 4-14 10a5 5 0 0 0 5 5c6 0 11-6 9-15ZM3 21l11-11",
  gift: "M3 8h18v4H3zm2 4v9h14v-9m-7-4v13m0-13H8a2 2 0 1 1 2-2l2 2Zm0 0h4a2 2 0 1 0-2-2l-2 2Z",
} as const;

export type LandingIconName = keyof typeof paths;

export function LandingIcon({ name }: { name: LandingIconName }) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
