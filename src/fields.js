// Worker and renderer share the centre-of-texel convention.
export const FARM_GRID=1024, FARM_STEP=16384/FARM_GRID;

// The same parcel coordinates drive both terrain shading and planted rows.
// Keep hash inputs small integers so the highp fragment shader agrees with JS.
const mod=n=>n-251*Math.floor(n/251);
function pick(x,y,seed){
 const n=mod(73*x+131*y+37*mod(seed));
 return mod(n*(n+37)+17*x+23*y)/251;
}

// The worker also needs a stable parcel ID to cull disconnected fragments.
export function parcelAt(x,z,h,seed,idOnly=false){
 seed%=65536;
 const u=.847*x-.532*z+28*Math.sin(.0027*z+.001*x)+.19*h;
 const v=.532*x+.847*z+37*Math.sin(.003*x-.002*z)-.32*h;
 const j=Math.floor(v/182),span=166+159*pick(j,7,seed);
 const q=(u+364*pick(j,13,seed))/span,i=Math.floor(q);
 const a=(q-i)*span,b=v-182*j;
 const split=pick(i,j,seed+11)>.51;
 const turn=pick(i,j,seed+5),cut=span*(.34+.3*turn);
 if(idOnly)return ((j+128)*512+i+128)*2+Number(split&&a>=cut);
 if(Math.min(a,span-a,b,182-b,split?Math.abs(a-cut):Infinity)<7)return null;
 const crop=(pick(i,j,seed)+(split && a>=cut ? .43 : 0))%1;
 if(crop<.57||crop>.815)return null;
 return .561-(turn>=.52?0:Math.PI/2);
}

export function grainYaw(x,z,h,seed){return parcelAt(x,z,h,seed);}

export const FIELD_GLSL=`
float parcelPick(float x,float y,float seed){
 float n=mod(73.*x+131.*y+37.*mod(seed,251.),251.);
 return mod(n*(n+37.)+17.*x+23.*y,251.)/251.;
}
void fieldParcel(vec2 p,float h,float seed,out float border,out float crop,out float along,out float turn){
 vec2 uv=mat2(.847,.532,-.532,.847)*p
        +vec2(28.,37.)*sin(mat2(.001,.003,.0027,-.002)*p)+vec2(.19,-.32)*h;
 float j=floor(uv.y/182.);
 vec2 span=vec2(166.+159.*parcelPick(j,7.,seed),182.);
 vec2 q=(uv+vec2(364.*parcelPick(j,13.,seed),0.))/span;
 float i=floor(q.x);
 vec2 f=fract(q)*span;
 turn=parcelPick(i,j,seed+5.);
 float cut=span.x*(.34+.3*turn);
 float split=step(.51,parcelPick(i,j,seed+11.));
 vec2 sides=min(f,span-f);
 sides.x=mix(sides.x,min(sides.x,abs(f.x-cut)),split);
 border=min(sides.x,sides.y);
 crop=fract(parcelPick(i,j,seed)+.43*split*step(cut,f.x));
 along=mix(uv.x,uv.y,step(.52,turn));
}
`;
