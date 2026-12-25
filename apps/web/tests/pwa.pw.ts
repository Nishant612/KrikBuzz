import { test, expect, type Page } from "@playwright/test";
const btn = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function boot(page: Page, path = "/") {
  await page.goto(path);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}
test("installed shell reloads offline, restores public card and resumes at its saved sequence", async ({
  page,
  context,
}) => {
  await boot(page, "/scorecard");
  const m = (await (await page.request.get("/api/matches")).json()).matches[0];
  const last = m.innings.at(-1);
  await expect(page.locator(".total b").last()).toHaveText(
    last.runs + "/" + last.wickets,
  );
  await expect(page.getByText("Full scorecard")).toBeVisible();
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.map((x: { sizes: string }) => x.sizes)).toEqual([
    "192x192",
    "512x512",
  ]);
  const cached = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (k) =>
          (await (await caches.open(k)).keys()).map((r) => r.url),
        ),
      )
    ).flat(),
  );
  expect(cached.some((url) => url.includes("/index.html"))).toBeTruthy();
  expect(cached.some((url) => url.includes("/api/"))).toBeFalsy();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("offline", { exact: true })).toBeVisible();
  await expect(page.getByText(/Last available score/)).toBeVisible();
  await expect(page.getByText("Full scorecard")).toBeVisible();
  await expect(page.locator(".total b").last()).toHaveText(
    last.runs + "/" + last.wickets,
  );
  await expect(page.locator(".pulse")).toHaveText(/Paused|Final/);
  await expect(page.getByText("Reconnect to see rankings.")).toBeVisible();
  await page.screenshot({ path: "test-results/offline.png" });
  await page.getByRole("link", { name: "Ask AI" }).click();
  await btn(page, "Who is the top scorer?").click();
  await expect(page.getByText(/You are offline/)).toBeVisible();
  await page.getByRole("link", { name: "Insights" }).click();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  const sockets: string[] = [],
    seqs: number[] = [];
  page.on("websocket", (ws) => {
    sockets.push(ws.url());
    ws.on("framereceived", (f) => {
      const e = JSON.parse(String(f.payload));
      if (e.type === "ball") seqs.push(e.seq);
    });
  });
  for (let j = 0; j < 3; j++)
    expect(
      (
        await page.request.post("/api/test/" + process.env.KB_CONTROL + "/step")
      ).ok(),
    ).toBe(true);
  await context.setOffline(false);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  expect(new URL(sockets[0]!).searchParams.get("since")).toBe(
    String(m.lastSeq),
  );
  await expect
    .poll(() => seqs)
    .toEqual([m.lastSeq + 1, m.lastSeq + 2, m.lastSeq + 3]);
});
test("voice needs explicit submission, supports edit, stop, cancel, denial and read aloud", async ({
  page,
}) => {
  await page.addInitScript(`window.SpeechRecognition=class{
start(){window.rec=this}
stop(){this.onresult({results:[[{transcript:"How many runs"}]]});this.onend()}
abort(){this.onend()}
}
window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}}
Object.defineProperty(window,'speechSynthesis',{value:{speak(u){window.spoken=u.text},cancel(){window.spoken=null}}})`);
  let calls = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/demo/ask")) calls++;
  });
  await boot(page, "/ask");
  const dictate = btn(page, "Dictate question");
  await dictate.click();
  await btn(page, "Cancel").click();
  await dictate.click();
  await page.evaluate("window.rec.onerror({error:'not-allowed'})");
  await expect(page.getByText(/Microphone permission denied/)).toBeVisible();
  await dictate.click();
  await btn(page, "Stop listening").click();
  const input = page.getByLabel("Match question");
  await expect(input).toHaveValue("How many runs");
  await page.screenshot({ path: "test-results/voice.png" });
  expect(calls).toBe(0);
  await input.fill("What is the score?");
  await btn(page, "Ask question").click();
  await expect(page.locator("blockquote")).toContainText("overs");
  expect(calls).toBe(1);
  await btn(page, "Read answer").click();
  expect(await page.evaluate("window.spoken")).toEqual(
    await page.locator("blockquote p").textContent(),
  );
  await btn(page, "Stop reading").click();
  expect(await page.evaluate("window.spoken")).toBeNull();
});
test("unsupported recognition leaves typed Ask available", async ({ page }) => {
  await page.addInitScript(
    "window.SpeechRecognition=window.webkitSpeechRecognition=undefined",
  );
  await boot(page, "/ask");
  await expect(page.getByText(/Voice input unavailable/)).toBeVisible();
  await expect(btn(page, "Dictate question")).toHaveCount(0);
  await page.getByLabel("Match question").fill("Weather?");
  await btn(page, "Ask question").click();
  await expect(page.locator("blockquote")).toContainText("unavailable");
});
test("real service worker deduplicates concurrent wicket events and handles clicks", async ({
  page,
  context,
}) => {
  await boot(page, "/ask");
  const worker = context.serviceWorkers()[0]!;
  const result = await worker.evaluate(`(async()=>{
const shown=[]
self.registration.showNotification=async(title,options)=>shown.push({title,options})
async function dispatch(name,props){
const event=new Event(name)
let pending
Object.assign(event,props,{waitUntil:promise=>pending=promise})
self.dispatchEvent(event)
await pending
}
const payload={type:'wicket',matchId:'demo',seq:100,body:'Wicket at 44/2'}
await Promise.all([1,2].map(()=>dispatch('push',{data:{json:()=>payload}})))
let opened
self.clients.matchAll=async()=>[]
self.clients.openWindow=async url=>{opened=url}
await dispatch('notificationclick',{notification:{data:{seq:100},close(){}}})
return {count:shown.length,tag:shown[0].options.tag,opened}
})()`);
  expect(result).toEqual({
    count: 1,
    tag: "demo-100",
    opened: "http://127.0.0.1:4197/?matchId=demo&seq=100",
  });
});
test("permission is opt-in, alerts register and unsubscribe through the API", async ({
  page,
}) => {
  await page.addInitScript(`window.prompts=0
Object.defineProperty(Notification,'requestPermission',{value:async()=>++window.prompts===1?'denied':'granted'})
let subscription
PushManager.prototype.getSubscription=async()=>subscription
PushManager.prototype.subscribe=async()=>{
 const k=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey'])
 const encode=b=>btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
 const keys={p256dh:encode(new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey))),auth:encode(crypto.getRandomValues(new Uint8Array(16)))}
 return subscription={endpoint:'https://fcm.googleapis.com/fcm/send/fixture',toJSON:()=>({keys}),unsubscribe:async()=>{subscription=null;return true}}
}`);
  await boot(page);
  await btn(page, "Sign in").click();
  await btn(page, "Create account").click();
  await page.getByLabel("Display name").fill("Push fan");
  await page.getByLabel("Email").fill("push@example.test");
  await page.getByLabel("Password").fill("Testing-23488");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create fan account", exact: true })
    .click();
  await expect(page.locator(".user-menu > button")).toBeVisible();
  const alerts = btn(page, "Wicket alerts and installation");
  await alerts.click();
  const enable = btn(page, "Enable wicket alerts");
  await expect(enable).toBeVisible();
  expect(await page.evaluate("window.prompts")).toBe(0);
  await enable.click();
  await expect(page.getByText(/Notifications not allowed/)).toBeVisible();
  await enable.click();
  await expect(page.getByText("Wicket alerts on.")).toBeVisible();
  await page.screenshot({ path: "test-results/alerts.png" });
  await page.keyboard.press("Escape");
  await alerts.click();
  await btn(page, "Disable wicket alerts").click();
  await expect(page.getByText("Wicket alerts off.")).toBeVisible();
});
