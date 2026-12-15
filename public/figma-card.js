export const cardLayouts = { cinema:'대담한 원형', recruit:'그래픽 라인', workshop:'정돈된 블록' };
export const colorHex = /^#[0-9a-f]{6}$/i;
const directions = {
  cinema:/영화|필름|레트로|포스터|cinema|retro/i,
  recruit:/역동|그래픽|축제|모집|bold|dynamic/i,
  workshop:/미니멀|심플|정갈|워크숍|minimal|clean/i,
};
export function cardLayout(title, brief, choice) {
  if (Object.hasOwn(cardLayouts,choice)) return choice;
  for (const input of [brief,title]) {
    const match = Object.keys(directions).find(key => directions[key].test(input));
    if (match) return match;
  }
  return 'workshop';
}
export function paletteFromPixels(pixels) {
  const bins = new Map();
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index+3] < 128) continue;
    const rgb = Array.from(pixels.slice(index,index+3));
    const low = Math.min(...rgb), high = Math.max(...rgb);
    if (high-low < 10 && (low < 24 || high > 235)) continue;
    const key = rgb.map(value => value >> 5).join(',');
    const bin = bins.get(key) || {sum:[0,0,0],count:0,weight:0};
    rgb.forEach((value,channel) => { bin.sum[channel] += value; });
    bin.count++;
    bin.weight += 1 + (high-low)/55;
    bins.set(key,bin);
  }
  return [...bins.values()].sort((a,b) => b.weight-a.weight).slice(0,5)
    .map(bin => '#' + bin.sum.map(value => Math.round(value/bin.count).toString(16).padStart(2,'0')).join(''));
}
