import * as THREE from 'three';

// Bake the current posed mesh into small spatial chunks. Originals remain untouched
// so resetting can restore the exact rig, materials and morph targets.
export function fracture(object, frame) {
  const buckets = new Map(), materials = [], inverse = frame.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3();
  const cell = 1.05;
  function triangle(v, material, depth = 0) {
    let longest = 0, edge = 0;
    for (let i=0;i<3;i++) { const d=v[i].p.distanceToSquared(v[(i+1)%3].p); if(d>longest){longest=d;edge=i;} }
    // Long sparse triangles must be cut too, otherwise a whole skin panel survives.
    if (longest > cell*cell*1.8 && depth < 8) {
      const a=v[edge],b=v[(edge+1)%3],c=v[(edge+2)%3];
      const mid={p:a.p.clone().lerp(b.p,.5),n:a.n.clone().lerp(b.n,.5).normalize(),uv:a.uv.clone().lerp(b.uv,.5)};
      triangle([a,mid,c],material,depth+1);triangle([mid,b,c],material,depth+1);return;
    }
    const a=v[0].p,b=v[1].p,c=v[2].p;
    const key=`${Math.floor((a.x+b.x+c.x)/(3*cell))},${Math.floor((a.y+b.y+c.y)/(3*cell))},${Math.floor((a.z+b.z+c.z)/(3*cell))}`;
    if(!buckets.has(key))buckets.set(key,new Map());
    const bucket=buckets.get(key);
    if(!bucket.has(material))bucket.set(material,{position:[],normal:[],uv:[]});
    const data=bucket.get(material);
    for(const {p,n,uv} of v){data.position.push(p.x,p.y,p.z);data.normal.push(n.x,n.y,n.z);data.uv.push(uv.x,uv.y);}
  }
  object.traverseVisible(mesh=>{
    if(!mesh.isMesh || !mesh.geometry?.attributes.position)return;
    const g=mesh.geometry,attrs=g.attributes,index=g.index;
    matrix.multiplyMatrices(inverse,mesh.matrixWorld);normalMatrix.getNormalMatrix(matrix);
    const source=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    const posed=new Array(attrs.position.count);
    const groups=g.groups.length?g.groups:[{start:0,count:index?index.count:attrs.position.count,materialIndex:0}];
    for(const group of groups){
      const material=source[group.materialIndex||0];if(!material)continue;
      if(!materials.includes(material))materials.push(material);
      const mi=materials.indexOf(material),end=Math.min(group.start+group.count,index?index.count:attrs.position.count);
      for(let i=group.start;i+2<end;i+=3){
        const vertices=[];
        for(let j=0;j<3;j++){
          const k=index?index.getX(i+j):i+j;
          if(!posed[k]){
            const p=mesh.getVertexPosition(k,new THREE.Vector3()).applyMatrix4(matrix);
            const n=attrs.normal?new THREE.Vector3().fromBufferAttribute(attrs.normal,k).applyNormalMatrix(normalMatrix):new THREE.Vector3(0,1,0);
            const uv=attrs.uv?new THREE.Vector2().fromBufferAttribute(attrs.uv,k):new THREE.Vector2();
            posed[k]={p,n,uv};
          }
          vertices.push(posed[k]);
        }
        triangle(vertices,mi);
      }
    }
  });
  const result=[];
  for(const bucket of buckets.values()){
    const geometry=new THREE.BufferGeometry(),position=[],normal=[],uv=[];
    for(const [material,data] of bucket){geometry.addGroup(position.length/3,data.position.length/3,material);for(const x of data.position)position.push(x);for(const x of data.normal)normal.push(x);for(const x of data.uv)uv.push(x);}
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geometry.computeBoundingBox();
    const center=geometry.boundingBox.getCenter(new THREE.Vector3());
    const half=geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
    geometry.translate(-center.x,-center.y,-center.z);geometry.computeBoundingSphere();
    const mesh=new THREE.Mesh(geometry,materials);mesh.name='Torn airframe fragment';
    mesh.position.copy(center).applyMatrix4(frame.matrixWorld);mesh.quaternion.copy(frame.getWorldQuaternion(new THREE.Quaternion()));
    result.push({mesh,half});
  }
  return result;
}
