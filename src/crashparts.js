import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Small prebuilt internals, revealed only when the enclosing fuselage breaks.
// These are visual stand-ins rather than a second copy of the intact aircraft.
export function internalCrashParts(frame) {
  const steel=new THREE.MeshStandardMaterial({color:0x333a40,metalness:.7,roughness:.64});
  const aluminum=new THREE.MeshStandardMaterial({color:0x889098,metalness:.65,roughness:.58});
  const painted=new THREE.MeshStandardMaterial({color:0x687568,metalness:.35,roughness:.8});
  function joined(pieces){const geometry=mergeGeometries(pieces);for(const piece of pieces)piece.dispose();return geometry;}
  const bracket=joined([new THREE.BoxGeometry(.48,.06,.3),new THREE.BoxGeometry(.06,.32,.3).translate(-.21,.13,0)]);
  const rib=joined([new THREE.BoxGeometry(.95,.05,.06),new THREE.BoxGeometry(.05,.25,.06).translate(-.45,.1,0),new THREE.BoxGeometry(.05,.18,.06).translate(.45,.065,0)]);
  const sheet=new THREE.BoxGeometry(.72,.025,.48,3,1,2),vertices=sheet.attributes.position;
  for(let i=0;i<vertices.count;i++)vertices.setY(i,vertices.getY(i)+Math.abs(vertices.getX(i))*.32+Math.sin(vertices.getZ(i)*9)*.025);
  sheet.computeVertexNormals();
  const block=new THREE.BoxGeometry(.58,.52,.95);
  const ribs=[];
  for(let i=0;i<4;i++){const rib=new THREE.BoxGeometry(.68,.08,.07);rib.translate(0,.24,-.33+i*.22);ribs.push(rib);}
  const engine=mergeGeometries([block,...ribs]);block.dispose();for(const rib of ribs)rib.dispose();
  const definitions=[
    [engine,steel,'engine block',new THREE.Vector3(0,-.05,-1.8),65],
    [new THREE.CylinderGeometry(.17,.23,.65,10),steel,'engine cylinder',new THREE.Vector3(.28,.12,-2.35),55],
    [new THREE.CylinderGeometry(.07,.1,.95,8),aluminum,'shaft',new THREE.Vector3(-.25,-.12,-2.1),45],
    [new THREE.BoxGeometry(.38,.3,.32),steel,'gearbox',new THREE.Vector3(0,-.13,-2.6),60],
    [new THREE.TorusGeometry(.22,.045,5,10,Math.PI*1.35),aluminum,'bent pipe',new THREE.Vector3(.31,0,-1.1),15],
    [new THREE.TorusGeometry(.29,.055,5,12),steel,'bearing ring',new THREE.Vector3(-.15,.03,-1.6),32],
    [bracket,aluminum,'mounting bracket',new THREE.Vector3(-.29,-.15,-1.3),17],
    [rib,painted,'airframe rib',new THREE.Vector3(0,-.1,.8),9],
    [sheet,painted,'bent skin',new THREE.Vector3(.2,.1,1.4),5],
    [new THREE.CylinderGeometry(.11,.11,.42,8),aluminum,'reservoir',new THREE.Vector3(-.2,.1,.3),14],
  ];
  frame.updateWorldMatrix(true,false);
  return definitions.map(([geometry,material,kind,position,density])=>{
    geometry.center();geometry.computeBoundingBox();geometry.computeBoundingSphere();const half=geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
    const mesh=new THREE.Mesh(geometry,material);mesh.name=`Broken ${kind}`;
    mesh.position.copy(position).applyMatrix4(frame.matrixWorld);mesh.quaternion.copy(frame.getWorldQuaternion(new THREE.Quaternion()));
    return {mesh,half,kind,density,area:4*(half.x*half.y+half.x*half.z+half.y*half.z)};
  });
}
