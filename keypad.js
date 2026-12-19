export const keys = "1234qwerasdfzxcv";
export const codes = "123C456D789EA0BF";
export function keyIndex(key) {
  return key.length === 1 ? keys.indexOf(key.toLowerCase()) : -1;
}
export function chipKey(index) {
  return parseInt(codes[index], 16);
}
