"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { areaOptions, categories, restaurants } from "./mock-data";
import { MapPanel } from "./MapPanel";
import { budgetLabel, searchRestaurants } from "./search";
import type { Restaurant, SearchFilters } from "./types";

const PAGE_SIZE = 20;
const SEARCH_CHANGE = "lunchmap:searchchange";

function subscribeToSearch(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(SEARCH_CHANGE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(SEARCH_CHANGE, onChange);
  };
}

function getSearch() {
  return window.location.search;
}

function getServerSearch() {
  return "";
}

function paramsToFilters(params: URLSearchParams): SearchFilters {
  return {
    area: areaOptions.find((area) => area === params.get("area")) ?? "",
    q: params.get("q") ?? "",
    category: params.get("category") ?? "",
    maxBudget: params.get("maxBudget") ?? "",
    sort: params.get("sort") ?? "name",
  };
}

export function LunchMap() {
  const search = useSyncExternalStore(subscribeToSearch, getSearch, getServerSearch);
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const filters = useMemo(() => paramsToFilters(searchParams), [searchParams]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const modalEntry = useRef<string | null>(null);

  const results = useMemo(() => searchRestaurants(restaurants, filters), [filters]);
  const requestedPage = Math.max(1, Math.floor(Number(searchParams.get("page"))) || 1);
  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const pageItems = useMemo(() => results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [results, page]);
  const selectedId = searchParams.get("restaurant");
  const selected = selectedId ? restaurants.find((item) => item.id === selectedId) : undefined;
  const view = searchParams.get("view") === "list" ? "list" : "map";

  function navigate(updates: Record<string, string | null>, method: "push" | "replace" = "push", modalToken?: string) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(updates).forEach(([key, value]) => value ? params.set(key, value) : params.delete(key));
    const url = params.size ? `/?${params.toString()}` : "/";
    if (url === window.location.pathname + window.location.search) return;
    const state = modalToken ? { lunchMapModal: modalToken } : null;
    if (method === "push") window.history.pushState(state, "", url);
    else window.history.replaceState(state, "", url);
    window.dispatchEvent(new Event(SEARCH_CHANGE));
  }

  function openRestaurant(item: Restaurant, trigger: HTMLElement) {
    triggerRef.current = trigger;
    modalEntry.current ??= String(window.performance.timeOrigin);
    navigate({ restaurant: item.id }, "push", modalEntry.current);
  }

  function closeRestaurant() {
    if (!selectedId) return;
    dialogRef.current?.close();
    document.body.classList.remove("modal-open");
    if (modalEntry.current && window.history.state?.lunchMapModal === modalEntry.current) {
      window.history.back();
    } else {
      navigate({ restaurant: null }, "replace");
    }
    window.setTimeout(() => (triggerRef.current?.isConnected ? triggerRef.current.focus() : document.querySelector<HTMLElement>("#results-heading")?.focus()), 0);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedId) {
      if (!dialog.open) dialog.showModal();
      document.body.classList.add("modal-open");
    } else if (!selectedId && dialog.open) {
      dialog.close();
      document.body.classList.remove("modal-open");
      window.setTimeout(() => triggerRef.current?.focus(), 0);
    }
    return () => document.body.classList.remove("modal-open");
  }, [selectedId]);

  return (
    <div className="app-shell">
      <main className="map-workspace" data-view={view}>
        <div className="map-sidebar">
          <header className="site-header">
            <h1 className="brand-heading">
              <a className="brand" href="/" aria-label="Bizia LunchMap ホーム">
                <span className="brand__mark" aria-hidden="true">B</span>
                <span>Bizia <strong>LunchMap</strong><small>北九州市小倉北区</small></span>
              </a>
            </h1>
            <div className="view-switch" role="group" aria-label="表示切り替え">
              <Button type="button" size="s" variant={view === "map" ? "secondary" : "ghost"} aria-pressed={view === "map"} onClick={() => navigate({ view: null }, "replace")}>地図</Button>
              <Button type="button" size="s" variant={view === "list" ? "secondary" : "ghost"} aria-pressed={view === "list"} onClick={() => navigate({ view: "list" }, "replace")}>一覧</Button>
            </div>
          </header>

          <div className="sidebar-content">
            <SearchPanel key={JSON.stringify(filters)} filters={filters} navigate={navigate} />
            <div className="results-toolbar">
              <h2 id="results-heading" tabIndex={-1}>検索結果 <span aria-live="polite">{results.length}件</span></h2>
              <p>サンプル店舗</p>
            </div>
            <section className="restaurant-list" aria-labelledby="results-heading">
              {pageItems.length ? pageItems.map((item) => (
                <RestaurantCard key={item.id} item={item} selected={item.id === selectedId} onOpen={openRestaurant} />
              )) : (
                <div className="empty-state">
                  <h3>条件に合うお店がありません</h3>
                  <p>エリアや予算を広げるか、キーワードを短くしてお試しください。</p>
                  <Button type="button" variant="secondary" onClick={() => navigate({ area: null, q: null, category: null, maxBudget: null, sort: null, page: null })}>条件をクリア</Button>
                </div>
              )}
              {pageCount > 1 && (
                <nav className="pagination" aria-label="検索結果のページ">
                  <Button type="button" variant="ghost" disabled={page <= 1} onClick={() => navigate({ page: String(page - 1) })}>前へ</Button>
                  <span>{page} / {pageCount}ページ</span>
                  <Button type="button" variant="ghost" disabled={page >= pageCount} onClick={() => navigate({ page: String(page + 1) })}>次へ</Button>
                </nav>
              )}
            </section>
          </div>
        </div>
        <MapPanel items={pageItems} area={filters.area} onOpen={openRestaurant} />
      </main>

      <Dialog ref={dialogRef} aria-labelledby="restaurant-dialog-title" onCancel={(event) => { event.preventDefault(); closeRestaurant(); }} onClick={(event) => { if (event.target === event.currentTarget) closeRestaurant(); }}>
        <div className="dialog-card">
          {selected ? <RestaurantDetail item={selected} onClose={closeRestaurant} /> : <div className="dialog-error"><p className="eyebrow">NOT FOUND</p><h2 id="restaurant-dialog-title">お店が見つかりません</h2><p>指定されたお店は存在しないか、現在は表示できません。</p><Button type="button" autoFocus onClick={closeRestaurant}>検索結果へ戻る</Button></div>}
        </div>
      </Dialog>
    </div>
  );
}

