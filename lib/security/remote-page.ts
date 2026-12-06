import { fetch } from "undici";

import { assertSafeRemoteUrl, createSafeRemoteAgent } from "@/lib/security/remote-image";

const MAX_REDIRECTS = 5;
const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

/**
 * Fetches an HTML page from a URL that came from the database (an event's
 * website), with the same protections as remote images: https only, public
 * addresses only (checked when the socket connects), a few redirects at most,
 * each checked again, one 8s timeout for the whole read and a size cap.
 * Anything other than HTML is refused.
 */
export async function fetchSafeRemotePage(rawUrl: string, maxBytes = 2_000_000) {
  let url = assertSafeRemoteUrl(rawUrl);
  // One deadline for the whole read, redirects and body included, so a read
  // can never outlast the cron's time budget by more than this.
  const signal = AbortSignal.timeout(8000);

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const agent = createSafeRemoteAgent();

    try {
      const response = await fetch(url, {
        dispatcher: agent,
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": "Mozilla/5.0 (compatible; HaethonBot/1.0)",
        },
        redirect: "manual",
        signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");

        if (!location || redirectCount === MAX_REDIRECTS) {
          throw new Error("Invalid page redirect.");
        }

        await response.body?.cancel();
        url = assertSafeRemoteUrl(new URL(location, url).toString());
        continue;
      }

      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`Page answered HTTP ${response.status}.`);
      }

      const declaredType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() ?? "";
      const declaredLength = Number(response.headers.get("content-length") ?? 0);

      if (!HTML_TYPES.has(declaredType) || declaredLength > maxBytes) {
        await response.body.cancel();
        throw new Error(declaredLength > maxBytes ? "Page is too large." : "Page is not HTML.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let html = "";
      let length = 0;

      while (true) {
        const { done, value } = await reader.read();

        if (done) break;
        length += value.byteLength;

        if (length > maxBytes) {
          await reader.cancel();
          throw new Error("Page is too large.");
        }

        html += decoder.decode(value, { stream: true });
      }

      return { html: html + decoder.decode(), url: url.toString() };
    } finally {
      await agent.close();
    }
  }

  throw new Error("Too many page redirects.");
}
