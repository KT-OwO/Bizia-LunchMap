"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Disclosure } from "@/components/ui/Disclosure";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { areaOptions, categories, restaurants } from "./mock-data";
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
    area: params.get("area") ?? "",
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
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const modalEntry = useRef<string | null>(null);

  const results = useMemo(() => searchRestaurants(restaurants, filters), [filters]);
  const requestedPage = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const pageItems = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectedId = searchParams.get("restaurant");
  const selected = selectedId ? restaurants.find((item) => item.id === selectedId) : undefined;
  const view = searchParams.get("view") === "map" ? "map" : "list";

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

  function openRestaurant(item: Restaurant, trigger: HTMLButtonElement) {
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
      <header className="site-header">
        <a className="brand" href="/" aria-label="Bizia LunchMap ホーム"><span className="brand__mark" aria-hidden="true">B</span><span>Bizia <strong>LunchMap</strong></span></a>
        <span className="site-header__note">福岡・博多エリア版</span>
      </header>

      <main>
        <section className="hero" aria-labelledby="page-title">
          <p className="eyebrow">TODAY’S LUNCH, AROUND YOU</p>
          <h1 id="page-title">今日のランチを、<br />近くから見つけよう。</h1>
          <p>エリア、気分、予算から24件の架空サンプルを比較できます。</p>
        </section>

        <SearchPanel key={`${filters.area}|${filters.q}|${filters.category}|${filters.maxBudget}|${filters.sort}`} filters={filters} navigate={navigate} />

        <div className="results-toolbar">
          <div><p className="eyebrow">LUNCH SPOTS</p><h2 id="results-heading" tabIndex={-1}>{filters.area || "すべてのエリア"}のランチ <span>{results.length}件</span></h2></div>
          <div className="view-switch" aria-label="表示切り替え"><Button type="button" size="s" variant={view === "list" ? "secondary" : "ghost"} aria-pressed={view === "list"} onClick={() => navigate({ view: "list" }, "replace")}>一覧</Button><Button type="button" size="s" variant={view === "map" ? "secondary" : "ghost"} aria-pressed={view === "map"} onClick={() => navigate({ view: "map" }, "replace")}>地図</Button></div>
        </div>

        <div className="results-layout" data-view={view}>
          <section className="restaurant-list" aria-label="検索結果一覧">
            {pageItems.length ? pageItems.map((item) => <RestaurantCard key={item.id} item={item} selected={item.id === selectedId} onOpen={openRestaurant} />) : <div className="empty-state"><p className="eyebrow">NO RESULTS</p><h3>条件に合うお店がありません</h3><p>エリアや予算を広げるか、キーワードを短くしてお試しください。</p><Button type="button" variant="secondary" onClick={() => navigate({ area: null, q: null, category: null, maxBudget: null, sort: null, page: null })}>条件をクリア</Button></div>}
            {results.length > PAGE_SIZE && <nav className="pagination" aria-label="検索結果のページ"><Button type="button" variant="ghost" disabled={page <= 1} onClick={() => navigate({ page: String(page - 1) })}>前へ</Button><span>{page} / {pageCount}ページ</span><Button type="button" variant="ghost" disabled={page >= pageCount} onClick={() => navigate({ page: String(page + 1) })}>次へ</Button></nav>}
          </section>
          <MapPanel items={pageItems} selectedId={selectedId} onOpen={openRestaurant} />
        </div>
      </main>

      <footer><p>掲載内容はUI検証用の架空データです。実在の店舗・住所とは関係ありません。</p></footer>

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
  const [locating, setLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState("");

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    navigate({ ...draft, page: null, restaurant: null });
  }

  function useCurrentLocation() {
    setLocating(true);
    setLocationStatus("現在地を確認しています…");
    window.setTimeout(() => {
      setDraft((current) => ({ ...current, area: "博多駅" }));
      setLocating(false);
      setLocationStatus("デモでは現在地に近いエリアとして博多駅を選択しました。検索ボタンで確定してください。");
    }, 500);
  }

  return <form className="search-panel" onSubmit={submitSearch} aria-label="ランチ検索条件"><div className="search-panel__primary"><Select label="エリア" id="area" value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}><option value="">すべてのエリア</option>{areaOptions.map((area) => <option key={area}>{area}</option>)}</Select><TextInput label="店名・キーワード" id="query" type="search" placeholder="例：うどん、定食" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} /><Button type="submit" className="search-submit">検索する</Button><Button type="button" variant="secondary" onClick={useCurrentLocation} disabled={locating}>{locating ? "取得中…" : "現在地から"}</Button></div><Disclosure label="ジャンル・予算などの条件"><AdvancedFields idPrefix="mobile" draft={draft} setDraft={setDraft} /></Disclosure><div className="search-panel__advanced"><AdvancedFields idPrefix="desktop" draft={draft} setDraft={setDraft} /></div>{locationStatus && <p className="location-status" role="status">{locationStatus}</p>}</form>;
}

