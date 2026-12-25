// Keep a short, durable receipt list so duplicate push deliveries stay silent.
async function remember(id) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("krikbuzz-alerts", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("receipts");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("receipts", "readwrite"),
        store = tx.objectStore("receipts"),
        read = store.get("seen");
      let fresh = false;
      read.onsuccess = () => {
        const list = read.result ?? [];
        if (!list.includes(id)) {
          fresh = true;
          store.put([...list.slice(-127), id], "seen");
        }
      };
      tx.oncomplete = () => resolve(fresh);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data;
      try {
        data = event.data?.json();
      } catch {
        return;
      }
      if (
        data?.type !== "wicket" ||
        data.matchId !== "demo" ||
        !Number.isSafeInteger(data.seq) ||
        data.seq <= 0 ||
        typeof data.body !== "string"
      )
        return;
      const tag = "demo-" + data.seq;
      if (!(await remember(tag).catch(() => true))) return;
      await self.registration.showNotification("Wicket! · Krikbuzz", {
        body: data.body.slice(0, 240),
        icon: "/icon-192.png",
        tag,
        renotify: false,
        data: { seq: data.seq },
      });
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = new URL("/?matchId=demo", self.location.origin);
      target.searchParams.set("seq", String(event.notification.data.seq));
      const tabs = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tab = tabs.find((t) => new URL(t.url).origin === target.origin);
      if (tab) {
        await tab.focus();
        if (new URL(tab.url).pathname !== "/") await tab.navigate(target.href);
      } else await self.clients.openWindow(target.href);
    })(),
  );
});
