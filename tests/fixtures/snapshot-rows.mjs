// WITHOUT ROWID tables are ordered by their declared primary key. Preserve
// every row and column when comparing the database before and after a test.
export function snapshotRows(db, table) {
  const quote = name => '"' + name.replaceAll('"','""') + '"';
  const meta = db.prepare("SELECT wr FROM pragma_table_list WHERE schema='main' AND name=?").get(table);
  if (!meta) throw new Error('Missing fixture table '+table);
  const order = meta.wr
    ? db.prepare("SELECT name FROM pragma_table_info(?) WHERE pk>0 ORDER BY pk").all(table).map(row=>quote(row.name)).join(',')
    : 'rowid';
  if (!order) throw new Error('Missing primary key '+table);
  return db.prepare('SELECT * FROM '+quote(table)+' ORDER BY '+order).all();
}