function AdvancedFields({ idPrefix, draft, setDraft }: { idPrefix: string; draft: SearchFilters; setDraft: (value: SearchFilters) => void }) {
  return <div className="advanced-fields"><Select label="ジャンル" id={`${idPrefix}-category`} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}><option value="">すべて</option>{categories.map((category) => <option key={category}>{category}</option>)}</Select><Select label="予算上限" id={`${idPrefix}-max-budget`} value={draft.maxBudget} onChange={(e) => setDraft({ ...draft, maxBudget: e.target.value })}><option value="">指定なし</option><option value="1000">1,000円</option><option value="1400">1,400円</option><option value="1800">1,800円</option></Select><Select label="並び順" id={`${idPrefix}-sort`} value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })}><option value="name">店名順</option><option value="budget">予算が低い順</option></Select></div>;
}

function RestaurantCard({ item, selected, onOpen }: { item: Restaurant; selected: boolean; onOpen: (item: Restaurant, trigger: HTMLButtonElement) => void }) {
  return <article className={`restaurant-card ${selected ? "is-selected" : ""}`}><div className="restaurant-card__image" aria-hidden="true"><span>{item.category}</span></div><div className="restaurant-card__body"><div className="tag-row"><span className="app-tag">{item.category}</span><span className="app-tag app-tag--quiet">{item.area}</span></div><h3>{item.name}</h3><p>{item.description}</p><dl><div><dt>ランチ予算</dt><dd>{budgetLabel(item)}</dd></div><div><dt>営業時間</dt><dd>{item.hours ?? "未確認"}</dd></div></dl><Button type="button" variant="tertiary" onClick={(event) => onOpen(item, event.currentTarget)}>詳しく見る <span aria-hidden="true">→</span></Button></div></article>;
}

function MapPanel({ items, selectedId, onOpen }: { items: Restaurant[]; selectedId: string | null; onOpen: (item: Restaurant, trigger: HTMLButtonElement) => void }) {
  return <section className="map-panel" aria-label="地図表示（代替）"><div className="map-panel__grid" aria-hidden="true" /><p className="map-panel__notice">地図サービス選定前の代替表示 · このページの{items.length}件</p>{items.map((item, index) => <button key={item.id} type="button" className={`map-marker ${item.id === selectedId ? "is-selected" : ""}`} style={{ left: `${item.x}%`, top: `${item.y}%` }} aria-label={`${item.name}の詳細を表示`} title={item.name} onClick={(event) => onOpen(item, event.currentTarget)}><span>{index + 1}</span></button>)}</section>;
}

function RestaurantDetail({ item, onClose }: { item: Restaurant; onClose: () => void }) {
  return <><div className="dialog-hero"><p>{item.area} · {item.category}</p><Button type="button" variant="ghost" size="s" className="dialog-close" aria-label="詳細を閉じる" onClick={onClose} autoFocus>×</Button></div><div className="dialog-content"><p className="eyebrow">RESTAURANT DETAIL</p><h2 id="restaurant-dialog-title">{item.name}</h2><p className="dialog-lead">{item.description}</p><dl className="detail-list"><div><dt>住所</dt><dd>{item.address}</dd></div><div><dt>ランチ予算</dt><dd>{budgetLabel(item)}</dd></div><div><dt>営業時間</dt><dd>{item.hours ?? "未確認（来店前にご確認ください）"}</dd></div>{item.phone && <div><dt>電話</dt><dd>{item.phone}</dd></div>}<div><dt>情報確認日</dt><dd>{item.checkedAt}</dd></div></dl>{item.website && <a className="mds--link" href={item.website} target="_blank" rel="noreferrer">公式サイト（デモ）を開く ↗</a>}<p className="dialog-disclaimer">この店舗情報はUI検証用の架空データです。</p></div></>;
}
