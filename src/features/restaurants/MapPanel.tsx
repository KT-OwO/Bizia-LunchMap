import { useEffect, useEffectEvent, useRef, useState } from "react";
import { LngLatBounds, Map, Marker, MercatorCoordinate, NavigationControl, type LngLatLike } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import biziaIconUrl from "../../../icons/bizia-icon.png";
import { districtStyle } from "./kokurakita-map";
import { areaCenters, areaOptions } from "./mock-data";
import type { Restaurant } from "./types";

// BIZIA KOKURA（魚町3丁目5-5）と、泉台4丁目の図形中心点。
const biziaLocation: LngLatLike = [130.880622, 33.882213];
const southwest: LngLatLike = [130.848307, 33.863379];
const projectedCenter = MercatorCoordinate.fromLngLat(biziaLocation);
const projectedSouthwest = MercatorCoordinate.fromLngLat(southwest);
const widthAtZoomZero = 2 * (projectedCenter.x - projectedSouthwest.x) * 512;
const heightAtZoomZero = 2 * (projectedSouthwest.y - projectedCenter.y) * 512;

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
  instance.jumpTo({ center: biziaLocation, zoom: instance.getMinZoom() });
}

function toLngLat([latitude, longitude]: Restaurant["location"]): LngLatLike {
  return [longitude, latitude];
}

export function MapPanel({ items, area, onOpen }: {
  items: Restaurant[];
  area: string;
  onOpen: (item: Restaurant, trigger: HTMLElement) => void;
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
        zoom: minZoom,
        minZoom,
        maxZoom: 19,
        maxBounds: viewportBounds,
        maxPitch: 0,
        trackResize: false,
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
      const zoom = instance.getZoom();
      const center = instance.getCenter();
      const wasAtMinimum = zoom <= instance.getMinZoom() + 1e-6;
      instance.setMinZoom(minZoom);
      instance.resize();
      if (wasAtMinimum) instance.jumpTo({ center, zoom: minZoom });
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
      element.title = item.name;
      const pin = new Marker({ element }).setLngLat(toLngLat(item.location)).addTo(instance);
      element.setAttribute("aria-label", `${item.name}の詳細を表示（サンプル）`);
      element.addEventListener("click", () => openRestaurant(item, element));
      return pin;
    });
    return () => { pins.forEach((pin) => pin.remove()); };
  }, [items]);

  return (
    <section className="map-panel" aria-label="北九州市小倉北区の地図">
      <div className="map-panel__canvas" ref={container} />
      <div className="map-panel__legend"><span aria-hidden="true" /> サンプル店舗</div>
      <button className="map-panel__reset" type="button" onClick={() => { if (mapRef.current) resetView(mapRef.current); }}>初期位置に戻る</button>
      {tileError && <p className="map-panel__notice" role="status">地図の一部を読み込めませんでした。店舗は一覧から確認できます。</p>}
    </section>
  );
}
