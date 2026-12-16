import { reactive } from 'vue';

let sequence = 0;
export const toasts = reactive([]);

export function dismissToast(id) {
  const index = toasts.findIndex((item) => item.id === id);
  if (index !== -1) toasts.splice(index, 1);
}

export function toast(message, type = 'info', duration = 4200) {
  const id = ++sequence;
  toasts.push({ id, message: String(message), type });
  if (duration > 0) {
    setTimeout(() => dismissToast(id), duration);
  }
  return id;
}

export const toastSuccess = (message, duration) => toast(message, 'success', duration);
export const toastError = (message, duration) => toast(message, 'error', duration ?? 5200);
export const toastInfo = (message, duration) => toast(message, 'info', duration);
