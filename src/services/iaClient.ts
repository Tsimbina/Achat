export async function postIaJson<T = Record<string, unknown>>(
  url: string,
  payload: unknown
): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error(
        res.ok
          ? 'Réponse invalide reçue du service IA.'
          : `Service IA indisponible (HTTP ${res.status}).`
      );
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Erreur du service IA (HTTP ${res.status}).`;
    throw new Error(errMsg);
  }

  return data as T;
}
