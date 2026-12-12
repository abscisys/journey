// Journey harness — 3D mapping agent (stub).
// GPS -> route -> elevation -> imagery -> 3D model pipeline; tile
// management; georeferencing; OSM building extrusion.
export const mappingAgent = {
  id: '3d-mapping',
  responsibilities: [
    'Route resolution (OSRM / Valhalla / OpenRouteService)',
    'Elevation sampling (OpenTopoData / SRTM)',
    'Satellite tile fetching & caching',
    'OSM building footprint -> 3D extrusion',
    'Street imagery projection (Mapillary / KartaView)',
  ],
  status: 'stub',
};
