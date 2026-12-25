import { useEffect, useState, type ReactNode } from "react";
import { ArrowUp, RefreshCw } from "lucide-react";
export function Retry({ retry }: { retry: () => unknown }) {
  return (
    <div role="alert" className="notice">
      Couldn’t refresh this section.{" "}
      <button onClick={() => retry()}>
        <RefreshCw />
        Retry
      </button>
    </div>
  );
}
export function History<T>({
  items,
  id,
  render,
  title,
}: {
  items: T[];
  id: (item: T) => string;
  render: (item: T) => ReactNode;
  title: string;
}) {
  const [paused, set] = useState<T[] | null>(null);
  const [limit, more] = useState(20);
  const list = paused ?? items;
  const [node, ref] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    function watch() {
      if (
        node &&
        node.getBoundingClientRect().top <
          (matchMedia("(max-width:900px) and (min-height:501px)").matches
            ? 200
            : 0)
      )
        set((old) => old ?? items);
    }
    window.addEventListener("scroll", watch);
    return () => window.removeEventListener("scroll", watch);
  }, [items, node]);
  return (
    <div ref={ref} className="history">
      <div className="row">
        <h2>{title}</h2>
        <button className="small" onClick={() => set(paused ? null : items)}>
          {paused ? "Resume" : "Pause"}
        </button>
      </div>
      {paused && (
        <button
          className="jump"
          onClick={() => {
            set(null);
            more(20);
            node?.scrollIntoView({ block: "start" });
          }}
        >
          <ArrowUp />
          Jump to live
        </button>
      )}
      {!list.length && (
        <p className="empty">
          {title === "Fan chat"
            ? "No messages yet. Start the conversation."
            : "Waiting for the first ball."}
        </p>
      )}
      {list.slice(0, Math.min(limit, 320)).map((item) => (
        <div className="entry" key={id(item)}>
          {render(item)}
        </div>
      ))}
      {list.length > limit && limit < 320 && (
        <button
          className="small"
          onClick={() => {
            set(list);
            more(limit + 20);
          }}
        >
          Show older
        </button>
      )}
    </div>
  );
}
