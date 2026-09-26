// Exact support queries for morphing meshes. Bounds include every active morph
// delta, so pruning cannot discard a vertex that becomes exposed as wings flex.
export function buildSupportTree(geometry){
  const position=geometry.attributes.position,targets=geometry.morphAttributes.position||[],relative=geometry.morphTargetsRelative;
  const base=new Float64Array(position.count*3),deltas=targets.map(()=>new Float64Array(base.length));
  for(let i=0;i<position.count;i++)for(let axis=0;axis<3;axis++){
    const key=i*3+axis,value=position.getComponent(i,axis);base[key]=value;
    for(let j=0;j<targets.length;j++)deltas[j][key]=targets[j].getComponent(i,axis)-(relative?0:value);
  }
  const arrays=[base,...deltas];
  function build(ids){
    const bounds=new Float64Array(arrays.length*6);
    for(let j=0;j<arrays.length;j++){
      const a=arrays[j],o=j*6;bounds.set([Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],o);
      for(const i of ids)for(let k=0;k<3;k++){const value=a[i*3+k];bounds[o+k]=Math.min(bounds[o+k],value);bounds[o+3+k]=Math.max(bounds[o+3+k],value);}
    }
    const node={bounds,ids:null,left:null,right:null};
    if(ids.length<=16){node.ids=ids;return node;}
    let axis=0;for(let k=1;k<3;k++)if(bounds[k+3]-bounds[k]>bounds[axis+3]-bounds[axis])axis=k;
    ids.sort((a,b)=>base[a*3+axis]-base[b*3+axis]);const mid=ids.length>>1;
    node.left=build(ids.slice(0,mid));node.right=build(ids.slice(mid));return node;
  }
  return {root:build(Array.from({length:position.count},(_,i)=>i)),base,deltas};
}

const stack=[];
export function supportVertex(tree,weights,x,y,z,out){
  function upper(node){
    const b=node.bounds;let value=x*b[x>=0?3:0]+y*b[y>=0?4:1]+z*b[z>=0?5:2];
    for(let j=0;j<tree.deltas.length;j++){
      const w=weights[j]||0;if(!w)continue;const o=(j+1)*6,dx=x*w,dy=y*w,dz=z*w;
      value+=dx*b[o+(dx>=0?3:0)]+dy*b[o+(dy>=0?4:1)]+dz*b[o+(dz>=0?5:2)];
    }
    return value;
  }
  let best=-Infinity,bestIndex=Infinity;stack.length=0;stack.push(tree.root);
  while(stack.length){
    const node=stack.pop();if(upper(node)<best-1e-10)continue;
    if(node.ids){
      for(const index of node.ids){const i=index*3;let px=tree.base[i],py=tree.base[i+1],pz=tree.base[i+2];
        for(let j=0;j<tree.deltas.length;j++){const w=weights[j]||0;if(!w)continue;const d=tree.deltas[j];px+=w*d[i];py+=w*d[i+1];pz+=w*d[i+2];}
        const score=px*x+py*y+pz*z;
        if(score>best||(score===best&&index<bestIndex)){best=score;bestIndex=index;out.set(px,py,pz);}
      }
    }else{
      const a=upper(node.left),b=upper(node.right);
      if(a>b){if(b>=best-1e-10)stack.push(node.right);if(a>=best-1e-10)stack.push(node.left);}
      else{if(a>=best-1e-10)stack.push(node.left);if(b>=best-1e-10)stack.push(node.right);}
    }
  }
  return out;
}
