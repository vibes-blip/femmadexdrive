import test from "node:test";
import assert from "node:assert/strict";
import {combineRouteGeometries,normalizeRouteGeometry} from "../netlify/functions/_route-geometry.mjs";

test("normalizes valid road route coordinates in GeoJSON longitude-latitude order",()=>{
 const geometry={type:"LineString",coordinates:[[3.4,6.5],[3.5,6.6]]};
 assert.deepEqual(normalizeRouteGeometry(geometry),geometry);
});

test("rejects malformed or out-of-range route coordinates rather than drawing a false path",()=>{
 assert.equal(normalizeRouteGeometry({type:"Point",coordinates:[3.4,6.5]}),null);
 assert.equal(normalizeRouteGeometry({type:"LineString",coordinates:[[3.4,6.5],[181,6.6]]}),null);
 assert.equal(normalizeRouteGeometry({type:"LineString",coordinates:[[3.4,6.5]]}),null);
});

test("combines verified interstate road legs as separate route lines",()=>{
 const first={type:"LineString",coordinates:[[3.4,6.5],[3.5,6.6]]};
 const second={type:"LineString",coordinates:[[7.4,9.5],[7.5,9.6]]};
 assert.deepEqual(combineRouteGeometries(first,second),{
  type:"MultiLineString",
  coordinates:[first.coordinates,second.coordinates]
 });
});
