import { Buffer } from "node:buffer";
import {
  notFoundPage,
  challengePage,
  captureSettings,
  cookieRejectSource,
  cookieRejectSelectors,
  visualMetadataScript,
} from "../shared/capture-page.js";
import { canonicalFontNames } from "../shared/font-names.js";
import { previewImageUrl } from "../shared/preview-image.js";
const marker = "data-rain-capture";
const captureScript = `(() => {
 const pattern=new RegExp(${JSON.stringify(cookieRejectSource)},'i');
 const selectors=${JSON.stringify(cookieRejectSelectors)};
 const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden';};
 for(let i=0;i<3;i++){
  const known=selectors.map(s=>document.querySelector(s)).find(el=>el&&visible(el));
  const target=known||Array.from(document.querySelectorAll('button,a,[role="button"]')).find(el=>visible(el)&&pattern.test(el.textContent.trim()));
  if(!target)break;target.click();
 }
 const visual=${visualMetadataScript};
 const meta={...visual,title:document.title.slice(0,250),description:document.querySelector('meta[name="description"]')?.content?.slice(0,1000)||'',ogImage:document.querySelector('meta[property="og:image"],meta[name="og:image"]')?.content||null,content:(document.querySelector('main')?.innerText||document.body.innerText).replace(/\\s+/g,' ').slice(0,10000)};
 const exposed=el=>{
  const r=el.getBoundingClientRect();if(r.width<2||r.height<2||r.bottom<=0||r.top>=innerHeight)return false;
  for(let node=el;node&&node!==document.documentElement;node=node.parentElement){const style=getComputedStyle(node);if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)<0.02)return false;}
  return true;
 };
 meta.visualReady=Array.from(document.querySelectorAll('h1,h2,p,a,button,img,svg,canvas')).some(el=>(el.textContent.trim()||['IMG','svg','CANVAS'].includes(el.tagName))&&exposed(el));
 document.documentElement.setAttribute('${marker}',btoa(unescape(encodeURIComponent(JSON.stringify(meta)))));
})();`;
// An error that another attempt would only repeat: the site said no, the
// address is gone, or it did not load even without waiting for quiet.
const finalError = (message) =>
  Object.assign(new Error(message), { final: true });
const timedOut = (body) =>
  (body?.errors ?? []).some(
    (e) => e.code === 6002 || /timeout/i.test(`${e.message} ${e.detail}`),
  );

export async function captureQuickSnapshot(env, url, policy) {
  await policy.validate(url);
  const snapshot = (waitUntil, settle) =>
    env.BROWSER.quickAction("snapshot", {
      url,
      formats: ["screenshot", "content"],
      viewport: {
        width: captureSettings.width,
        height: captureSettings.height,
        deviceScaleFactor: 1,
      },
      gotoOptions: { waitUntil, timeout: 18000 },
      waitForTimeout: settle,
      screenshotOptions: {
        type: "jpeg",
        quality: captureSettings.quality,
        fullPage: false,
      },
      addScriptTag: [{ content: captureScript }],
      rejectResourceTypes: ["websocket", "eventsource"],
      rejectRequestPattern: [
        "^https?://(?:localhost|127\\.|10\\.|192\\.168\\.|169\\.254\\.|172\\.(?:1[6-9]|2[0-9]|3[01])\\.|\\[::1\\])",
      ],
    });
  // Most sites go quiet soon after loading, which gives the fullest picture.
  // A site that keeps loading (animations, streamed media) never does, so it
  // is taken once more as soon as its page is built.
  let response = await snapshot("networkidle2", 2000);
  if (!response.ok && timedOut(await response.clone().json().catch(() => null)))
    response = await snapshot("domcontentloaded", 4000);
  if (!response.ok) {
    if (timedOut(await response.clone().json().catch(() => null)))
      throw finalError("The website timed out while loading.");
    throw Error(
      `Screenshot unavailable: Browser Run returned HTTP ${response.status}.`,
    );
  }
  const data = await response.json(),
    result = data.result ?? data;
  if (data.success === false)
    throw Error(
      "Screenshot unavailable: Browser Run could not render the website.",
    );
  const httpStatus = data.meta?.status ?? result.meta?.status;
  const notFound = httpStatus === 404 || httpStatus === 410;
  if (httpStatus >= 400 && !notFound)
    throw (httpStatus < 500 ? finalError : Error)(
      `Screenshot unavailable: website returned HTTP ${httpStatus}.`,
    );
  const encoded = result.content?.match(
    /data-rain-capture="([A-Za-z0-9+/=]+)"/,
  )?.[1];
  if (!encoded)
    throw Error(
      "Screenshot unavailable: the website did not allow metadata capture.",
    );
  const meta = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  if (notFound && (notFoundPage(meta.title, meta.content) || meta.visualReady === false))
    throw finalError(
      `Screenshot unavailable: website returned HTTP ${httpStatus}.`,
    );
  if (
    challengePage(meta.title)
  )
    throw finalError(
      "The website blocked the screenshot. The previous screenshot was kept.",
    );
  if (meta.visualReady === false) throw Error("The website is still showing an empty loading screen. The previous preview was kept.");
  if (!result.screenshot)
    throw Error("Screenshot unavailable: no rendered image was returned.");
  const image = Buffer.from(
    result.screenshot.replace(/^data:image\/[^;]+;base64,/, ""),
    "base64",
  );
  if (!image.length || image.length > 1500000)
    throw Error("Screenshot exceeded the free storage size limit.");
  return {
    ...meta,
    fonts: canonicalFontNames(meta.fonts),
    ogImage: previewImageUrl(meta.ogImage, url),
    image,
  };
}
