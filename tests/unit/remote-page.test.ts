import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("undici", async (importOriginal) => ({ ...(await importOriginal<typeof import("undici")>()), fetch }));

const { fetchSafeRemotePage } = await import("@/lib/security/remote-page");

function htmlResponse(body: string) {
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
}

describe("fetchSafeRemotePage", () => {
  beforeEach(() => fetch.mockReset());

  it("follows a redirect under the same deadline as the first request", async () => {
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://2027.example.org/" } }))
      .mockResolvedValueOnce(htmlResponse("<p>2027</p>"));

    const page = await fetchSafeRemotePage("https://example.org/");

    expect(page).toEqual({ html: "<p>2027</p>", url: "https://2027.example.org/" });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1].signal).toBe(fetch.mock.calls[0][1].signal);
  });
});
