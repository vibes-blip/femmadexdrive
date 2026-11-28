export function normalizeRouteGeometry(geometry){
 if(!geometry||!["LineString","MultiLineString"].includes(geometry.type))return null;
 const lines=geometry.type==="LineString"?[geometry.coordinates]:geometry.coordinates;
 if(!Array.isArray(lines)||!lines.length)return null;
 let pointCount=0;
 const coordinates=[];
 for(const line of lines){
  if(!Array.isArray(line)||line.length<2)return null;
  const normalized=[];
  for(const point of line){
   if(!Array.isArray(point)||point.length<2)return null;
   const [longitude,latitude]=point;
   if(typeof longitude!=="number"||typeof latitude!=="number"||
    !Number.isFinite(longitude)||!Number.isFinite(latitude)||
    longitude < -180||longitude > 180||latitude < -90||latitude > 90)return null;
   normalized.push([longitude,latitude]);
   pointCount++;
   if(pointCount>20000)return null;
  }
  coordinates.push(normalized);
 }
 return geometry.type==="LineString"
  ?{type:"LineString",coordinates:coordinates[0]}
  :{type:"MultiLineString",coordinates};
}

export function combineRouteGeometries(...geometries){
 const lines=geometries.flatMap(geometry=>{
  const normalized=normalizeRouteGeometry(geometry);
  if(!normalized)return [];
  return normalized.type==="LineString"?[normalized.coordinates]:normalized.coordinates;
 });
 return lines.length?normalizeRouteGeometry({type:"MultiLineString",coordinates:lines}):null;
}
