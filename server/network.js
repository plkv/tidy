import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import ipaddr from "ipaddr.js";

export function isPublicAddress(address) {
  try {
    return ipaddr.process(address).range() === "unicast";
  } catch {
    return false;
  }
}

export function createNetworkPolicy({ allowLoopback = false } = {}) {
  async function resolve(hostname) {
    const host = hostname.replace(/^\[|\]$/g, "");
    const records = net.isIP(host)
      ? [{ address: host, family: net.isIP(host) }]
      : await dns.lookup(host, { all: true });
    if (
      !records.length ||
      records.some(
        (r) =>
          !isPublicAddress(r.address) &&
          !(allowLoopback && ["127.0.0.1", "::1"].includes(r.address)),
      )
    ) {
      throw new Error(
        "Only public websites can be captured. Local and private addresses are blocked.",
      );
    }
    return records[0];
  }
  async function validate(value) {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error("Use a public HTTP or HTTPS address.");
    if (!allowLoopback && url.port && !["80", "443"].includes(url.port))
      throw new Error("Use port 80 or 443.");
    return { url, record: await resolve(url.hostname) };
  }
  async function request(value, redirects = 0) {
    const { url, record } = await validate(value);
    return new Promise((resolveRequest, reject) => {
      const req = (url.protocol === "https:" ? https : http).request(
        url,
        {
          method: "GET",
          headers: {
            "user-agent": "BookmarkLibrary/0.1 (local availability check)",
            accept: "text/html",
          },
          lookup: (_host, opts, cb) =>
            opts.all
              ? cb(null, [record])
              : cb(null, record.address, record.family),
          timeout: 15000,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          res.destroy();
          if (
            [301, 302, 303, 307, 308].includes(status) &&
            res.headers.location
          ) {
            if (redirects >= 5) return reject(new Error("Too many redirects."));
            request(
              new URL(res.headers.location, url).href,
              redirects + 1,
            ).then(resolveRequest, reject);
          } else resolveRequest({ status, url: url.href });
        },
      );
      req.on("timeout", () =>
        req.destroy(
          new Error("The website did not respond within 15 seconds."),
        ),
      );
      req.on("error", reject);
      req.end();
    });
  }
  return { resolve, validate, request, allowLoopback };
}

// Chromium uses this loopback proxy so DNS checks and the actual socket use the
// same address, including CONNECT tunnels, redirects and page subresources.
export async function createCaptureProxy(policy) {
  const sockets = new Set();
  const proxy = http.createServer(async (req, res) => {
    try {
      const { url, record } = await policy.validate(req.url);
      if (url.protocol !== "http:") throw new Error("Invalid proxy request.");
      const headers = { ...req.headers };
      delete headers["proxy-connection"];
      delete headers["proxy-authorization"];
      const upstream = http.request(
        url,
        {
          method: req.method,
          headers,
          lookup: (_host, opts, cb) =>
            opts.all
              ? cb(null, [record])
              : cb(null, record.address, record.family),
          timeout: 20000,
        },
        (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        },
      );
      upstream.on("timeout", () => upstream.destroy());
      upstream.on("error", () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.on("aborted", () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      res.writeHead(403);
      res.end("Private network access is blocked.");
    }
  });
  proxy.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  proxy.on("connect", async (req, client, head) => {
    client.on("error", () => {});
    try {
      const target = new URL(`https://${req.url}`);
      const port = Number(target.port || 443);
      if (port !== 443 && !policy.allowLoopback)
        throw new Error("Port blocked.");
      const record = await policy.resolve(target.hostname);
      const upstream = net.connect({
        host: record.address,
        port,
        family: record.family,
      });
      sockets.add(upstream);
      upstream.on("close", () => sockets.delete(upstream));
      upstream.setTimeout(45000, () => upstream.destroy());
      upstream.on("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        client.pipe(upstream);
        upstream.pipe(client);
      });
      upstream.on("error", () => client.destroy());
      client.on("close", () => upstream.destroy());
    } catch {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    }
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${proxy.address().port}`,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => proxy.close(resolve));
    },
  };
}
