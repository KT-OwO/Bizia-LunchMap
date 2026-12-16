import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { api, apiFetch, jsonOptions, useApi } from "../restaurants/api";

type Post = { id: string; restaurantName: string; status: "pending" | "published"; body?: string };
const views = [
  { kind: "photos", status: "pending", label: "確認待ちの写真" },
  { kind: "photos", status: "published", label: "公開中の写真" },
  { kind: "reviews", status: "pending", label: "確認待ちの口コミ" },
  { kind: "reviews", status: "published", label: "公開中の口コミ" },
] as const;

export function Moderation({ token }: { token: string }) {
  const [view, setView] = useState<(typeof views)[number]>(views[0]);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState<string>();
  const endpoint = `/api/admin/${view.kind}`;
  const current = useApi<Post[]>(`${endpoint}?status=${view.status}`, { token });

  async function save(id: string, status: "published" | "rejected") {
    if (busy) return;
    setBusy(id);
    setMessage(undefined);
    try {
      await api(`${endpoint}/${id}`, jsonOptions("PATCH", { status }, token));
      current.reload();
      setMessage({ text: status === "published" ? "投稿を掲載しました。" : "投稿を掲載対象から外しました。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "更新できませんでした。", error: true });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="admin-section">
      <h2>投稿管理</h2>
      <div className="admin-nav" role="group" aria-label="投稿を絞り込む">
        {views.map((option) => (
          <Button key={option.label} type="button" size="s" aria-pressed={view === option} variant={view === option ? "primary" : "secondary"}
            onClick={() => { setMessage(undefined); setView(option); }} disabled={Boolean(busy)}>{option.label}</Button>
        ))}
      </div>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
      {current.loading && <p role="status">投稿を読み込んでいます…</p>}
      {current.error && <p role="alert">{current.error.message} <Button type="button" onClick={current.reload}>再試行</Button></p>}
      {current.data?.length === 0 && <p>該当する投稿はありません。</p>}
      {Boolean(current.data?.length) && (
        <ul className={view.kind === "photos" ? "admin-photo-grid" : "review-list"}>
          {current.data?.map((item) => <li key={item.id}>
            {view.kind === "photos" && <PhotoPreview id={item.id} name={item.restaurantName} token={token} />}
            <p>{item.restaurantName}</p>
            {item.body && <p className="review-body">{item.body}</p>}
            <div className="admin-nav">
              {item.status === "pending" && <Button type="button" size="s" disabled={Boolean(busy)}
                onClick={() => save(item.id, "published")}>掲載する</Button>}
              <Button type="button" size="s" variant="secondary" disabled={Boolean(busy)} onClick={() => {
                const prompt = view.kind === "photos"
                  ? item.status === "pending" ? "この写真を掲載せず、削除しますか？" : "この写真を非公開にして削除しますか？"
                  : "この口コミを掲載対象から外しますか？";
                if (window.confirm(prompt)) void save(item.id, "rejected");
              }}>{item.status === "pending" ? "掲載しない" : view.kind === "photos" ? "削除する" : "公開を取り下げる"}</Button>
            </div>
          </li>)}
        </ul>
      )}
    </section>
  );
}

function PhotoPreview({ id, name, token }: { id: string; name: string; token: string }) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    apiFetch(`/api/admin/photos/${id}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }).then((response) => response.blob()).then((blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setSource(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, token]);
  if (failed) return <p>写真を読み込めませんでした。</p>;
  return source ? <img src={source} alt={`${name}の投稿写真`} /> : <p>写真を読み込んでいます…</p>;
}
