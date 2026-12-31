import pg from 'pg';

// Keep DATE columns as 'YYYY-MM-DD' strings; JS Date would shift them by the container's time zone.
pg.types.setTypeParser(1082, (v) => v);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows;
}

// Several statements as one transaction, for checks that must hold while writing (lock first, then count).
export async function tx<T>(fn: (q: <R = any>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fn(async (sql, params = []) => (await client.query(sql, params)).rows);
    await client.query('commit');
    return result;
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}
