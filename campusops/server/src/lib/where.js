/** Tiny SQL WHERE builder: add('col = ?', value) keeps placeholders numbered correctly. */
export function where() {
  const parts = [];
  const params = [];
  return {
    params,
    add(sql, ...vals) {
      let i = 0;
      parts.push(sql.replace(/\?/g, () => { params.push(vals[i++]); return `$${params.length}`; }));
      return this;
    },
    get clause() { return parts.length ? 'WHERE ' + parts.join(' AND ') : ''; },
  };
}

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
