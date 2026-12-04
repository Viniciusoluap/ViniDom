import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Send, Users, Wifi, WifiOff, Smartphone, QrCode, Save, LogOut, Bot, MessagesSquare, ShieldCheck, Megaphone, FileText, Cake, UserCheck } from 'lucide-react';
import { formatDateLong } from '../utils/dateFormatter';
import { supabase } from '../lib/supabase';
import WhatsAppConversations from './WhatsAppConversations';
import YcloudPanel from './YcloudPanel';
import TemplatesPanel from './TemplatesPanel';
import BulkSend from './BulkSend';
import { mergeClients } from '../utils/clientDirectory';
import { loadClients } from '../utils/clientService';

// Rascunhos sugeridos ao abrir a conversa pelo "Contatar" (editáveis antes de enviar).
const DRAFTS = {
  birthday: (nome) => `Olá, ${nome}! 🎂🎉 Feliz aniversário! Que hoje seja um dia incrível, cheio de alegria e realizações. Aqui é o Vinicius Cavalcante, e quero te desejar tudo de melhor nessa data tão especial. 🥳✨`,
  followup: (nome) => `Olá, ${nome}! Tudo bem? 😊 Aqui é o Vinicius Cavalcante. Faz um tempo que não te vejo por aqui! Que tal agendar um horário e renovar o visual? ✂️💈`,
};

const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

const daysSince = (date) => Math.floor((new Date() - new Date(date)) / 86400000);

const SUB_TABS = [
  { id: 'conversas',     label: 'Conversas',          icon: MessagesSquare },
  { id: 'atendimento',   label: 'Vicky (atendimento)', icon: Bot },
  { id: 'api',           label: 'API Oficial',        icon: ShieldCheck },
  { id: 'web',           label: 'WhatsApp Web',       icon: Smartphone },
  { id: 'disparo',       label: 'Disparo em massa',   icon: Megaphone },
  { id: 'templates',     label: 'Templates',          icon: FileText },
  { id: 'aniversarios',  label: 'Aniversariantes',    icon: Cake },
  { id: 'followup',      label: 'Follow-up',          icon: UserCheck },
];

