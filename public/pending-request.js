export function pendingRequest(key) {
  let value;
  try { value = JSON.parse(sessionStorage.getItem(key)); } catch {}
  return {
    get current() { return value; },
    set(payload) {
      value = payload;
      try {
        if (value) sessionStorage.setItem(key, JSON.stringify(value));
        else sessionStorage.removeItem(key);
      } catch {}
    }
  };
}
