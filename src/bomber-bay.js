import * as T from 'three';
import {openDeck} from './cockpit.js';

// The section boundaries coincide with complete rings of the fuselage loft.
// The port and starboard racks share their centres with the animated payload.
export const fortressBay={front:-2,aft:.6,x:.66,y:-1.31,depth:.86,sag:.2,offset:.306,rows:1,pitch:0};
export const stratBay={front:-5.28,aft:3.88,x:1.07,y:-1.82,depth:1.45,sag:.43,offset:.44,rows:4,pitch:2.22};

export function cutBay(shell,segments,bay){
  openDeck(shell,segments,bay.front,bay.aft,bay.rows>1?4:3,true);
}

export function fitBay(plane,hull,tools,bay,skin,frame,trim,shade){
  const {part,mesh,box,rod}=tools;
  const {front,aft,x,y,depth,sag,offset,rows,pitch}=bay;
  const length=aft-front,z=(front+aft)/2;
  plane.bay=bay;
  box(hull,shade,0,y+depth,z,2*x,.085,length);
  box(hull,frame,0,y+depth*.64,z,.091,depth*.72,length);
  box(hull,trim,0,y+depth*.29,z,.13,.048,length);
  for(const s of [-1,1]){
    // Taper the bulkhead to the same arc as the closed doors.
    const wall=mesh(hull,new T.BoxGeometry(2*x,depth,.054,10,1,1),shade,
      0,y+depth*.5,z+s*(length*.5-.024));
    const v=wall.geometry.attributes.position;
    for(let i=0;i<v.count;i++)if(v.getY(i)<0){
      const u=v.getX(i)/x;
      v.setY(i,-depth*.5-sag*(1-u*u)+.017);
    }
    wall.geometry.computeVertexNormals();
    box(hull,frame,s*x,y+depth*.5,z,.105,depth+.09,length);
    box(hull,trim,s*(x-.056),y+.048,z,.065,.063,length);
    box(hull,frame,s*offset,y+depth*.9,z,.185,.16,length);
    const door=part(hull,(s<0?'Port':'Starboard')+' bay door',s*x,y,z);
    plane.doors.push({door,s});
    // Sweep each half-door along the original belly, including its end caps.
    const leaf=new T.BoxGeometry(x-.004,.071,length-.012,8,1,1);
    const p=leaf.attributes.position;
    for(let i=0;i<p.count;i++){
      const u=p.getX(i)/x+.5;
      p.setXYZ(i,-s*x*u,p.getY(i)-sag*u*(2-u),p.getZ(i));
    }
    if(s>0){
      const ids=leaf.index.array;
      for(let i=0;i<ids.length;i+=3)[ids[i],ids[i+1]]=[ids[i+1],ids[i]];
    }
    leaf.computeVertexNormals();
    mesh(door,leaf,skin);
    box(door,frame,-s*x*.92,-sag+.056,0,.066,.059,length-.03);
    for(let j=0;j<rows*2+1;j++){
      const t=(j/(rows*2)-.5)*(length-.18);
      box(hull,trim,s*(x-.072),y+depth*.54,t+z,.05,depth*.82,.064);
      rod(door,frame,[-s*.044,.03,t],[-s*x*.47,-sag*.72+.068,t],.035);
      rod(door,frame,[-s*x*.47,-sag*.72+.068,t],[-s*x*.93,-sag+.06,t],.035);
      if(!(j%2))rod(door,frame,[0,0,t-.083],[0,0,t+.083],.052);
    }
    for(let i=0;i<rows;i++){
      const station=z+pitch*(i-(rows-1)/2);
      for(const d of [-.38,.38]){
        box(hull,trim,s*offset,y+depth*.69,station+d,.115,.39*depth,.095);
        box(hull,frame,s*offset,y+depth*.51,station+d,.31,.073,.15);
      }
    }
  }
}
