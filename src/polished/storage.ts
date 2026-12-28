const KEY = 'polished-snowy-drive';

interface Saved {
  best?: number;
  muted?: boolean;
}

/** localStorage は使えない環境もあるため、失敗しても遊べるようにする */
export function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

export function save(patch: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), ...patch }));
  } catch {
    // 保存できなくても続行する
  }
}
