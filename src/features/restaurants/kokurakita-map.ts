import { layers, namedFlavor } from "@protomaps/basemaps";
import type { FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import { addProtocol, type LayerSpecification, type StyleSpecification } from "maplibre-gl";
import { PMTiles, Protocol } from "pmtiles";
import districtGeoJson from "./kokurakita.geojson?raw";

const district = JSON.parse(districtGeoJson) as FeatureCollection<MultiPolygon>;
const polygons = district.features.flatMap(({ geometry }) => geometry.coordinates);

// Fill the area around the district, including holes in any of its islands.
function rewind(ring: Position[], counterclockwise: boolean) {
  const area = ring.slice(1).reduce((sum, [x, y], index) => {
    const [previousX, previousY] = ring[index];
    return sum + previousX * y - x * previousY;
  }, 0);
  return (area > 0) === counterclockwise ? ring : [...ring].reverse();
}

const mapExtent: Position[] = [[-179, -85], [179, -85], [179, 85], [-179, 85], [-179, -85]];
const outsideDistrict: FeatureCollection<Polygon> = {
  type: "FeatureCollection",
  features: [{
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [mapExtent, ...polygons.map(([coast]) => rewind(coast, false))],
    },
  }, ...polygons.flatMap(([, ...holes]) => holes.map((ring) => ({
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Polygon" as const, coordinates: [rewind(ring, true)] },
  })))],
};

const archiveUrl = new URL(`${import.meta.env.BASE_URL}maps/kokurakita.pmtiles`, window.location.origin).href;
let archive: Promise<ArrayBuffer> | undefined;
const protocol = new Protocol();

// Workers Static Assets serves whole files, so read the small archive once and slice it in memory.
protocol.add(new PMTiles({
  getKey: () => archiveUrl,
  async getBytes(offset, length) {
    archive ??= fetch(archiveUrl).then((response) => {
      if (!response.ok) throw new Error(`PMTiles: HTTP ${response.status}`);
      return response.arrayBuffer();
    }).catch((error: unknown) => {
      archive = undefined;
      throw error;
    });
    return { data: (await archive).slice(offset, offset + length) };
  },
}));
addProtocol("pmtiles", protocol.tile);

const light = namedFlavor("light");
const basemapLayers = layers("protomaps", light, { lang: "ja" }).map<LayerSpecification>((layer) => {
  if (layer.type !== "symbol" || layer.id !== "pois") return layer;

  return {
    ...layer,
    filter: [
      "all",
      [">=", ["zoom"], ["+", ["get", "min_zoom"], 0]],
      ["in", ["get", "kind"], ["literal", ["station", "bus_stop", "ferry_terminal"]]],
    ],
  };
});

export const districtStyle: StyleSpecification = {
  version: 8,
  glyphs: "https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf",
  sprite: "https://protomaps.github.io/basemaps-assets/sprites/v4/light",
  sources: {
    protomaps: {
      type: "vector",
      url: `pmtiles://${archiveUrl}`,
      attribution: '<a href="https://protomaps.com">Protomaps</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    },
    "outside-district": {
      type: "geojson",
      data: outsideDistrict,
      attribution: '<a href="https://geoshape.ex.nii.ac.jp/city/resource/40106A1974.html" title="歴史的行政区域データセットβ版（CODH作成） doi:10.20676/00000447">行政界：Geoshape</a>',
    },
  },
  layers: [
    ...basemapLayers,
    { id: "district-mask", type: "fill", source: "outside-district", paint: { "fill-color": "#eeeae2", "fill-antialias": false } },
    // The district boundary clips the basemap; bring back the sea along its actual coastline.
    {
      id: "ocean-beyond-district",
      type: "fill",
      source: "protomaps",
      "source-layer": "water",
      filter: ["all", ["==", ["geometry-type"], "Polygon"], ["==", ["get", "kind"], "ocean"]],
      paint: { "fill-color": light.water },
    },
  ],
};
