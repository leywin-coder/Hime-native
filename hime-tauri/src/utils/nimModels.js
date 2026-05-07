const UNSUPPORTED_PATTERNS = [
  { pattern: /reward|rerank|embed|retriev|detector|classif|guard|safety|ocr|asr|tts|speech|audio|video|vision|image|neva|clip|cosmos|diffusion|stable|sdxl/i, reason: 'Not a chat-completion text model' },
];

const CHAT_PATTERNS = /instruct|chat|llama|qwen|mistral|mixtral|deepseek|gemma|kimi|nemotron|phi|yi-|codestral|code|granite/i;
const REASONING_PATTERNS = /reason|thinking|r1|qwq|math|deepseek-r1|nemotron.*reason/i;
const CODE_PATTERNS = /code|coder|codestral|starcoder|deepseek-coder|devstral|programming/i;
const VISION_PATTERNS = /vision|vl\b|vila|neva|image|ocr|llava|multimodal|cosmos|clip/i;

const STATUS_BADGES = {
  unsupported: {
    label: 'Unsupported',
    kind: 'unsupported',
    tooltip: 'Skipped because this model does not look compatible with the chat-completions endpoint.',
  },
  unavailable: {
    label: 'Unavailable',
    kind: 'unavailable',
    tooltip: 'The model is listed, but the chat ping was rejected or returned an invalid response for this account or endpoint.',
  },
  network: {
    label: 'Network',
    kind: 'network',
    tooltip: 'The model could not be tested because the NIM endpoint was unreachable. Check connectivity, DNS, TLS, proxy, firewall, and base URL settings.',
  },
};

const uniqueBadges = (badges) => badges.filter((badge, index, all) => (
  all.findIndex(candidate => candidate.label === badge.label) === index
));

export const categorizeModel = (id = '') => {
  const lower = id.toLowerCase();
  if (lower.includes('google') || lower.includes('gemma')) return 'Google';
  if (lower.includes('qwen')) return 'Qwen';
  if (lower.includes('kimi') || lower.includes('moonshot')) return 'Kimi';
  if (lower.includes('llama') || lower.includes('meta')) return 'Meta';
  if (lower.includes('mistral') || lower.includes('mixtral') || lower.includes('codestral')) return 'Mistral';
  if (lower.includes('deepseek')) return 'DeepSeek';
  if (lower.includes('nvidia') || lower.includes('nemotron')) return 'NVIDIA';
  return 'Other';
};

export const getModelChatSupport = (modelOrId) => {
  const id = typeof modelOrId === 'string' ? modelOrId : modelOrId?.id || '';
  const unsupported = UNSUPPORTED_PATTERNS.find(({ pattern }) => pattern.test(id));
  if (unsupported) return { supported: false, reason: unsupported.reason };
  if (CHAT_PATTERNS.test(id)) return { supported: true, reason: 'Chat-capable text model' };
  return { supported: false, reason: 'Unknown model type, skipped to avoid chat endpoint errors' };
};

export const getModelCapabilityBadges = (modelOrId) => {
  const id = typeof modelOrId === 'string' ? modelOrId : modelOrId?.id || '';
  const status = typeof modelOrId === 'string' ? '' : modelOrId?.status || '';
  const support = getModelChatSupport(modelOrId);
  const badges = [];

  if (support.supported) {
    badges.push({ label: 'Chat', kind: 'chat', tooltip: support.reason });
  }
  if (REASONING_PATTERNS.test(id)) {
    badges.push({ label: 'Reasoning', kind: 'reasoning', tooltip: 'Model name indicates explicit reasoning or thinking capability.' });
  }
  if (CODE_PATTERNS.test(id)) {
    badges.push({ label: 'Code', kind: 'code', tooltip: 'Model name indicates code-generation or programming specialization.' });
  }
  if (VISION_PATTERNS.test(id)) {
    badges.push({ label: 'Vision', kind: 'vision', tooltip: 'Model name indicates image, OCR, or multimodal vision capability.' });
  }
  if (!support.supported || status === 'unsupported') {
    badges.push({ ...STATUS_BADGES.unsupported, tooltip: support.reason || STATUS_BADGES.unsupported.tooltip });
  }
  if (status === 'unavailable') {
    badges.push({ ...STATUS_BADGES.unavailable, tooltip: modelOrId?.unavailableReason || STATUS_BADGES.unavailable.tooltip });
  }
  if (status === 'network') {
    badges.push({ ...STATUS_BADGES.network, tooltip: modelOrId?.unavailableReason || STATUS_BADGES.network.tooltip });
  }

  return uniqueBadges(badges);
};

export const toNimModelView = (model) => {
  const support = getModelChatSupport(model);
  const view = {
    ...model,
    id: model.id,
    category: support.supported ? categorizeModel(model.id) : 'Unsupported',
    latencyMs: null,
    status: support.supported ? 'pending' : 'unsupported',
    unsupportedReason: support.supported ? '' : support.reason,
    chatSupported: support.supported,
  };
  return { ...view, capabilityBadges: getModelCapabilityBadges(view) };
};

export const getNimPingFailureStatus = (error) => {
  const message = String(error || '');
  if (/error sending request|failed to fetch|network|connection|timeout|dns|certificate|tls/i.test(message)) {
    return {
      status: 'network',
      reason: 'Could not reach the NIM chat endpoint. Check internet access, base URL, DNS, TLS/certificates, or firewall/proxy settings.',
    };
  }
  if (/error decoding response body|non-JSON response|expected value|EOF while parsing/i.test(message)) {
    return {
      status: 'unavailable',
      reason: 'The model endpoint returned an invalid or empty response to the chat ping.',
    };
  }
  if (/404 Not Found/i.test(message) && /function|account|not found/i.test(message)) {
    return {
      status: 'unavailable',
      reason: 'Model is listed by NVIDIA, but is not available for this account or endpoint.',
    };
  }
  if (/500 Internal Server Error/i.test(message) && /inference request/i.test(message)) {
    return {
      status: 'unavailable',
      reason: 'Model endpoint rejected the chat ping. It may not support chat completions.',
    };
  }
  return {
    status: 'error',
    reason: 'Chat ping failed.',
  };
};
