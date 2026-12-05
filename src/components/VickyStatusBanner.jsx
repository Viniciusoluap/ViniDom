import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiFetch';

const LABEL = {
  disconnected: 'desconectada do WhatsApp',
  qr_pending: 'esperando o QR Code ser lido',
  connecting: 'reconectando',
  unreachable: 'sem contato com o serviço do WhatsApp',
};

// Aviso no topo do painel quando o WhatsApp Web da Vicky cai: sem ele, mensagens de clientes
// (inclusive desmarcações) não chegam ao sistema e os lembretes não saem.
export default function VickyStatusBanner({ onOpen }) {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const { ok, data } = await apiFetch('/api/whatsapp-web?action=status');
        if (!active || !ok) return;
        setStatus(data.configured === false ? null : data.status);
      } catch { /* sem sessão: ignora */ }
    };
    const first = setTimeout(check, 0);
    const timer = setInterval(check, 60_000);
    return () => { active = false; clearTimeout(first); clearInterval(timer); };
  }, []);

  if (!status || status === 'connected') return null;
  return (
    <div className="bg-red-50 border border-red-300 px-4 py-3 mb-5 text-sm text-red-800 flex flex-wrap items-center justify-between gap-2">
      <span>
        ⚠️ <b>A Vicky está {LABEL[status] || 'fora do ar'}.</b> Mensagens de clientes (inclusive quem desmarca) não chegam ao sistema e os lembretes não saem.
      </span>
      {onOpen && (
        <button type="button" onClick={onOpen} className="px-3 py-1.5 bg-red-700 text-white text-xs font-semibold uppercase tracking-widest">
          Reconectar
        </button>
      )}
    </div>
  );
}
