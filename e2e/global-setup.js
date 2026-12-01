// Перед тестами переконуємося, що API живий, — інакше всі тести впадуть з незрозумілими тайм-аутами.
export const API = 'http://localhost:3001';

export default async function globalSetup() {
  try {
    const res = await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) return;
    throw new Error(`статус ${res.status}`);
  } catch (error) {
    throw new Error(
      `API на ${API} не відповідає (${error.message}). Запусти його: у репозиторії karpatskyi-shliakh-api — npm run db:up, потім npm run dev.`,
    );
  }
}
