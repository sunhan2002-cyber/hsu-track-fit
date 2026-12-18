/**
 * 같은 브라우저의 탭끼리 "세션이 바뀌었다"는 신호만 주고받는다(김우영 3a61425에서 시작, W1-FIX-GH-04에서 보낸 탭 표시 추가).
 * 신호에는 쿠키·학생 ID·소유자 ID를 넣지 않는다. 받은 쪽은 항상 서버에 현재 세션을 다시 묻는다.
 * `from`은 이 탭에서만 쓰는 임의 값이며, 자기가 보낸 신호를 걸러 낼 때만 쓴다.
 */
const channelName = "trackfit:session-changed";
const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

type Signal = { type: "changed"; from: string };

export function announceSessionChange() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage({ type: "changed", from: tabId } satisfies Signal);
  channel.close();
}

/**
 * 세션 변경 신호를 받는다. 같은 탭의 다른 BroadcastChannel도 신호를 받으므로, 이 탭이 보낸 신호까지 받는 것이 기본이다.
 * `ignoreOwn: true`면 이 탭이 보낸 신호는 건너뛴다(공통 세션은 보낸 쪽이 이미 최신이라 다시 묻지 않는다).
 */
export function onSessionChange(listener: () => void, options: { ignoreOwn?: boolean } = {}) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(channelName);
  channel.onmessage = (event: MessageEvent) => {
    const data: unknown = event.data;
    // 이전 형식("changed")도 받는다.
    const signal = data === "changed" ? { type: "changed", from: "" } : (data as Partial<Signal> | null);
    if (signal?.type !== "changed") return;
    if (options.ignoreOwn && signal.from === tabId) return;
    listener();
  };
  return () => channel.close();
}
