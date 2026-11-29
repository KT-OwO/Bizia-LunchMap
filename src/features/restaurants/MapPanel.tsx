import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { LngLatBounds, Map, Marker, MercatorCoordinate, NavigationControl, type LngLatLike } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import biziaIconUrl from "../../../icons/bizia-icon.png";
import { districtStyle } from "./kokurakita-map";
import { areaCenters, areaOptions } from "./areas";
import type { Bounds, Nearby, RestaurantSummary } from "./types";

// BIZIA KOKURA（魚町3丁目5-5）と、泉台4丁目の図形中心点。
const biziaLocation: LngLatLike = [130.880622, 33.882213];
const southwest: LngLatLike = [130.848307, 33.863379];
const projectedCenter = MercatorCoordinate.fromLngLat(biziaLocation);
const projectedSouthwest = MercatorCoordinate.fromLngLat(southwest);
const widthAtZoomZero = 2 * (projectedCenter.x - projectedSouthwest.x) * 512;
const heightAtZoomZero = 2 * (projectedSouthwest.y - projectedCenter.y) * 512;
// The widest view shows 1.5 times the width and height of the initial view.
const initialZoomOffset = Math.log2(1.5);

// Reflect the southwest corner across the center in the map's projection.
const northeast = new MercatorCoordinate(
  2 * projectedCenter.x - projectedSouthwest.x,
  2 * projectedCenter.y - projectedSouthwest.y,
).toLngLat();
const viewportBounds = new LngLatBounds(southwest, northeast);

function minimumZoom(width: number, height: number) {
  return Math.log2(Math.max(width / widthAtZoomZero, height / heightAtZoomZero)) + 1e-9;
}

function resetView(instance: Map) {
  instance.jumpTo({ center: biziaLocation, zoom: instance.getMinZoom() + initialZoomOffset });
}

function toLngLat([latitude, longitude]: RestaurantSummary["location"]): LngLatLike {
  return [longitude, latitude];
}

function detailOffset(map: HTMLElement, drawer: HTMLDialogElement | null): [number, number] {
  if (!drawer?.open) return [0, 0];
  const mapRect = map.getBoundingClientRect();
  const detailRect = drawer.getBoundingClientRect();
  if (detailRect.width >= mapRect.width) return [0, -Math.max(0, mapRect.bottom - detailRect.top) / 2];
  return [-Math.max(0, mapRect.right - detailRect.left) / 2, 0];
}

