export const CHATBOT_SESSION_KEY = 'akibacore.chatbotSessionId';
export const CHATBOT_MAX_INPUT_LENGTH = 1000;

export const STARTER_QUESTIONS: string[] = [
  'Hiện shop đang có manga nào giảm giá?',
  'Gợi ý giúp mình vài bộ manga hành động bán chạy',
  'Phí ship và chính sách giao hàng của shop thế nào?',
  'Mình muốn kiểm tra tình trạng đơn hàng',
];

export const FOLLOW_UP_SUGGESTIONS: string[] = [
  'Có truyện nào dưới $15 đánh giá cao không?',
  'Shop hỗ trợ thanh toán VietQR không?',
  'Gợi ý thêm truyện phiêu lưu dễ đọc',
];

export function createSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function getChatbotSessionId(): string {
  if (typeof window === 'undefined') {
    return 'server-session';
  }

  const existingSessionId = localStorage.getItem(CHATBOT_SESSION_KEY);
  if (existingSessionId) {
    return existingSessionId;
  }

  const sessionId = createSessionId();
  localStorage.setItem(CHATBOT_SESSION_KEY, sessionId);
  return sessionId;
}

export function resetChatbotSessionId(): string {
  const nextId = createSessionId();
  if (typeof window !== 'undefined') {
    localStorage.setItem(CHATBOT_SESSION_KEY, nextId);
  }
  return nextId;
}
