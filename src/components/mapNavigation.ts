export type MapTransform = { panX: number; panY: number; zoom: number };
export type MapPoint = { x: number; y: number };
export type MapViewport = { width: number; height: number };

export const MIN_MAP_ZOOM = 0.35;
export const MAX_MAP_ZOOM = 8;

/** Zoom around a screen-space anchor so the point under the cursor stays fixed. */
export function zoomMapAtPoint(transform: MapTransform, anchor: MapPoint, viewport: MapViewport, requestedZoom: number): MapTransform {
  const zoom = Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, requestedZoom));
  const baseScale = Math.min(viewport.width, viewport.height) * 0.40 / 1.68;
  const centerX = viewport.width / 2 + transform.panX;
  const centerY = viewport.height / 2 + transform.panY;
  const worldX = (anchor.x - centerX) / (baseScale * transform.zoom);
  const worldY = (anchor.y - centerY) / (baseScale * transform.zoom);
  return {
    zoom,
    panX: transform.panX + worldX * baseScale * (transform.zoom - zoom),
    panY: transform.panY + worldY * baseScale * (transform.zoom - zoom)
  };
}

/** Pan the selected world-space point to the centre without changing zoom. */
export function centerMapOnPoint(transform: MapTransform, point: MapPoint, viewport: MapViewport): MapTransform {
  const baseScale = Math.min(viewport.width, viewport.height) * 0.40 / 1.68;
  return {
    ...transform,
    panX: viewport.width / 2 - point.x * baseScale * transform.zoom,
    panY: viewport.height / 2 - point.y * baseScale * transform.zoom
  };
}