export function MapPanel({ items, area, selected, nearby, dialogRef, onOpen, onSearchBounds }: {
  items: RestaurantSummary[];
  area: string;
  selected: RestaurantSummary | undefined;
  nearby: Nearby | undefined;
  dialogRef: RefObject<HTMLDialogElement | null>;
  onOpen: (item: RestaurantSummary, trigger: HTMLElement) => void;
  onSearchBounds: (bounds: Bounds) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const [tileError, setTileError] = useState(false);
  const openRestaurant = useEffectEvent(onOpen);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    // Match MapLibre's fallback dimensions when the mobile list hides the map.
    const minZoom = minimumZoom(element.clientWidth || 400, element.clientHeight || 300);
    let instance: Map;
    try {
      instance = new Map({
        container: element,
        style: districtStyle,
        center: biziaLocation,
        zoom: minZoom + initialZoomOffset,
        minZoom,
        maxZoom: 19,
        maxBounds: viewportBounds,
        maxPitch: 0,
        trackResize: false,
        attributionControl: false,
        renderWorldCopies: false,
        dragRotate: false,
        touchPitch: false,
        locale: {
          "NavigationControl.ZoomIn": "拡大",
          "NavigationControl.ZoomOut": "縮小",
        },
      });
    } catch {
      const notice = window.setTimeout(() => setTileError(true), 0);
      return () => window.clearTimeout(notice);
    }
    mapRef.current = instance;
    instance.on("error", () => setTileError(true));
    instance.touchZoomRotate.disableRotation();
    instance.addControl(new NavigationControl({ showCompass: false }), "bottom-right");

    const landmark = new Image(52, 66);
    landmark.className = "bizia-map-marker";
    landmark.alt = "BIZIA KOKURA（小倉北区魚町3丁目5-5）";
    landmark.src = biziaIconUrl;
    const landmarkMarker = new Marker({ element: landmark, anchor: "bottom" })
      .setLngLat(biziaLocation)
      .addTo(instance);

    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight) return;
      const minZoom = minimumZoom(clientWidth, clientHeight);
      const previousMinZoom = instance.getMinZoom();
      const zoomOffset = instance.getZoom() - previousMinZoom;
      const center = instance.getCenter();
      instance.setMinZoom(minZoom);
      instance.resize();
      if (minZoom !== previousMinZoom) instance.jumpTo({ center, zoom: minZoom + zoomOffset });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      landmarkMarker.remove();
      instance.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = mapRef.current;
    if (!instance) return;
    const selectedArea = areaOptions.find((option) => option === area);
    if (selectedArea) instance.jumpTo({ center: toLngLat(areaCenters[selectedArea]), zoom: 14 });
    else resetView(instance);
  }, [area]);

  useEffect(() => {
    const instance = mapRef.current;
    if (!instance) return;
    const pins = items.map((item) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "sample-map-pin";
      element.dataset.restaurantId = item.id;
      element.title = item.name;
      const pin = new Marker({ element }).setLngLat(toLngLat(item.location)).addTo(instance);
      element.setAttribute("aria-label", `${item.name}の詳細を表示`);
      element.addEventListener("click", () => openRestaurant(item, element));
      return pin;
    });
    return () => { pins.forEach((pin) => pin.remove()); };
  }, [items]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    for (const pin of element.querySelectorAll<HTMLButtonElement>(".sample-map-pin")) {
      pin.classList.toggle("is-selected", pin.dataset.restaurantId === selected?.id);
    }
  }, [items, selected]);

  const selectedId = selected?.id;
  const [selectedLatitude, selectedLongitude] = selected?.location ?? [];
  useEffect(() => {
    const instance = mapRef.current;
    const element = container.current;
    if (!instance || !element || selectedLatitude === undefined || selectedLongitude === undefined) return;

    // Wait for the modal to open before finding the center of the visible map.
    const frame = window.requestAnimationFrame(() => {
      if (!element.clientWidth || !element.clientHeight) return;
      instance.easeTo({
        center: [selectedLongitude, selectedLatitude],
        zoom: Math.max(16.5, instance.getZoom()),
        offset: detailOffset(element, dialogRef.current),
        duration: 380,
      });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      instance.stop();
    };
  }, [selectedId, selectedLatitude, selectedLongitude, dialogRef]);

  useEffect(() => {
    if (nearby) mapRef.current?.jumpTo({ center: [nearby.longitude, nearby.latitude], zoom: 15 });
  }, [nearby]);

  function searchVisibleBounds() {
    const bounds = mapRef.current?.getBounds();
    if (bounds) onSearchBounds([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]);
  }

  return (
    <section className="map-panel" aria-label="北九州市小倉北区の地図">
      <div className="map-panel__canvas" ref={container} />
      <div className="map-panel__legend"><span aria-hidden="true" /> 掲載店舗</div>
      <button className="map-panel__search" type="button" onClick={searchVisibleBounds}>この範囲で検索</button>
      <button className="map-panel__reset" type="button" onClick={() => { if (mapRef.current) resetView(mapRef.current); }}>初期位置に戻る</button>
      <div className="map-panel__credits">
        <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
        <details className="map-panel__info">
          <summary aria-label="地図の出典情報">ⓘ</summary>
          <div className="map-panel__info-content">
            <a href="https://protomaps.com">地図スタイル：Protomaps</a>
            <a href="https://geoshape.ex.nii.ac.jp/city/resource/40106A1974.html" title="歴史的行政区域データセットβ版（CODH作成） doi:10.20676/00000447">行政界：Geoshape</a>
            <a href="https://maplibre.org/">地図描画：MapLibre</a>
          </div>
        </details>
      </div>
      {tileError && <p className="map-panel__notice" role="status">地図の一部を読み込めませんでした。店舗は一覧から確認できます。</p>}
    </section>
  );
}
