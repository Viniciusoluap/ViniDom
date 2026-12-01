// Modelos de mensagem da API Oficial (YCloud/Meta): rótulos e status para o painel.
export const TEMPLATE_STATUS = {
  APPROVED: { label: 'Aprovado', cls: 'bg-green-100 text-green-700' },
  PENDING: { label: 'Em análise na Meta', cls: 'bg-amber-100 text-amber-700' },
  IN_APPEAL: { label: 'Em recurso', cls: 'bg-amber-100 text-amber-700' },
  REJECTED: { label: 'Recusado', cls: 'bg-red-100 text-red-600' },
  PAUSED: { label: 'Pausado', cls: 'bg-red-100 text-red-600' },
  DISABLED: { label: 'Desativado', cls: 'bg-red-100 text-red-600' },
};

export const SYSTEM_LABEL = {
  vc_confirmacao_vespera: 'Vicky · confirmação na véspera',
  vc_lembrete_1h: 'Vicky · lembrete 1 hora antes',
  vc_pos_atendimento: 'Vicky · pós-atendimento',
  vc_aniversario: 'Vicky · aniversário',
  vc_retorno: 'Vicky · retorno',
  vc_aviso_equipe: 'Vicky · aviso para você',
};

export const templateTitle = (t) => SYSTEM_LABEL[t.name] || t.name.replace(/^vc_/, '').replace(/_/g, ' ');
export const templatePreview = (text, name = 'Ana') => String(text || '').replace(/\{\{1\}\}/g, name);

