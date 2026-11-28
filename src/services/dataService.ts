import type { DashboardDataPayload, OncfModelPayload } from '../types/oncf';

async function fetchJson<T>(relativePath: string): Promise<T> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = `${normalizedBase}${relativePath}`;

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Impossible de charger ${relativePath} (HTTP ${response.status})`);
  }

  return (await response.json()) as T;
}

export async function loadOncfBundle(): Promise<{
  model: OncfModelPayload;
  dashboard: DashboardDataPayload;
}> {
  const [model, dashboard] = await Promise.all([
    fetchJson<OncfModelPayload>('data/model.json'),
    fetchJson<DashboardDataPayload>('data/dashboard_data.json'),
  ]);
  return { model, dashboard };
}