export default function WhatsAppHub({ bookings }) {
  const [subTab, setSubTab] = useState('conversas');

  const [openTarget, setOpenTarget] = useState(null);

  /* ── Modelos da API Oficial (YCloud) ── */
  const [templates, setTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templatesError, setTemplatesError] = useState('');

  /* ── Configuração dos canais (API oficial + WhatsApp Web) ── */
  const [configLoading, setConfigLoading] = useState(true);
  const [web, setWeb] = useState({ configured: false, serviceUrl: '', serviceSecretPreview: '' });
  const [webConn, setWebConn] = useState({ status: 'disconnected', phone: null });
  const [webQr, setWebQr] = useState(null);
  const [webStatusError, setWebStatusError] = useState('');
  const [webRetry, setWebRetry] = useState(0);

  const [ycloud, setYcloud] = useState({ configured: false, ready: false, apiKeyPreview: '', hasWebhookSecret: false, phoneNumber: '', webhookUrl: '' });

  const [agent, setAgent] = useState({ enabled: true, followups: true, hasApiKey: false, apiKeyPreview: '', hasTranscriptionKey: false, transcriptionKeyPreview: '', ownerPhone: '', address: '', mapsUrl: '' });
  const [agentInfo, setAgentInfo] = useState({ ownerPhone: '', address: '', mapsUrl: '' });
  const [agentKey, setAgentKey] = useState('');
  const [agentEditingKey, setAgentEditingKey] = useState(false);
  const [transcriptionKey, setTranscriptionKey] = useState('');
  const [editingTranscription, setEditingTranscription] = useState(false);
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentMsg, setAgentMsg] = useState('');

  const [webForm, setWebForm] = useState({ serviceUrl: '', serviceSecret: '' });
  const [webSaving, setWebSaving] = useState(false);
  const [webMsg, setWebMsg] = useState('');

  const [sendLog, setSendLog] = useState(null);

  const [registered, setRegistered] = useState([]);
  useEffect(() => {
    let active = true;
    loadClients().then((list) => { if (active) setRegistered(list); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const clients = useMemo(() => mergeClients(bookings, registered), [bookings, registered]);

  const authFetch = async (url, options = {}) => {
    if (!supabase) throw new Error('Supabase Auth não está configurado.');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Faça login novamente.');
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, data };
  };

  const loadConfig = async () => {
    setConfigLoading(true);
    try {
      const { ok, data } = await authFetch('/api/whatsapp-config');
      if (ok) {
        setWeb(data.web);
        if (data.ycloud) setYcloud(data.ycloud);
        if (data.agent) {
          setAgent(data.agent);
          setAgentInfo({ ownerPhone: data.agent.ownerPhone || '', address: data.agent.address || '', mapsUrl: data.agent.mapsUrl || '' });
        }
      }
    } catch {
      /* mantém estado anterior se a checagem falhar */
    } finally {
      setConfigLoading(false);
    }
  };

  useEffect(() => {
    queueMicrotask(() => { void loadConfig(); });
    const { data: authListener } = supabase?.auth.onAuthStateChange(() => { void loadConfig(); }) || { data: null };
    return () => authListener?.subscription?.unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Polling do status/QR do WhatsApp Web enquanto configurado ── */
  useEffect(() => {
    if (!web.configured) { queueMicrotask(() => { setWebConn({ status: 'disconnected', phone: null }); setWebQr(null); }); return undefined; }
    let active = true;
    const poll = async () => {
      try {
        const { ok, data } = await authFetch('/api/whatsapp-web?action=status');
        if (active) {
          setWebConn({ status: ok ? data.status : 'unreachable', phone: data.phone || null, stats: data.stats || null });
          setWebStatusError(data.error || (!ok ? 'Não foi possível consultar o serviço.' : ''));
        }
        if (active && ok && data.status === 'qr_pending') {
          const qrResult = await authFetch('/api/whatsapp-web?action=qr');
          if (active) {
            setWebQr(qrResult.ok ? qrResult.data.qr : null);
            if (!qrResult.ok) setWebStatusError(qrResult.data.error || 'Falha ao carregar o QR Code.');
          }
        } else if (active) {
          setWebQr(null);
        }
      } catch (err) {
        if (active) setWebStatusError(err.message || 'Não foi possível consultar o serviço.');
      }
    };
    void poll();
    const id = setInterval(poll, 4000);
    return () => { active = false; clearInterval(id); };
  }, [web.configured, webRetry]);

  const loadTemplates = async () => {
    setTemplatesLoading(true);
    setTemplatesError('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-send');
      setTemplates(data.templates || []);
      if (!ok || data.error) setTemplatesError(data.error || 'Não foi possível carregar os modelos.');
    } catch (err) {
      setTemplatesError(err.message);
    } finally {
      setTemplatesLoading(false);
    }
  };

  useEffect(() => {
    if (ycloud.ready && (subTab === 'templates' || subTab === 'disparo')) queueMicrotask(() => { void loadTemplates(); });
  }, [ycloud.ready, subTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const contact = (client, kind) => {
    setOpenTarget({ phone: client.phone, name: client.name, draft: DRAFTS[kind]((client.name || '').split(' ')[0]) });
    setSubTab('conversas');
  };

  const saveWeb = async () => {
    if (!webForm.serviceUrl.trim() || !webForm.serviceSecret.trim()) return;
    setWebSaving(true);
    setWebMsg('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-config', {
        method: 'POST',
        body: JSON.stringify({ channel: 'web', ...webForm }),
      });
      if (!ok) throw new Error(data.error || 'Falha ao salvar.');
      setWebForm({ serviceUrl: '', serviceSecret: '' });
      setWebMsg('Serviço conectado. Aguardando QR Code...');
      await loadConfig();
    } catch (err) {
      setWebMsg(err.message);
    } finally {
      setWebSaving(false);
    }
  };

  const saveAgent = async (patch, successMsg) => {
    setAgentSaving(true);
    setAgentMsg('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-config', {
        method: 'POST',
        body: JSON.stringify({ channel: 'agent', ...patch }),
      });
      if (!ok) throw new Error(data.error || 'Falha ao salvar.');
      if (patch.apiKey !== undefined) { setAgentKey(''); setAgentEditingKey(false); }
      if (patch.transcriptionKey !== undefined) { setTranscriptionKey(''); setEditingTranscription(false); }
      setAgentMsg(successMsg);
      await loadConfig();
    } catch (err) {
      setAgentMsg(err.message);
    } finally {
      setAgentSaving(false);
    }
  };

  const disconnectWeb = async () => {
    setWebSaving(true);
    setWebMsg('');
    try {
      const { ok, data } = await authFetch('/api/whatsapp-web', { method: 'POST', body: JSON.stringify({ action: 'disconnect' }) });
      if (!ok) throw new Error(data.error || 'Não foi possível reiniciar a conexão.');
      setWebQr(null);
      setWebConn({ status: 'connecting', phone: null });
      setWebMsg('Conexão reiniciada. Aguarde o novo QR Code.');
      setWebRetry(n => n + 1);
    } catch (err) { setWebMsg(err.message); }
    finally { setWebSaving(false); }
  };

  /* ── Birthday / Follow-up ── */
  const birthdayToday = useMemo(() => {
    const now     = new Date();
    const todayMM = String(now.getMonth() + 1).padStart(2, '0');
    const todayDD = String(now.getDate()).padStart(2, '0');
    return clients.filter(c => {
      if (!c.birthdate) return false;
      const parts = c.birthdate.split('-');
      return parts[1] === todayMM && parts[2] === todayDD;
    });
  }, [clients]);

  const followUp = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 10);
    return clients
      .filter(c => c.lastVisit && new Date(c.lastVisit) < cutoff)
      .sort((a, b) => new Date(a.lastVisit) - new Date(b.lastVisit));
  }, [clients]);

  const sentOk   = sendLog ? sendLog.filter(l => l.ok).length : 0;
  const sentFail = sendLog ? sendLog.filter(l => !l.ok).length : 0;

  return (
    <div className="space-y-8 animate-fade-in">

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <MiniStat label="Clientes"         value={clients.length}  icon={<Users size={14} />} />
        <MiniStat label="Enviadas (sessão)" value={sentOk}          icon={<Send size={14} />} />
        <MiniStat label="Sucesso"
          value={sendLog ? (sentOk + sentFail > 0 ? `${Math.round(sentOk / (sentOk + sentFail) * 100)}%` : '—') : '—'}
        />
        <MiniStat label="Falhas" value={sentFail} accent={sentFail > 0} />
      </div>

      {/* ── Sub-abas ── */}
      <div className="flex gap-1 border-b border-brand-100 overflow-x-auto -mt-2">
        {SUB_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold tracking-widest uppercase transition-colors border-b-2 -mb-px whitespace-nowrap shrink-0 ${
              subTab === id
                ? 'text-brand-900 border-brand-900'
                : 'text-brand-400 border-transparent hover:text-brand-900 hover:border-brand-200'
            }`}
          >
            <Icon size={13} />
            {label}
            {id === 'aniversarios' && birthdayToday.length > 0 && (
              <span className="ml-1 bg-gold-500 text-white text-[10px] font-bold px-1.5 rounded-full">{birthdayToday.length}</span>
            )}
            {id === 'followup' && followUp.length > 0 && (
              <span className="ml-1 bg-gold-500 text-white text-[10px] font-bold px-1.5 rounded-full">{followUp.length}</span>
            )}
          </button>
        ))}
      </div>

      {subTab === 'conversas' && (
        <WhatsAppConversations connected={agent.channel === 'official' ? ycloud.ready : (web.configured && webConn.status === 'connected')} openTarget={openTarget} />
      )}

      {/* ── Atendimento automático (agente) ── */}
      {subTab === 'atendimento' && (
      <section>
        <div className="flex items-center gap-3 mb-4">
          <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest">
            Vicky — atendimento automático
          </h2>
          <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 ${agent.hasApiKey && agent.enabled ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
            <Bot size={10} />
            {configLoading ? 'Verificando...' : !agent.hasApiKey ? 'Falta a chave da IA' : agent.enabled ? 'Ativo' : 'Desligado'}
          </span>
        </div>

        <div className="bg-white border border-brand-100 p-5 space-y-4">
          <div className="border border-brand-100 bg-warm-50 p-3 space-y-3">
            <div>
              <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">A Vicky responde os clientes por</p>
              <p className="text-[11px] text-brand-400 mb-1.5">Use o WhatsApp Web. A API Oficial fica em espera até a Meta liberar a conta.</p>
              <div className="flex flex-wrap gap-2">
                {[['web', 'WhatsApp Web'], ['official', 'API Oficial (YCloud)']].map(([value, label]) => (
                  <button key={value} type="button" disabled={agentSaving || agent.channel === value || (value === 'official' && !ycloud.ready)}
                    onClick={() => { if (window.confirm(`A Vicky vai passar a responder pelo ${label}. Continuar?`)) void saveAgent({ agentChannel: value }, `A Vicky agora responde pelo ${label}.`); }}
                    className={`text-xs py-2 px-4 border ${agent.channel === value ? 'bg-brand-900 text-white border-brand-900' : 'border-brand-200 text-brand-900 hover:bg-white'} disabled:cursor-default`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Lembretes automáticos saem por</p>
              <div className="flex flex-wrap gap-2">
                {[['', 'O mesmo canal da Vicky'], ['web', 'WhatsApp Web'], ['official', 'API Oficial (modelos aprovados)']].map(([value, label]) => (
                  <button key={value || 'same'} type="button" disabled={agentSaving || (agent.remindersChannel || '') === value || (value === 'official' && !ycloud.ready)}
                    onClick={() => void saveAgent({ remindersChannel: value }, `Lembretes automáticos: ${label}.`)}
                    className={`text-xs py-2 px-4 border ${(agent.remindersChannel || '') === value ? 'bg-brand-900 text-white border-brand-900' : 'border-brand-200 text-brand-900 hover:bg-white'} disabled:cursor-default`}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-brand-400 mt-1.5">Pela API Oficial, lembretes só saem com os modelos aprovados pela Meta (aba Templates).</p>
            </div>
          </div>

          <p className="text-xs text-brand-500 leading-relaxed">
            Responde os clientes no WhatsApp: mostra horários, agenda, remarca, cancela e confirma presença.
            Pagamento sempre no salão. Quando você responde uma conversa pelo celular, a Vicky sai dela por 12 horas.
          </p>

          {agent.channel !== 'official' && web.configured && webConn.status !== 'connected' && (
            <p className="text-xs text-amber-700">Conecte o WhatsApp Web (seção abaixo) para o agente começar a atender.</p>
          )}

          {agent.hasApiKey && !agentEditingKey ? (
            <p className="text-xs text-brand-500">
              Chave da IA: <code className="bg-warm-50 px-1">{agent.apiKeyPreview}</code>{' '}
              <button type="button" onClick={() => setAgentEditingKey(true)} className="underline hover:text-brand-900">trocar</button>
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex-1">
                <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Chave da API do Claude</p>
                <input
                  type="password"
                  value={agentKey}
                  onChange={e => setAgentKey(e.target.value)}
                  placeholder="sk-ant-..."
                  autoComplete="off"
                  className="input-field text-sm"
                />
              </div>
              <button
                onClick={() => saveAgent({ apiKey: agentKey.trim() }, 'Chave salva. O agente já está atendendo.')}
                disabled={agentSaving || !agentKey.trim()}
                className="btn-primary text-xs flex items-center gap-1.5 py-2 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Save size={13} /> {agentSaving ? 'Salvando...' : 'Salvar chave'}
              </button>
            </div>
          )}

          <div className="border border-brand-100 bg-warm-50/50 p-3 space-y-2">
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest">Áudios (transcrição pela Groq, gratuita)</p>
            {agent.hasTranscriptionKey && !editingTranscription ? (
              <p className="text-xs text-brand-500">
                Ligada — a Vicky entende os áudios dos clientes. Chave: <code className="bg-white px-1">{agent.transcriptionKeyPreview}</code>{' '}
                <button type="button" onClick={() => setEditingTranscription(true)} className="underline hover:text-brand-900">trocar</button>
              </p>
            ) : (
              <>
                <p className="text-xs text-brand-500">
                  Sem a chave, a Vicky pede para o cliente escrever. Crie a chave grátis em{' '}
                  <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="underline">console.groq.com/keys</a>{' '}
                  (Create API Key) e cole aqui.
                </p>
                <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                  <input
                    type="password"
                    value={transcriptionKey}
                    onChange={e => setTranscriptionKey(e.target.value)}
                    placeholder="gsk_..."
                    autoComplete="off"
                    className="input-field text-sm flex-1"
                  />
                  <button
                    onClick={() => saveAgent({ transcriptionKey: transcriptionKey.trim() }, 'Chave da transcrição salva. A Vicky já entende áudios.')}
                    disabled={agentSaving || !transcriptionKey.trim()}
                    className="btn-primary text-xs flex items-center gap-1.5 py-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Save size={13} /> {agentSaving ? 'Salvando...' : 'Salvar chave'}
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-brand-900 cursor-pointer">
              <input
                type="checkbox"
                checked={agent.enabled}
                disabled={agentSaving}
                onChange={e => saveAgent({ enabled: e.target.checked }, e.target.checked ? 'Atendimento automático ligado.' : 'Atendimento automático desligado.')}
                className="w-4 h-4 accent-brand-900"
              />
              Responder clientes automaticamente
            </label>
            <label className="flex items-center gap-2 text-sm text-brand-900 cursor-pointer">
              <input
                type="checkbox"
                checked={agent.followups}
                disabled={agentSaving}
                onChange={e => saveAgent({ followups: e.target.checked }, e.target.checked ? 'Mensagens automáticas ligadas.' : 'Mensagens automáticas desligadas.')}
                className="w-4 h-4 accent-brand-900"
              />
              Mensagens automáticas: confirmação na véspera, pós-atendimento, retorno após 21 dias e aniversário
            </label>
          </div>

          <div className="border-t border-brand-50 pt-4 space-y-3">
            <p className="text-xs font-semibold text-brand-400 uppercase tracking-widest">Informações que a Vicky usa</p>
            <label className="block text-xs text-brand-500">
              Endereço do salão (a Vicky informa quando perguntarem)
              <input
                type="text"
                value={agentInfo.address}
                onChange={e => setAgentInfo(v => ({ ...v, address: e.target.value }))}
                placeholder="Rua, número, bairro — Imperatriz/MA"
                className="input-field text-sm mt-1"
              />
            </label>
            <label className="block text-xs text-brand-500">
              Link do Google Maps (enviado quando pedirem a localização)
              <input
                type="url"
                value={agentInfo.mapsUrl}
                onChange={e => setAgentInfo(v => ({ ...v, mapsUrl: e.target.value }))}
                placeholder="https://maps.app.goo.gl/..."
                className="input-field text-sm mt-1"
              />
            </label>
            <label className="block text-xs text-brand-500">
              WhatsApp que recebe os avisos quando um cliente pede para falar com você
              <input
                type="tel"
                value={agentInfo.ownerPhone}
                onChange={e => setAgentInfo(v => ({ ...v, ownerPhone: e.target.value }))}
                placeholder="(99) 98116-2478"
                className="input-field text-sm mt-1"
              />
            </label>
            <button
              type="button"
              onClick={() => saveAgent({ address: agentInfo.address, mapsUrl: agentInfo.mapsUrl, ownerPhone: agentInfo.ownerPhone }, 'Informações salvas. A Vicky já usa na próxima conversa.')}
              disabled={agentSaving}
              className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5 disabled:opacity-40"
            >
              <Save size={13} /> {agentSaving ? 'Salvando...' : 'Salvar informações'}
            </button>
          </div>

          {agentMsg && <p className="text-xs text-brand-500">{agentMsg}</p>}
        </div>
      </section>
      )}

      {subTab === 'api' && (
        <YcloudPanel ycloud={ycloud} agentChannel={agent.channel || 'web'} authFetch={authFetch} onChanged={loadConfig} />
      )}

      {/* ── Conexão: WhatsApp Web ── */}
      {subTab === 'web' && (
      <section>
        <div className="flex items-center gap-3 mb-4">
          <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest">
            WhatsApp Web (número pessoal)
          </h2>
          <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 ${webConn.status === 'connected' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
            {webConn.status === 'connected' ? <Wifi size={10} /> : <WifiOff size={10} />}
            {!web.configured ? 'Não configurado' : webConn.status === 'connected' ? 'Conectado' : webConn.status === 'qr_pending' ? 'Aguardando leitura do QR Code' : webConn.status === 'connecting' ? 'Conectando' : webConn.status === 'unreachable' ? 'Serviço indisponível' : 'Desconectado'}
          </span>
        </div>

        <div className="bg-amber-50 border border-amber-200 px-4 py-3 mb-4 text-xs text-amber-700 leading-relaxed">
          Método não oficial — usa a conexão do próprio WhatsApp do celular. Existe risco real de bloqueio
          do número, especialmente em disparos em massa. Requer um serviço externo sempre ativo (Railway).
        </div>

        <div className="bg-white border border-brand-100 p-5 space-y-4">
          {!web.configured && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">URL do serviço (Railway)</p>
                <input
                  type="text"
                  value={webForm.serviceUrl}
                  onChange={e => setWebForm(f => ({ ...f, serviceUrl: e.target.value }))}
                  placeholder="https://seu-servico.up.railway.app"
                  className="input-field text-sm"
                />
              </div>
              <div>
                <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest mb-1.5">Segredo do serviço</p>
                <input
                  type="password"
                  value={webForm.serviceSecret}
                  onChange={e => setWebForm(f => ({ ...f, serviceSecret: e.target.value }))}
                  placeholder="SERVICE_SECRET configurado no Railway"
                  className="input-field text-sm"
                />
              </div>
            </div>
          )}

          {web.configured && (
            <p className="text-xs text-brand-500">
              Serviço: <strong>{web.serviceUrl}</strong>
              {webConn.phone && <> · Número conectado: <strong>+{webConn.phone}</strong></>}
            </p>
          )}

          {web.configured && webConn.status === 'qr_pending' && (
            <div className="flex flex-col items-center gap-2 py-4 border border-dashed border-brand-200">
              {webQr ? (
                <img src={webQr} alt="QR Code do WhatsApp Web" className="w-48 h-48" />
              ) : (
                <RefreshCw size={20} className="text-brand-400 animate-spin" />
              )}
              <p className="text-xs text-brand-500 flex items-center gap-1.5"><QrCode size={13} /> Escaneie em Aparelhos Conectados → Conectar um aparelho</p>
            </div>
          )}

          {web.configured && webConn.status === 'connecting' && (
            <p className="text-xs text-brand-400 flex items-center gap-2"><RefreshCw size={13} className="animate-spin" /> Conectando ao serviço...</p>
          )}

          {web.configured && webConn.stats && (
            <div className="text-xs text-brand-500 bg-warm-50 border border-brand-100 p-3 space-y-0.5">
              <p className="font-semibold text-brand-900">Diagnóstico desde a última conexão</p>
              <p>Conectado em: {fmtWhen(webConn.stats.connectedAt)}</p>
              <p>Mensagens de clientes recebidas: <strong>{webConn.stats.inboundCount}</strong> · última: {fmtWhen(webConn.stats.lastInboundAt)}</p>
              <p>Mensagens digitadas no celular vistas: última {fmtWhen(webConn.stats.lastOwnAt)}</p>
              <p className={webConn.stats.undecryptable ? 'text-red-700 font-semibold' : ''}>
                Mensagens que o serviço não conseguiu ler: {webConn.stats.undecryptable}{webConn.stats.undecryptable ? ` · última: ${fmtWhen(webConn.stats.lastUndecryptableAt)}` : ''}
              </p>
            </div>
          )}

          {web.configured && webStatusError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 p-3">{webStatusError}</p>
          )}

          <div className="flex items-center gap-3">
            {!web.configured ? (
              <button
                onClick={saveWeb}
                disabled={webSaving || !webForm.serviceUrl.trim() || !webForm.serviceSecret.trim()}
                className="btn-primary text-xs flex items-center gap-1.5 py-2 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Smartphone size={13} /> {webSaving ? 'Conectando...' : 'Conectar serviço'}
              </button>
            ) : (
              <>
                {webConn.status !== 'connected' && (
                  <button onClick={() => setWebRetry(n => n + 1)} className="btn-secondary text-xs flex items-center gap-1.5 py-2">
                    <RefreshCw size={13} /> Atualizar QR Code
                  </button>
                )}
                <button onClick={disconnectWeb} disabled={webSaving || webConn.status === 'unreachable'}
                  className="btn-secondary text-xs flex items-center gap-1.5 py-2 disabled:opacity-40">
                  <LogOut size={13} /> {webSaving ? 'Aguarde...' : webConn.status === 'connected' ? 'Desconectar número' : 'Gerar novo QR Code'}
                </button>
              </>
            )}
            {webMsg && <p className="text-xs text-brand-500">{webMsg}</p>}
          </div>
        </div>
      </section>
      )}

      {/* ── Disparo em Massa ── */}
      {subTab === 'disparo' && (
      <>
        <BulkSend
          clients={clients}
          templates={templates}
          ycloudReady={ycloud.ready}
          authFetch={authFetch}
          onResult={setSendLog}
          onGoToTemplates={() => setSubTab('templates')}
          onGoToApi={() => setSubTab('api')}
        />
        {sendLog && (
          <div className="mt-4 bg-white border border-brand-100">
            <div className="px-4 py-3 border-b border-brand-50 flex items-center justify-between">
              <p className="text-xs font-semibold text-brand-900">Resultado do Disparo</p>
              <div className="flex items-center gap-4 text-xs">
                <span className="text-green-600 font-bold">✓ {sentOk} enviados</span>
                {sentFail > 0 && <span className="text-red-500 font-bold">✗ {sentFail} falhas</span>}
              </div>
            </div>
            <div className="divide-y divide-brand-50 max-h-48 overflow-y-auto">
              {sendLog.map((l, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                  <span className={l.ok ? 'text-green-500 font-bold' : 'text-red-400 font-bold'}>{l.ok ? '✓' : '✗'}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-brand-900 truncate">{l.name}</p>
                    {!l.ok && <p className="text-xs text-red-400 truncate">{l.error}</p>}
                  </div>
                  <span className="text-xs text-brand-300 shrink-0">{l.phone}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </>
      )}

      {/* ── Modelos de mensagem (Meta) ── */}
      {subTab === 'templates' && (
        <TemplatesPanel
          ycloudReady={ycloud.ready}
          templates={templates}
          loading={templatesLoading}
          error={templatesError}
          authFetch={authFetch}
          onReload={loadTemplates}
          onGoToApi={() => setSubTab('api')}
        />
      )}

      {/* ── Aniversariantes de Hoje ── */}
      {subTab === 'aniversarios' && (
      <section>
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-1">
          🎂 Aniversariantes de Hoje
        </h2>
        <p className="text-xs text-brand-300 mb-4">Clientes que fazem aniversário hoje.</p>
        {birthdayToday.length === 0 ? (
          <div className="bg-white border border-brand-100 p-6 text-center text-brand-300 text-sm">
            Nenhum aniversariante hoje.
          </div>
        ) : (
          <div className="bg-amber-50 border border-amber-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-amber-200">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-amber-700 uppercase tracking-widest">Nome</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-amber-700 uppercase tracking-widest">WhatsApp</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-amber-700 uppercase tracking-widest">Nascimento</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {birthdayToday.map(c => {
                  const [y, m, d] = (c.birthdate || '').split('-');
                  return (
                    <tr key={c.phone} className="border-b border-amber-100">
                      <td className="px-4 py-3 font-semibold text-brand-900">{c.name || '—'}</td>
                      <td className="px-4 py-3 text-brand-500">{c.phone || '—'}</td>
                      <td className="px-4 py-3 text-brand-400">{d && m ? `${d}/${m}/${y}` : '—'}</td>
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={() => contact(c, 'birthday')} className="inline-flex items-center gap-1.5 bg-green-500 hover:bg-green-600 text-white text-xs font-semibold px-3 py-1.5 transition-colors">
                          <WaIcon /> Parabenizar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* ── Follow-up ── */}
      {subTab === 'followup' && (
      <section>
        <h2 className="text-xs font-semibold text-brand-400 uppercase tracking-widest mb-1">
          Follow-up — Clientes para Contatar
        </h2>
        <p className="text-xs text-brand-300 mb-4">
          Clientes cuja última visita foi há mais de 10 dias.
          {followUp.length > 0 && (
            <span className="ml-2 inline-flex items-center bg-gold-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
              {followUp.length}
            </span>
          )}
        </p>
        {followUp.length === 0 ? (
          <div className="bg-white border border-brand-100 p-8 text-center text-brand-300 text-sm">
            Todos os clientes visitaram recentemente.
          </div>
        ) : (
          <div className="bg-white border border-brand-100 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-brand-100 bg-warm-50">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Nome</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">WhatsApp</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Última Visita</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-brand-400 uppercase tracking-widest">Dias</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {followUp.map((c, i) => (
                  <tr key={c.phone} className={`border-b border-brand-50 hover:bg-warm-50 transition-colors ${i % 2 !== 0 ? 'bg-warm-50/40' : ''}`}>
                    <td className="px-4 py-3 font-semibold text-brand-900">{c.name || '—'}</td>
                    <td className="px-4 py-3 text-brand-500">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-right text-brand-400">
                      {c.lastVisit ? formatDateLong(c.lastVisit) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-gold-500">
                      {c.lastVisit ? `${daysSince(c.lastVisit)}d` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => contact(c, 'followup')} className="inline-flex items-center gap-1.5 bg-green-500 hover:bg-green-600 text-white text-xs font-semibold px-3 py-1.5 transition-colors">
                        <WaIcon /> Contatar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
}

function MiniStat({ label, value, icon, accent }) {
  return (
    <div className="bg-white border border-brand-100 p-4 flex items-center gap-3">
      {icon && <span className="text-brand-300">{icon}</span>}
      <div>
        <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-widest">{label}</p>
        <p className={`text-xl font-bold leading-tight ${accent ? 'text-red-500' : 'text-brand-900'}`}>{value}</p>
      </div>
    </div>
  );
}

function WaIcon() {
  return (
    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
    </svg>
  );
}
