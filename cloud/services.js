import { captureQuickSnapshot } from "./quick-capture.js";
import { passwordAuth } from "./password-auth.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import ipaddr from "ipaddr.js";
import {
  classificationPrompt,
  classificationInput,
  classificationReviewPrompt,
  classificationSchema,
  checkedClassification,
  siteTypes,
  topicVocabulary,
} from "../shared/classification.js";
import {
  decideWithoutModel,
  ruleCategory,
  priorCategories,
} from "../shared/classification-rules.js";

const jwks = new Map();
export async function authenticate(request, env) {
  if (env.AUTH_MODE === "password") return passwordAuth(request, env);
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD || !env.ALLOWED_EMAIL)
    return new Response("Private cloud access has not been configured.", {
      status: 503,
    });
  const team = env.ACCESS_TEAM;
  if (!/^[a-z0-9-]+$/.test(team))
    return new Response("Invalid access configuration.", { status: 503 });
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token)
    return new Response("Sign in through the private library address.", {
      status: 401,
    });
  try {
    const issuer = `https://${team}.cloudflareaccess.com`;
    if (!jwks.has(team))
      jwks.set(
        team,
        createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)),
      );
    const { payload } = await jwtVerify(token, jwks.get(team), {
      issuer,
      audience: env.ACCESS_AUD,
    });
    if (payload.email?.toLowerCase() !== env.ALLOWED_EMAIL.toLowerCase())
      throw new Error("Access denied.");
    return null;
  } catch {
    return new Response(
      "Your sign-in has expired. Sign in again through the private library address.",
      { status: 401 },
    );
  }
}

export function publicAddress(address) {
  try {
    return ipaddr.process(address).range() === "unicast";
  } catch {
    return false;
  }
}
const pageLimit = 524288;
async function readText(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return text + decoder.decode();
}
export function createCloudNetwork(fetcher = fetch) {
  const checked = new Map();
  async function validate(value) {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (url.port && !["80", "443"].includes(url.port))
    )
      throw new Error("Use a public HTTP or HTTPS website.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (ipaddr.isValid(host)) {
      if (!publicAddress(host))
        throw new Error("Private network addresses are blocked.");
      return url;
    }
    if (
      host === "localhost" ||
      /\.(localhost|local|internal|test|invalid)$/.test(host) ||
      !host.includes(".")
    )
      throw new Error("Private network addresses are blocked.");
    if (!checked.has(host))
      checked.set(
        host,
        (async () => {
          const addresses = await Promise.all(
            ["A", "AAAA"].map(async (type) => {
              const response = await fetcher(
                `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
                {
                  headers: { accept: "application/dns-json" },
                  signal: AbortSignal.timeout(5000),
                },
              );
              if (!response.ok)
                throw new Error("Could not verify the website address.");
              const answer = await response.json();
              return (answer.Answer ?? [])
                .filter((r) => [1, 28].includes(r.type))
                .map((r) => r.data);
            }),
          );
          if (!addresses.flat().length)
            throw new Error("The website address could not be resolved.");
          if (addresses.flat().some((address) => !publicAddress(address)))
            throw new Error("Private network addresses are blocked.");
        })(),
      );
    await checked.get(host);
    return url;
  }
  async function request(value, { body = false } = {}) {
    let current = value;
    for (let step = 0; step < 6; step++) {
      await validate(current);
      const response = await fetcher(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
        headers: {
          "user-agent": "BookmarkLibrary/0.1 (availability check)",
          ...(body ? { accept: "text/html" } : {}),
        },
      });
      const location = response.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(response.status) && location) {
        await response.body?.cancel();
        current = new URL(location, current).href;
        continue;
      }
      const html =
        body &&
        response.ok &&
        /html/i.test(response.headers.get("content-type") ?? "")
          ? await readText(response, pageLimit)
          : "";
      if (!html) await response.body?.cancel();
      return { status: response.status, url: current, html };
    }
    throw new Error("Too many redirects.");
  }
  // The page is read only far enough for a fingerprint.
  const fetchPage = (value) => request(value, { body: true });
  return { validate, request, fetchPage };
}

export async function captureWebsite(env, url, policy) {
  return captureQuickSnapshot(env, url, policy);
}

export const classificationModel = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
// Neurons per million tokens from the Workers AI pricing table. A measured run on
// 30 reviewed sites used about 7 neurons for both passes (qa/classification-cost-*).
export const classificationRates = { input: 4119, output: 34868 };
export const classificationNeuronsFallback = 10;
export function neuronsUsed(usage) {
  if (!usage?.prompt_tokens && !usage?.completion_tokens)
    return classificationNeuronsFallback;
  return (
    ((usage.prompt_tokens ?? 0) * classificationRates.input +
      (usage.completion_tokens ?? 0) * classificationRates.output) /
    1e6
  );
}
async function generateClassification(env, bookmark, prompt, onUsage) {
  if (!env.AI) throw new Error("Workers AI is not configured.");
  const result = await env.AI.run(classificationModel, {
    messages: [
      { role: "system", content: prompt },
      { role: "user", content: classificationInput(bookmark) },
    ],
    response_format: { type: "json_schema", json_schema: classificationSchema },
    max_tokens: 120,
    temperature: 0.1,
  });
  onUsage?.(neuronsUsed(result?.usage));
  // The binding returns either the native { response } or a chat completion.
  const raw = result?.choices?.[0]?.message?.content ?? result?.response;
  if (raw && typeof raw === "object") return raw;
  try {
    return JSON.parse(String(raw ?? "").trim());
  } catch {
    throw new Error("The model returned an unreadable classification.");
  }
}

export async function tagWebsite(env, bookmark, _existing, onUsage, priors) {
  const decided = decideWithoutModel(bookmark);
  if (decided) return decided;
  const first = await generateClassification(
    env,
    bookmark,
    classificationPrompt,
    onUsage,
  );
  const second = await generateClassification(
    env,
    bookmark,
    `${classificationReviewPrompt} Allowed categories: ${siteTypes.join(", ")}. Allowed industries: ${topicVocabulary.join(", ")}.`,
    onUsage,
  );
  return checkedClassification(first, second, bookmark, {
    rule: ruleCategory(bookmark),
    priors: priorCategories(bookmark, priors),
  });
}
