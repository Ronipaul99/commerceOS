import { afterEach, expect, test, vi } from "vitest";
import { fetchReelMetadata } from "../features/reels/reel-cover";

const reel = "https://www.instagram.com/reel/ReelCoverFixture/";
const cover = "https://scontent.cdninstagram.com/v/t51/cover.jpg";

function mockPage(head: string, status = 200) {
  const fetch = vi.fn().mockResolvedValue(
    new Response(`<html><head>${head}</head><body></body></html>`, {
      status,
      headers: { "content-type": "text/html; charset=utf-8" },
    }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

test("prefers the Open Graph cover and preserves the Instagram image signature", async () => {
  const fetch = mockPage(`
    <meta name="twitter:image" content="https://scontent.cdninstagram.com/fallback.jpg">
    <meta content='${cover}?x=1&amp;y=2' property='og:image'>
    <meta property="video:duration" content="28">
  `);
  await expect(fetchReelMetadata(`${reel}?igsh=fixture`)).resolves.toEqual({
    poster: `${cover}?x=1&y=2`,
    duration: 28,
  });
  expect(fetch).toHaveBeenCalledWith(
    reel,
    expect.objectContaining({ redirect: "error" }),
  );
});

test("uses the Twitter cover when the Open Graph image host is invalid", async () => {
  mockPage(`
    <meta property="og:image" content="https://cdninstagram.com.example.org/cover.jpg">
    <meta name="twitter:image" content="${cover}">
    <meta property="og:video:duration" content="invalid">
  `);
  await expect(fetchReelMetadata(reel)).resolves.toEqual({ poster: cover });
});

test("uses the fallback tile for blocked requests or unavailable metadata", async () => {
  mockPage(`<meta property="og:image" content="${cover}">`, 429);
  await expect(fetchReelMetadata(reel)).resolves.toBeNull();
  const fetch = mockPage("<title>Instagram</title>");
  await expect(fetchReelMetadata(reel)).resolves.toBeNull();
  await expect(
    fetchReelMetadata("https://www.instagram.com.example.org/reel/invalid/"),
  ).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});
