import { useState } from 'react';
import { api, ApiError, saveKey } from '../api';
import Logo from './Logo';

/**
 * Shown when this device can't use Dyzen yet. On the iPhone the Home Screen app
 * has its own storage, so even after scanning the QR in Safari it starts here:
 * the PC shows a 6-digit code in Conexión and this trades it for the key.
 */
export default function Vincular({ onDone }: { onDone: () => void }) {
  const [codigo, setCodigo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { key } = await api<{ key: string }>('/vincular', { body: { codigo } });
      saveKey(key);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No llego a tu compu. Fijate que esté prendida con Dyzen abierto.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="vincular">
      <Logo className="vincular-logo" title="" />
      <h1>Vinculá este celular</h1>
      <p>En la compu abrí Dyzen, entrá a <strong>Conexión</strong> y escribí acá el código de 6 números que aparece.</p>
      <form onSubmit={submit}>
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" enterKeyHint="go"
          placeholder="000000" aria-label="Código de 6 números" autoFocus
        />
        {error && <p className="hint error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy || codigo.length !== 6}>{busy ? 'Vinculando…' : 'Vincular'}</button>
      </form>
    </main>
  );
}
