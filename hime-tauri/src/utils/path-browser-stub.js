export function basename(value = '') {
  return String(value).split(/[\\/]/).pop() || '';
}

export default { basename };