function SearchPanel({ filters, navigate }: { filters: SearchFilters; navigate: (updates: Record<string, string | null>, method?: "push" | "replace") => void }) {
  const [draft, setDraft] = useState(filters);

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    navigate({ ...draft, page: null, restaurant: null });
  }

  return (
    <form className="search-panel" onSubmit={submitSearch} aria-label="ランチ検索条件">
      <TextInput label="店名・キーワード" id="query" type="search" placeholder="うどん、定食など" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
      <div className="filter-fields">
        <Select label="エリア" id="area" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
          <option value="">小倉北区全体</option>
          {areaOptions.map((area) => <option key={area}>{area}</option>)}
        </Select>
        <Select label="ジャンル" id="category" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
          <option value="">すべて</option>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </Select>
        <Select label="予算上限" id="max-budget" value={draft.maxBudget} onChange={(e) => setDraft({ ...draft, maxBudget: e.target.value })}>
          <option value="">指定なし</option><option value="1000">1,000円</option><option value="1400">1,400円</option><option value="1800">1,800円</option>
        </Select>
        <Select label="並び順" id="sort" value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })}>
          <option value="name">店名順</option><option value="budget">予算が低い順</option>
        </Select>
      </div>
      <Button type="submit" className="search-submit">検索する</Button>
    </form>
  );
}

function RestaurantCard({ item, selected, onOpen }: { item: Restaurant; selected: boolean; onOpen: (item: Restaurant, trigger: HTMLElement) => void }) {
  return (
    <article className="restaurant-card">
      <button type="button" className={`restaurant-card__button ${selected ? "is-selected" : ""}`} onClick={(event) => onOpen(item, event.currentTarget)}>
        <span className="restaurant-card__category">{item.category}</span>
        <span className="restaurant-card__info"><strong>{item.name}</strong><small>{item.area} · {budgetLabel(item)}</small></span>
        <span className="restaurant-card__arrow" aria-hidden="true">›</span>
      </button>
    </article>
  );
}

function RestaurantDetail({ item, onClose }: { item: Restaurant; onClose: () => void }) {
  return <><div className="dialog-hero"><p>{item.area} · {item.category}</p><Button type="button" variant="ghost" size="s" className="dialog-close" aria-label="詳細を閉じる" onClick={onClose} autoFocus>×</Button></div><div className="dialog-content"><p className="eyebrow">RESTAURANT DETAIL</p><h2 id="restaurant-dialog-title">{item.name}</h2><p className="dialog-lead">{item.description}</p><dl className="detail-list"><div><dt>住所</dt><dd>{item.address}</dd></div><div><dt>ランチ予算</dt><dd>{budgetLabel(item)}</dd></div><div><dt>営業時間</dt><dd>{item.hours ?? "未確認（来店前にご確認ください）"}</dd></div>{item.phone && <div><dt>電話</dt><dd>{item.phone}</dd></div>}<div><dt>情報確認日</dt><dd>{item.checkedAt}</dd></div></dl>{item.website && <a className="mds--link" href={item.website} target="_blank" rel="noreferrer">公式サイト（デモ）を開く ↗</a>}<p className="dialog-disclaimer">この店舗情報はUI検証用の架空データです。</p></div></>;
}
