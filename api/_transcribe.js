import { baseMime } from './_media.js';

// Transcrição de áudio do WhatsApp pela Groq (Whisper). Sem chave ou com erro, devolve null
// e a Vicky continua pedindo para o cliente escrever.
export const TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const TRANSCRIBE_MODEL = 'whisper-large-v3-turbo';
const EXT = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/wav': 'wav', 'audio/webm': 'webm' };

export const TRANSCRIPT_MARK = '\nTranscrição: ';
export const isTranscriptionKey = (value) => /^gsk_[A-Za-z0-9]{20,}$/.test(String(value || ''));

export async function transcribeAudio({ apiKey, base64, mime, fetchImpl = fetch }) {
  if (!apiKey || !base64) return null;
  try {
    const type = baseMime(mime) || 'audio/ogg';
    const file = new Blob([Buffer.from(base64, 'base64')], { type });
    const form = new FormData();
    form.append('file', file, `audio.${EXT[type] || 'ogg'}`);
    form.append('model', TRANSCRIBE_MODEL);
    form.append('language', 'pt');
    form.append('response_format', 'json');
    const response = await fetchImpl(TRANSCRIBE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(25_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('[transcribe] Groq respondeu', response.status, data?.error?.message || '');
      return null;
    }
    const text = String(data.text || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    return text || null;
  } catch (error) {
    console.error('[transcribe] Falha ao transcrever:', error.message);
    return null;
  }
}

// Áudios do cliente desde a última resposta do salão (para entregar à Vicky como texto).
export function transcriptsSinceLastReply(rows) {
  const out = [];
  for (const row of rows || []) { // mais recentes primeiro
    if (row.role === 'assistant') break;
    if (row.media_type !== 'audio') continue;
    const at = String(row.content || '').indexOf(TRANSCRIPT_MARK);
    if (at >= 0) out.unshift(row.content.slice(at + TRANSCRIPT_MARK.length).trim());
  }
  return out.filter(Boolean);
}
