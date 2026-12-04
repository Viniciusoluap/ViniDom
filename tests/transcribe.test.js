import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSCRIPT_MARK, isTranscriptionKey, transcribeAudio, transcriptsSinceLastReply } from '../api/_transcribe.js';
import { SYSTEM_PROMPT } from '../api/_agent.js';

test('envia o áudio para a Groq em português e devolve o texto', async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = { url, auth: init.headers.Authorization, form: init.body };
    return { ok: true, json: async () => ({ text: '  quero marcar um corte amanhã  ' }) };
  };
  const text = await transcribeAudio({ apiKey: 'gsk_x', base64: Buffer.from('abc').toString('base64'), mime: 'audio/ogg; codecs=opus', fetchImpl });
  assert.equal(text, 'quero marcar um corte amanhã');
  assert.match(sent.url, /api\.groq\.com\/openai\/v1\/audio\/transcriptions$/);
  assert.equal(sent.auth, 'Bearer gsk_x');
  assert.equal(sent.form.get('language'), 'pt');
  assert.equal(sent.form.get('model'), 'whisper-large-v3-turbo');
  assert.equal(sent.form.get('file').name, 'audio.ogg');
});

test('sem chave ou com erro da Groq, não transcreve', async () => {
  assert.equal(await transcribeAudio({ apiKey: '', base64: 'YQ==' }), null);
  const fail = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid' } }) });
  assert.equal(await transcribeAudio({ apiKey: 'gsk_x', base64: 'YQ==', fetchImpl: fail }), null);
});

test('pega só os áudios transcritos depois da última resposta', () => {
  const rows = [ // mais recentes primeiro
    { role: 'user', media_type: 'audio', content: `[Áudio]${TRANSCRIPT_MARK}e barba também` },
    { role: 'user', media_type: 'audio', content: `[Áudio]${TRANSCRIPT_MARK}quero corte sábado` },
    { role: 'user', media_type: 'audio', content: '[Áudio]' },
    { role: 'assistant', content: 'Oi!' },
    { role: 'user', media_type: 'audio', content: `[Áudio]${TRANSCRIPT_MARK}antigo` },
  ];
  assert.deepEqual(transcriptsSinceLastReply(rows), ['quero corte sábado', 'e barba também']);
});

test('valida a chave da Groq e a regra da Vicky para áudios', () => {
  assert.equal(isTranscriptionKey('gsk_' + 'a'.repeat(40)), true);
  assert.equal(isTranscriptionKey('sk-ant-123'), false);
  assert.match(SYSTEM_PROMPT, /\[Áudio do cliente, transcrito\]/);
});
