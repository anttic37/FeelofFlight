import * as THREE from 'three';

// One greyscale sheet, four columns by three rows. Pack it once at load time.
// Layer 0: meadow / heath / forest floor / peat
// Layer 1: sand / scree / granite / snow
// Layer 2: standing crop / ploughed soil / compacted gravel / asphalt
// The shader reads one layer per surface, including its material transitions.
function texture(bytes, size, anisotropy) {
  const t = new THREE.DataArrayTexture(bytes, size, size, 3);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export const terrainDetail = { value: texture(new Uint8Array(12).fill(128), 1, 1) };

export function loadGroundDetail(renderer) {
  const url = new URL('../assets/terrain-detail.webp?v=roads', import.meta.url);
  new THREE.ImageLoader().load(url.href, image => {
    const n = image.width / 4;
    if (!Number.isInteger(n) || image.height !== n*3) {
      console.warn('Unexpected terrain sheet dimensions');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = n;
    canvas.height = n;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const data = new Uint8Array(n*n*12);
    for (let tile=0; tile<12; tile++) {
      ctx.drawImage(image, (tile%4)*n, Math.floor(tile/4)*n, n, n, 0, 0, n, n);
      const pixels = ctx.getImageData(0,0,n,n).data;
      const offset = (tile>>2)*n*n*4 + tile%4;
      for (let j=0; j<pixels.length; j+=4) data[offset+j] = pixels[j];
    }
    const previous = terrainDetail.value;
    terrainDetail.value = texture(data, n, Math.min(4,renderer.capabilities.getMaxAnisotropy()));
    previous.dispose();
  }, undefined, () => console.warn('Terrain detail unavailable, using base terrain'));
}
