import type { Express } from "express";
import { ENV } from "./env";

export function registerStorageProxy(app: Express) {
  app.get(/^\/manus-storage\/(.+)/, async (req, res) => {
    const key = (req.params as Record<string, string>)[0];
    if (
      !key ||
      key.includes("..") ||
      key.includes("\\") ||
      /[\0\r\n]/.test(key)
    ) {
      res.status(400).send("Invalid storage key");
      return;
    }

    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }

    try {
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);

      const forgeResp = await fetch(forgeUrl, {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
      });

      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[StorageProxy] forge error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage backend error");
        return;
      }

      const { url } = (await forgeResp.json()) as { url: string };
      let parsedUrl: URL | null = null;
      try {
        parsedUrl = url ? new URL(url) : null;
      } catch {
        parsedUrl = null;
      }
      if (
        !parsedUrl ||
        (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:")
      ) {
        res.status(502).send("Invalid signed URL from backend");
        return;
      }

      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.redirect(307, parsedUrl.toString());
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      res.status(502).send("Storage proxy error");
    }
  });
}
