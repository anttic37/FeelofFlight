import * as T from 'three';

// Prepared shards have unique geometry, but share a handful of skins.
// Keep their pivots in the scene for physics, lights and further fractures.
// Only the opaque draws move to a shared multi-draw buffer per skin.
export function debrisBatches(scene){
  const entries=new WeakMap(),batches=[];
  function prepare(warm,renderer){
    if(!renderer?.extensions?.has('WEBGL_multi_draw'))return;
    const pools=new Map();
    for(const mesh of warm.children){
      const g=mesh.geometry,m=mesh.material;
      if(g.index||!g.groups.length||!Array.isArray(m)||!g.attributes.normal||!g.attributes.uv)continue;
      if(g.groups.some(({materialIndex:i})=>!m[i]?.isMeshStandardMaterial||m[i].transparent||m[i].alphaTest>0))continue;
      const casts=g.boundingBox.getSize(new T.Vector3()).lengthSq()>4*1.45;
      for(const group of g.groups){
        const material=m[group.materialIndex],key=material.id*2+Number(casts);
        if(!pools.has(key))pools.set(key,{material,casts,items:[],vertices:0});
        const pool=pools.get(key);
        pool.items.push({g,group});pool.vertices+=group.count;
      }
    }
    for(const {items,vertices,material,casts} of pools.values()){
      const batch=new T.BatchedMesh(items.length,vertices,0,material);
      batch.name='Torn panels';batch.castShadow=casts;
      batch.frustumCulled=false;batch.sortObjects=false;
      batch.perObjectFrustumCulled=true;
      for(const {g,group:{start,count}} of items){
        const slice=new T.BufferGeometry();
        for(const name of ['position','normal','uv']){
          const {array,itemSize:n}=g.attributes[name];
          slice.setAttribute(name,new T.BufferAttribute(array.subarray(start*n,(start+count)*n),n));
        }
        const id=batch.addGeometry(slice);
        if(!entries.has(g))entries.set(g,[]);
        entries.get(g).push({batch,id});
      }
      batches.push(batch);scene.add(batch);
    }
  }
  function hideAll(){
    for(const batch of batches){
      batch.visible=false;batch.userData.active=0;
      for(let i=0;i<batch.maxGeometryCount;i++)batch.setVisibleAt(i,false);
    }
  }
  function sync(mesh){
    const records=entries.get(mesh.geometry);
    if(!records)return;
    mesh.layers.disable(0);
    mesh.updateMatrix();
    for(const {batch,id} of records){
      if(batch.getVisibleAt(id)!==mesh.visible){
        batch.userData.active+=mesh.visible?1:-1;
        batch.visible=batch.userData.active>0;
        batch.setVisibleAt(id,mesh.visible);
      }
      if(mesh.visible)batch.setMatrixAt(id,mesh.matrix);
    }
  }
  function remove(mesh){
    mesh.visible=false;sync(mesh);
  }
  return {prepare,hideAll,sync,remove};
}
